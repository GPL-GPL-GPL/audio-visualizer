"""
Prototype 3 — Reactive Terrain + Sculpture (native desktop)
============================================================
Real-time 3D audio visualizer. Two scenes:
  * Terrain  : a 128x128 heightmap deformed by the live FFT
  * Sculpture: an icosphere that warps/spikes with the music

Stack: pygame (window + input) + moderngl (OpenGL 3.3 core) + sounddevice (audio)
       + numpy (FFT) + pyrr (mat4 math)

Run:    python visualizer.py
Keys:   Space toggle scene | arrows orbit | +/- sens | h hue | f fullscreen
        r reset | q/Esc quit
"""
from __future__ import annotations

import argparse
import math
import sys
import threading
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass

import numpy as np
import moderngl
import pygame
import pyrr
import sounddevice as sd


# ======================================================================
# Audio
# ======================================================================
class AudioEngine:
    """Captures audio from an input device, computes FFT + band energies.

    The analysis is done on the audio callback thread into shared buffers;
    the render thread reads them non-destructively every frame.
    """

    FFT_SIZE = 2048
    FFT_BINS_OUT = 128  # uploaded to GPU

    def __init__(self, device: str | int | None = None, samplerate: int = 44100):
        self.samplerate = samplerate
        self.device = device
        self.block = 1024
        self._buf = np.zeros(self.FFT_SIZE, dtype=np.float32)
        self._lock = threading.Lock()
        # Latest band energies.
        self.bass = 0.0
        self.mid = 0.0
        self.treble = 0.0
        self.beat = 0.0
        self._last_bass = 0.0
        self._beat_env = 0.0
        self._last_t = time.monotonic()
        # Pre-computed FFT support.
        self._window = np.hanning(self.FFT_SIZE).astype(np.float32)
        self._fft_out = np.zeros(self.FFT_BINS_OUT, dtype=np.uint8)
        self._stream: sd.InputStream | None = None

    def start(self):
        self._stream = sd.InputStream(
            device=self.device,
            channels=1,
            samplerate=self.samplerate,
            blocksize=self.block,
            dtype="float32",
            callback=self._on_audio,
        )
        self._stream.start()

    def stop(self):
        if self._stream is not None:
            self._stream.stop()
            self._stream.close()
            self._stream = None

    def _on_audio(self, indata, frames, time_info, status):
        if status:
            # xruns etc. — just log and keep going.
            print(f"[audio] {status}", file=sys.stderr)
        # Mono-mix and shift into ring buffer.
        mono = indata[:, 0] if indata.ndim > 1 else indata
        n = len(mono)
        with self._lock:
            self._buf = np.roll(self._buf, -n)
            self._buf[-n:] = mono

    def analyze(self) -> None:
        """Called from the render thread each frame."""
        with self._lock:
            x = self._buf.copy()
        # Windowed magnitude FFT.
        spec = np.abs(np.fft.rfft(x * self._window))
        # Normalize — peak of a windowed full-scale sine is ~ FFT_SIZE / 2 * window_sum.
        norm = 1.0 / max(1.0, spec.max() + 1e-6)
        # Use log scaling so low-amplitude content stays visible.
        spec_db = np.log10(1.0 + 9.0 * spec * norm) / np.log10(10.0)  # 0..1

        sr = self.samplerate
        bin_hz = sr / 2 / len(spec_db)

        def band(lo: float, hi: float) -> float:
            a = max(1, int(lo / bin_hz))
            b = min(len(spec_db) - 1, int(hi / bin_hz) + 1)
            return float(spec_db[a:b].mean()) if b > a else 0.0

        bass = band(20, 200)
        mid = band(200, 2000)
        treble = band(2000, 8000)

        # Crude beat: bass spike relative to its own running average.
        now = time.monotonic()
        dt = max(1e-3, now - self._last_t)
        self._last_t = now
        delta = max(0.0, bass - self._last_bass)
        self._beat_env = max(self._beat_env * math.exp(-dt * 4.0), delta * 2.4)
        self._last_bass = self._last_bass * 0.92 + bass * 0.08

        self.bass = bass
        self.mid = mid
        self.treble = treble
        self.beat = min(1.0, self._beat_env)

        # Downsample spectrum to FFT_BINS_OUT with log-spaced bins for the GPU texture.
        n = len(spec_db)
        bins = self.FFT_BINS_OUT
        # Precompute index edges once — cheap, but keep simple.
        idx = (np.power(np.linspace(0, 1, bins + 1), 1.8) * (n - 1)).astype(np.int32)
        out = np.zeros(bins, dtype=np.float32)
        for i in range(bins):
            a, b = idx[i], max(idx[i] + 1, idx[i + 1])
            out[i] = spec_db[a:b].mean()
        out = np.clip(out * 255.0, 0, 255).astype(np.uint8)
        self._fft_out = out

    def fft_texture_bytes(self) -> bytes:
        return self._fft_out.tobytes()


