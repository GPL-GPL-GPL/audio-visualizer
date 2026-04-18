# audio-visualizer

Real-time 3D music visualizer. Four prototypes exploring different rendering approaches against the same audio-analysis pipeline (FFT → bass/mid/treble bands + beat envelope).

All three accept the same three audio sources: microphone / line-in, browser tab audio (browser prototypes), and local MP3/WAV. The native prototype can also read any system input device (Stereo Mix, VB-Cable, BlackHole, PulseAudio monitor) so Spotify / Rekordbox / YouTube work without extra drivers.

## Prototypes

### 1. `prototype-1-particle-galaxy.html` — Three.js particle galaxy

~200,000 GPU points arranged in a spiral galaxy. Per-particle radius, size, and hue are driven by the FFT bands through a custom `ShaderMaterial`. Bloom post-processing via `EffectComposer` + `UnrealBloomPass`. Single file, opens directly in Chrome.

### 2. `prototype-2-shader-tunnel.html` — Raw WebGL2 raymarched tunnel

One full-screen fragment shader doing raymarched SDF geometry. FFT bins uploaded as a 1D texture every frame and sampled from GLSL. Kaleidoscope + palette presets (Neon / Sunset / Ice / Toxic / Monochrome). No geometry — everything is math. Scales trivially to 4K.

### 3. `prototype-3-native-terrain/` — Python desktop (moderngl + pygame)

Native OpenGL 3.3 desktop app, two scenes: a 128×128 heightmap deformed by the FFT, and a morphing icosahedron sculpture. Uses `sounddevice` for direct system audio capture, so latency is materially lower than the browser prototypes (~5–15 ms vs. ~20–50 ms).

### 4. `prototype-4-model-deform.html` — Three.js FFT vertex displacement

A 2,3-torus knot (trefoil) with ~33k vertices deformed along normals every frame by a 128-bin FFT texture. Each section of the knot path reacts to a different frequency band. Bloom + chromatic aberration post-processing. Single file, opens directly in Chrome.

## Comparison

| | Particle Galaxy | Shader Tunnel | Native Terrain | Model Deform |
|---|---|---|---|---|
| Platform | Browser | Browser | Desktop (Python) | Browser |
| Rendering | Geometry (Points) | Pure shader | Geometry (mesh) | Geometry (mesh) |
| CPU cost | Low | Near zero | Low | Low |
| GPU cost | Medium | Medium–high | Low | Medium |
| Best for | Density, depth | Abstract / club | DJ / immersive | Sculptural / focal |
| Audio latency | ~20–50 ms | ~20–50 ms | ~5–15 ms | ~20–50 ms |
| Extend w/ Spotify Web API | Yes | Yes | Needs auth bridge | Yes |

## Running the browser prototypes

Double-click either HTML file. Select an audio source, press Start.

- Tab audio: Chrome only. When the share picker appears, pick the tab playing audio and tick "Share tab audio".
- Mic / line-in: works for any physical input. On Windows you can enable Stereo Mix to feed your own speaker output back in.
- File: pick any local MP3/WAV, it loops.

## Running the native prototype

```
cd prototype-3-native-terrain
pip install -r requirements.txt
python visualizer.py
```

Flags: `--list-devices`, `--device "Stereo Mix"` (substring match), `--samplerate 48000`, `--fullscreen`, `--scene sculpture`.

To visualize Spotify / Rekordbox / YouTube on Windows, either enable Stereo Mix or install [VB-Audio Cable](https://vb-audio.com/Cable/) and set its Output as your input device.

## Project scope

This is the prototype phase. Next steps if one of these feels right:

- Pull the audio analysis into a shared module (FFT, band-split, beat detection, tempo estimation).
- Scene plugin system — each scene is a shader + optional geometry + uniform set, switchable at runtime.
- Spotify Web API integration for track-synced visuals (beat grid, sections, tempo from the Audio Analysis endpoint).
- Rekordbox integration via the beatlink protocol (Pioneer CDJs broadcast tempo + beat over the network).