# ======================================================================
# Geometry helpers
# ======================================================================
def make_grid(n: int, size: float = 4.0):
    """Create a flat XZ grid with UVs. Returns (vertices, indices)."""
    xs = np.linspace(-size / 2, size / 2, n, dtype=np.float32)
    zs = np.linspace(-size / 2, size / 2, n, dtype=np.float32)
    xv, zv = np.meshgrid(xs, zs)
    uv_x, uv_y = np.meshgrid(np.linspace(0, 1, n, dtype=np.float32),
                              np.linspace(0, 1, n, dtype=np.float32))
    yv = np.zeros_like(xv)
    # pos.xyz + uv.xy per vertex.
    verts = np.stack([xv, yv, zv, uv_x, uv_y], axis=-1).reshape(-1, 5)
    # Indices for a triangle list.
    idx = []
    for y in range(n - 1):
        for x in range(n - 1):
            a = y * n + x
            b = a + 1
            c = a + n
            d = c + 1
            idx.extend([a, c, b, b, c, d])
    return verts.astype(np.float32), np.array(idx, dtype=np.uint32)


def make_icosphere(subdiv: int = 3):
    """Icosahedron subdivided N times; returns (vertices, indices) where
    each vertex is pos(xyz) + normal(xyz)."""
    t = (1.0 + math.sqrt(5.0)) / 2.0
    verts = [
        (-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0),
        (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t),
        (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1),
    ]
    verts = [np.array(v, dtype=np.float32) for v in verts]
    verts = [v / np.linalg.norm(v) for v in verts]
    faces = [
        (0,11,5),(0,5,1),(0,1,7),(0,7,10),(0,10,11),
        (1,5,9),(5,11,4),(11,10,2),(10,7,6),(7,1,8),
        (3,9,4),(3,4,2),(3,2,6),(3,6,8),(3,8,9),
        (4,9,5),(2,4,11),(6,2,10),(8,6,7),(9,8,1),
    ]
    cache: dict[tuple[int, int], int] = {}

    def midpoint(a: int, b: int) -> int:
        key = (min(a, b), max(a, b))
        if key in cache:
            return cache[key]
        m = (verts[a] + verts[b]) * 0.5
        m = m / np.linalg.norm(m)
        verts.append(m.astype(np.float32))
        cache[key] = len(verts) - 1
        return cache[key]

    for _ in range(subdiv):
        new = []
        for a, b, c in faces:
            ab = midpoint(a, b); bc = midpoint(b, c); ca = midpoint(c, a)
            new += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
        faces = new

    V = np.array(verts, dtype=np.float32)
    # pos + normal == V for a unit sphere.
    out = np.concatenate([V, V], axis=1)
    I = np.array(faces, dtype=np.uint32).flatten()
    return out, I


# ======================================================================
# Scenes
# ======================================================================
class Scene(ABC):
    def __init__(self, ctx: moderngl.Context, audio: AudioEngine):
        self.ctx = ctx
        self.audio = audio
        self.fft_tex = ctx.texture(
            (AudioEngine.FFT_BINS_OUT, 1), 1, dtype="f1"
        )
        self.fft_tex.filter = (moderngl.LINEAR, moderngl.LINEAR)
        self.fft_tex.repeat_x = False
        self.fft_tex.repeat_y = False

    def upload_fft(self):
        self.fft_tex.write(self.audio.fft_texture_bytes())

    @abstractmethod
    def render(self, t: float, view: np.ndarray, proj: np.ndarray,
               sensitivity: float, hue: float): ...


class TerrainScene(Scene):
    GRID_N = 129

    VS = """
    #version 330 core
    in vec3 in_pos;
    in vec2 in_uv;
    uniform mat4 uMVP;
    uniform sampler2D uFFT;
    uniform float uTime;
    uniform float uBass;
    uniform float uMid;
    uniform float uTreble;
    uniform float uBeat;
    uniform float uSens;
    out vec3 vWorld;
    out float vHeight;
    out float vEnergy;
    void main() {
        // Sample FFT bin based on radius from center — rings of frequency.
        vec2 centered = in_uv - 0.5;
        float r = length(centered) * 2.0;            // 0..1
        float bin = clamp(r, 0.0, 0.99);
        float e = texture(uFFT, vec2(bin, 0.5)).r;   // 0..1

        // Add a ripple that travels outward with time.
        float wave = sin(r * 20.0 - uTime * 3.0) * 0.5 + 0.5;
        float h = e * uSens * (1.5 + 0.8 * wave)
                + uBass * uSens * 0.8 * exp(-r * 3.0)
                + uBeat * 0.6;

        // Gentle terrain noise so silence still has shape.
        h += 0.08 * sin(in_pos.x * 3.1 + uTime * 0.6)
           + 0.08 * cos(in_pos.z * 2.7 + uTime * 0.5);

        vec3 p = vec3(in_pos.x, h, in_pos.z);
        vWorld = p;
        vHeight = h;
        vEnergy = e;
        gl_Position = uMVP * vec4(p, 1.0);
    }
    """

    FS = """
    #version 330 core
    in vec3 vWorld;
    in float vHeight;
    in float vEnergy;
    uniform float uHue;
    uniform float uBeat;
    out vec4 fragColor;

    vec3 hsv(vec3 c){
      vec4 K = vec4(1.0, 2.0/3.0, 1.0/3.0, 3.0);
      vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
      return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
    }

    void main() {
        float t = clamp(vHeight * 0.6 + 0.3, 0.0, 1.0);
        float hue = fract(uHue + 0.5 * t);
        vec3 col = hsv(vec3(hue, 0.7, 0.6 + 0.4 * t));
        // Rim glow on peaks.
        col += vec3(1.0) * smoothstep(0.5, 1.5, vHeight) * 0.6;
        // Beat flash on bright ones.
        col += uBeat * vec3(0.5, 0.3, 0.6) * smoothstep(0.3, 1.2, vHeight);
        fragColor = vec4(col, 1.0);
    }
    """

    def __init__(self, ctx, audio):
        super().__init__(ctx, audio)
        verts, idx = make_grid(self.GRID_N, size=6.0)
        self.vbo = ctx.buffer(verts.tobytes())
        self.ibo = ctx.buffer(idx.tobytes())
        self.prog = ctx.program(vertex_shader=self.VS, fragment_shader=self.FS)
        self.vao = ctx.vertex_array(
            self.prog,
            [(self.vbo, "3f 2f", "in_pos", "in_uv")],
            index_buffer=self.ibo,
        )

    def render(self, t, view, proj, sensitivity, hue):
        self.upload_fft()
        self.fft_tex.use(location=0)
        self.prog["uFFT"].value = 0
        # pyrr stores matrices for row-vector multiplication; uploading them
        # to GLSL (column-major) effectively transposes them, so the
        # combine-order becomes view @ proj.
        mvp = view @ proj
        self.prog["uMVP"].write(mvp.astype("f4").tobytes())
        self.prog["uTime"].value = t
        self.prog["uBass"].value = self.audio.bass
        self.prog["uMid"].value = self.audio.mid
        self.prog["uTreble"].value = self.audio.treble
        self.prog["uBeat"].value = self.audio.beat
        self.prog["uSens"].value = sensitivity
        self.prog["uHue"].value = hue
        self.ctx.enable(moderngl.DEPTH_TEST)
        self.vao.render(moderngl.TRIANGLES)


class SculptureScene(Scene):
    VS = """
    #version 330 core
    in vec3 in_pos;
    in vec3 in_normal;
    uniform mat4 uMVP;
    uniform sampler2D uFFT;
    uniform float uTime;
    uniform float uBass;
    uniform float uMid;
    uniform float uTreble;
    uniform float uBeat;
    uniform float uSens;
    out vec3 vNormal;
    out float vDisp;

    // Map unit direction → FFT bin.
    float fftAt(vec3 dir) {
        float phi = atan(dir.z, dir.x);
        float theta = acos(clamp(dir.y, -1.0, 1.0));
        float u = fract((phi / 6.28318 + 0.5) + uTime * 0.05) * 0.9;
        float v = theta / 3.14159;
        return texture(uFFT, vec2(u, v)).r;
    }

    void main() {
        vec3 dir = normalize(in_pos);
        float e = fftAt(dir);
        float bumps = sin(dir.y * 10.0 + uTime * 2.0) * 0.05
                    + cos(dir.x * 8.0 - uTime * 1.7) * 0.05;
        float d = 1.0
                + 0.25 * uBass * uSens
                + 0.5  * e * uSens
                + 0.35 * uBeat
                + bumps * (0.5 + uTreble);
        vec3 p = dir * d;
        vDisp = d - 1.0;
        vNormal = in_normal;
        gl_Position = uMVP * vec4(p, 1.0);
    }
    """

    FS = """
    #version 330 core
    in vec3 vNormal;
    in float vDisp;
    uniform float uHue;
    uniform float uBeat;
    out vec4 fragColor;

    vec3 hsv(vec3 c){
      vec4 K = vec4(1.0, 2.0/3.0, 1.0/3.0, 3.0);
      vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
      return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
    }

    void main() {
        vec3 L = normalize(vec3(0.3, 0.6, 0.7));
        float lambert = max(0.1, dot(normalize(vNormal), L));
        float hue = fract(uHue + vDisp * 0.6 + 0.1 * uBeat);
        vec3 col = hsv(vec3(hue, 0.85, 0.9)) * (0.4 + 0.8 * lambert);
        col += vec3(uBeat) * 0.5;
        fragColor = vec4(col, 1.0);
    }
    """

    def __init__(self, ctx, audio):
        super().__init__(ctx, audio)
        verts, idx = make_icosphere(subdiv=4)
        self.vbo = ctx.buffer(verts.tobytes())
        self.ibo = ctx.buffer(idx.tobytes())
        self.prog = ctx.program(vertex_shader=self.VS, fragment_shader=self.FS)
        self.vao = ctx.vertex_array(
            self.prog,
            [(self.vbo, "3f 3f", "in_pos", "in_normal")],
            index_buffer=self.ibo,
        )

    def render(self, t, view, proj, sensitivity, hue):
        self.upload_fft()
        self.fft_tex.use(location=0)
        self.prog["uFFT"].value = 0
        mvp = view @ proj  # see TerrainScene.render for convention note.
        self.prog["uMVP"].write(mvp.astype("f4").tobytes())
        self.prog["uTime"].value = t
        self.prog["uBass"].value = self.audio.bass
        self.prog["uMid"].value = self.audio.mid
        self.prog["uTreble"].value = self.audio.treble
        self.prog["uBeat"].value = self.audio.beat
        self.prog["uSens"].value = sensitivity
        self.prog["uHue"].value = hue
        self.ctx.enable(moderngl.DEPTH_TEST)
        self.vao.render(moderngl.TRIANGLES)


# ======================================================================
# App
# ======================================================================
@dataclass
class Camera:
    azimuth: float = 0.6
    elevation: float = 0.55
    distance: float = 7.5

    def view_matrix(self) -> np.ndarray:
        eye = np.array([
            self.distance * math.cos(self.elevation) * math.sin(self.azimuth),
            self.distance * math.sin(self.elevation),
            self.distance * math.cos(self.elevation) * math.cos(self.azimuth),
        ], dtype=np.float32)
        return pyrr.matrix44.create_look_at(eye, (0, 0.5, 0), (0, 1, 0))


def list_devices():
    print(sd.query_devices())


def resolve_device(q):
    if q is None:
        return None
    try:
        return int(q)
    except (TypeError, ValueError):
        pass
    devices = sd.query_devices()
    matches = [i for i, d in enumerate(devices)
               if q.lower() in d["name"].lower() and d["max_input_channels"] > 0]
    if not matches:
        print(f"[audio] no input device matches {q!r}.")
        list_devices()
        sys.exit(2)
    return matches[0]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--list-devices", action="store_true")
    ap.add_argument("--device", default=None, help="input device name (substring) or index")
    ap.add_argument("--samplerate", type=int, default=44100)
    ap.add_argument("--fullscreen", action="store_true")
    ap.add_argument("--scene", choices=["terrain", "sculpture"], default="terrain")
    ap.add_argument("--width", type=int, default=1440)
    ap.add_argument("--height", type=int, default=900)
    args = ap.parse_args()

    if args.list_devices:
        list_devices(); return

    device_idx = resolve_device(args.device)

    # --- Window + GL ---
    pygame.init()
    pygame.display.gl_set_attribute(pygame.GL_CONTEXT_MAJOR_VERSION, 3)
    pygame.display.gl_set_attribute(pygame.GL_CONTEXT_MINOR_VERSION, 3)
    pygame.display.gl_set_attribute(pygame.GL_CONTEXT_PROFILE_MASK,
                                    pygame.GL_CONTEXT_PROFILE_CORE)
    flags = pygame.OPENGL | pygame.DOUBLEBUF
    if args.fullscreen:
        flags |= pygame.FULLSCREEN
        info = pygame.display.Info()
        args.width, args.height = info.current_w, info.current_h
    screen = pygame.display.set_mode((args.width, args.height), flags)
    pygame.display.set_caption("Audio Visualizer — Prototype 3 (Terrain + Sculpture)")

    ctx = moderngl.create_context()
    ctx.enable(moderngl.DEPTH_TEST)

    # --- Audio ---
    audio = AudioEngine(device=device_idx, samplerate=args.samplerate)
    try:
        audio.start()
    except Exception as e:
        print(f"[audio] failed to open input: {e}", file=sys.stderr)
        print("[audio] falling back to silence. Use --list-devices and --device.")

    # --- Scenes ---
    scenes = {
        "terrain": TerrainScene(ctx, audio),
        "sculpture": SculptureScene(ctx, audio),
    }
    current = args.scene
    camera = Camera()
    sensitivity = 1.0
    hue = 0.6

    # Overlay font.
    pygame.font.init()
    font = pygame.font.SysFont("consolas", 16)
    hud_font = pygame.font.SysFont("consolas", 13)

    clock = pygame.time.Clock()
    t0 = time.monotonic()
    fullscreen = args.fullscreen
    running = True

    while running:
        dt = clock.tick(120) / 1000.0
        for ev in pygame.event.get():
            if ev.type == pygame.QUIT:
                running = False
            elif ev.type == pygame.KEYDOWN:
                if ev.key in (pygame.K_q, pygame.K_ESCAPE):
                    running = False
                elif ev.key == pygame.K_SPACE:
                    current = "sculpture" if current == "terrain" else "terrain"
                elif ev.key == pygame.K_PLUS or ev.key == pygame.K_EQUALS:
                    sensitivity = min(3.0, sensitivity + 0.1)
                elif ev.key == pygame.K_MINUS:
                    sensitivity = max(0.2, sensitivity - 0.1)
                elif ev.key == pygame.K_h:
                    hue = (hue + 0.05) % 1.0
                elif ev.key == pygame.K_r:
                    camera = Camera()
                elif ev.key == pygame.K_f:
                    fullscreen = not fullscreen
                    flags = pygame.OPENGL | pygame.DOUBLEBUF | (pygame.FULLSCREEN if fullscreen else 0)
                    pygame.display.set_mode((args.width, args.height), flags)

        keys = pygame.key.get_pressed()
        if keys[pygame.K_LEFT]:  camera.azimuth   -= dt * 1.4
        if keys[pygame.K_RIGHT]: camera.azimuth   += dt * 1.4
        if keys[pygame.K_UP]:    camera.elevation  = min(1.45, camera.elevation + dt * 1.0)
        if keys[pygame.K_DOWN]:  camera.elevation  = max(0.05, camera.elevation - dt * 1.0)

        # Audio analysis once per frame (the audio thread fills the buffer).
        audio.analyze()

        # --- Render ---
        ctx.viewport = (0, 0, args.width, args.height)
        ctx.clear(0.02, 0.02, 0.05, 1.0)

        view = camera.view_matrix()
        proj = pyrr.matrix44.create_perspective_projection(
            60.0, args.width / args.height, 0.1, 100.0
        )

        t = time.monotonic() - t0
        scenes[current].render(t, view, proj, sensitivity, hue)

        # Overlay is drawn with a separate, ortho textured quad so pygame font
        # output can land on the moderngl surface too. For simplicity here,
        # we just print HUD stats to the window title at 2 Hz.
        if int(t * 2) != int((t - dt) * 2):
            pygame.display.set_caption(
                f"Audio Viz · {current} · {clock.get_fps():.0f} fps · "
                f"bass {audio.bass:.2f} mid {audio.mid:.2f} tre {audio.treble:.2f} "
                f"beat {audio.beat:.2f} · sens {sensitivity:.1f} · hue {hue:.2f}"
            )

        pygame.display.flip()

    audio.stop()
    pygame.quit()


if __name__ == "__main__":
    main()
