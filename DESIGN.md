# Audio Visualizer — Design Document

Four self-contained prototypes, each exploring a different rendering philosophy and deployment target. All share the same audio analysis contract: a Web Audio API (or sounddevice) analyser node, an FFT of 2048 samples, and derived bass/mid/treble/beat scalars uploaded to the GPU every frame. The differences are in what the GPU does with that data.

---

## Side-by-side comparison

| | Prototype 1 — Particle Galaxy | Prototype 2 — Shader Tunnel | Prototype 3 — Native Terrain | Prototype 4 — Model Deform |
|---|---|---|---|---|
| **Stack** | Three.js 0.160 + WebGL2 | Raw WebGL2 (no library) | pygame + moderngl + sounddevice + numpy + pyrr | Three.js 0.160 + WebGL2 |
| **Audio input** | Mic, tab capture, local file | Mic, tab capture, local file | System/device mic via sounddevice | Mic, tab capture, local file |
| **GPU work** | 200k point sprites, vertex-displaced per frame | One fullscreen triangle, 96-step raytrace per pixel | 16,641-vertex terrain mesh *or* subdivided icosphere | ~33k-vertex torus knot, vertex-displaced per frame, bloom + CA passes |
| **CPU/GPU split** | Minimal CPU; all motion in vertex shader | Minimal CPU; all geometry is implicit | FFT in numpy on CPU, mesh displacement in vertex shader | Minimal CPU; FFT texture built in JS, all displacement in vertex shader |
| **Performance ceiling** | ~60fps on any GPU with WebGL2; degrades gracefully to fewer points | Pixel-bound; 4K is the limit; drops below 60fps on low-end iGPUs | 120fps cap; CPU-bound only during audio analysis (negligible) | ~60fps on any GPU with WebGL2; bloom pass is the limiting factor |
| **Best use case** | Ambient display, long sessions, adjustable aesthetics | Hypnotic background, DJ set backdrop, maximum visual density | Local desktop tool, extensible platform, offline/no-browser use | Sculptural focal point, art installation, center-stage display |

---

## Prototype 1 — Particle Galaxy

### Architecture

**Audio pipeline.** The `AudioEngine` class wraps the Web Audio API. On construction it allocates nothing — the `AudioContext` is created lazily on the first `start*` call to satisfy Chrome's autoplay policy. Three input paths are supported: `getUserMedia` for microphone or line-in (with echo cancellation, noise suppression, and AGC explicitly disabled so the raw signal reaches the analyser), `getDisplayMedia` for tab capture (Chrome requires a dummy video track to unlock audio capture; the video track is stopped immediately after the stream is acquired), and `decodeAudioData` for a local file played back looping through a `BufferSource`.

The analyser runs at FFT size 2048 with `smoothingTimeConstant` of 0.78, which is aggressive enough to smooth jitter without making the response feel sluggish. Every frame, `update(dt)` averages frequency bins over three ranges — bass (20–200 Hz), mid (200–2000 Hz), treble (2000–8000 Hz) — and feeds a simple beat detector: when the bass level jumps above its own 8-frame exponential moving average, the beat envelope spikes to `delta × 2.2` and then decays at `exp(-dt × 4)`. This gives a sharp transient that fades over roughly a quarter-second, which maps well to the visual kick.

**Rendering stack.** Three.js handles scene graph, camera, and the WebGL2 context. The particle system is a single `THREE.Points` object with 200,000 vertices. The geometry is static — positions, angles, radii, per-particle band assignments, and random seeds are computed once at startup and live in GPU buffer attributes for the entire session. All animation happens in the vertex shader, which receives the current band energies as uniforms and recomputes world positions every frame without any CPU round-trip.

The vertex shader assigns each particle to a spectral band based on the `aArm` attribute (0 = bass, 1 = mid, 2 = treble), then uses the corresponding band scalar to drive three effects simultaneously: the galaxy radius breathes outward on bass hits and beat events (`r = aRadius × (1 + 0.22 × energy + 0.35 × beat × smoothstep(..., aRadius))`), the orbit rotation speed differs per band, and the vertical displacement oscillates with frequency-matched sine waves driven by mid and treble. Point size is attenuated by projective depth and boosted by band energy and beat, clamped between 1 and 18 device pixels.

The fragment shader implements a soft circular glow per sprite and does per-particle hue offset from a user-adjustable base: bass particles sit at the base hue, mids at +0.14, trebles at +0.28 — enough separation to read spectrally without being garish. Additive blending means dense particle regions naturally bloom in color without explicit alpha compositing.

Post-processing is a single `UnrealBloomPass` (strength 0.9, radius 0.75, threshold 0.0), which catches all emissive geometry and gives the galaxy its characteristic halo without additional work in the shader.

**Performance characteristics.** At 200k points with no overdraw management, the bottleneck is vertex throughput on the GPU and the bloom pass on the compositor. On a mid-range discrete GPU, 60fps at 1440p is comfortable. On an integrated GPU (M2 Mac, Intel Iris), 200k points + bloom is borderline — you would drop `PARTICLE_COUNT` to 80–100k to maintain 60fps. The pixel ratio cap at 2.0 protects against 3× HiDPI murder.

### UI/UX direction

The visual language is deep space — dark background (`#000308`), purely additive color, a slow camera drift around the galactic center that continues even in silence. The user can grab and rotate with mouse/touch (OrbitControls with damping 0.06) and zoom with scroll, but the visualizer is designed to be watchable without any interaction. The three user controls (sensitivity, hue base, particle size) are deliberately broad-strokes: they shift the character of the whole display rather than tuning a single parameter. This makes it approachable for non-technical users and suitable as a passive display.

The experience category is ambient-reactive. It does not demand attention; it rewards it. The band/hue split means attentive viewers eventually notice that warm particles respond to bass and cooler ones track treble, but this is emergent — the UI does not explain it.

### User workflow

1. Open `prototype-1-particle-galaxy.html` in Chrome or Firefox (any browser with WebGL2 and Web Audio).
2. From the Audio input dropdown, pick your source: Microphone, Browser tab audio, or Local file.
   - For Local file, selecting the option opens a file picker immediately.
   - For Tab audio, clicking Start triggers Chrome's screen-share dialog. Select the tab you want to monitor and **tick "Share tab audio"** — without that checkbox the stream contains no audio and the Start button will show an error.
3. Click Start. The status bar turns green and shows the active source.
4. Drag to orbit the galaxy, scroll to zoom, adjust the sliders to taste.
5. Click Stop to disconnect the audio source. The galaxy continues animating at rest.

---

## Prototype 2 — Shader Tunnel

### Architecture

**Audio pipeline.** Identical in structure to Prototype 1 — same `AudioEngine` class, same three input paths, same band extraction logic and beat detector. The key addition is `buildFFTTexture(out)`, which takes the analyser's 1024 frequency bins and resamples them into 128 log-spaced output bins (`Math.pow(t, 1.8)` index mapping so low frequencies get more resolution). The result is a `Uint8Array` uploaded every frame to a 128×1 `R8` texture. The shader samples this texture by normalized frequency position, giving the raytrace access to the full spectrum rather than just three scalars.

**Rendering stack.** There is no Three.js, no scene graph, no matrix library. The renderer is exactly 50 lines of WebGL2 boilerplate: context creation, shader compile/link, uniform location queries, a one-element VAO (empty — the vertex shader synthesizes a fullscreen triangle from `gl_VertexID` with no attributes), and the texture upload loop. Every frame is a single `gl.drawArrays(gl.TRIANGLES, 0, 3)` call.

The fragment shader raymarches a signed distance field. The scene is defined by one SDF — `sdTunnel(p)` — which encodes a tunnel that twists around the Z axis (`z × 0.18 + time × 0.3 × speed`), then folds the XY plane kaleidoscopically by repeating the angular domain to `2π / k` sectors. The tunnel radius at any point is derived from the FFT texture sampled at a ring coordinate (`fract(p.z × 0.25 + time × 0.6 × speed)`), so each cross-sectional ring of the tunnel pulses according to the frequency energy at that "depth" — bass-heavy music makes the near walls swell, treble-heavy content agitates the far rings. The raymarch runs 96 steps with a sphere-tracing step multiplier of 0.6 and a far-plane cutoff at 40 units.

Glow is accumulated during the march: each step adds `exp(-|d| × 4) × 0.02` to a running total, so near-miss paths accumulate volumetric haze. Surface color comes from one of five cosine palettes (IQ-style `a + b × cos(2π(ct + d))`) keyed to ring position plus slow time drift plus bass modulation. On top of that: a beat flash (`mix(col, col × (1 + 2 × beat), 0.7)`), a bass-driven vignette (`smoothstep(1.3, 0.4, length(uv))`), and subtle film grain from a low-cost hash function.

**Performance characteristics.** This is a pure pixel-bound workload. Frame time scales with screen resolution and raymarch depth (96 iterations × fragment count). At 1080p on a mid-range GPU it runs well over 60fps. At 4K it becomes a benchmark. The pixel ratio cap at 2.0 is the main safety valve — on a 3× HiDPI screen that single cap cuts fragment count by 2.25×. The kaleidoscope fold is free; the iteration count is not. If you need to extend this and performance drops, reducing the march limit from 96 to 64 steps is the first lever.

### UI/UX direction

Where Prototype 1 is open space, Prototype 2 is interior, propulsive, relentless forward motion. The camera travels down the tunnel at a speed the user controls; there is no orbit, no pause, no silence-idle state. When there is no audio the tunnel still moves. Music makes the walls breathe and flash; silence gives you a clean geometric corridor.

The five palettes (Neon, Sunset, Ice, Toxic, Monochrome) drastically change the emotional register — Neon reads as cyberpunk, Sunset as warm and cinematic, Ice as cold and precise, Monochrome as brutalist. The kaleidoscope parameter is the most dramatically interactive: at 1 it is a normal tunnel; at 6 it is a star; at 12 it is a dense mandala. Combine k=12 with a slow speed and bass-heavy music for the most hypnotic result.

The experience category is performative. It is too visually busy for passive background use; it demands foreground attention, ideally at a distance in a dark room or projected behind a performer.

### User workflow

1. Open `prototype-2-shader-tunnel.html` in Chrome (WebGL2 required; Safari support is partial). Firefox works.
2. Pick an audio source from the dropdown, click Start. Same tab-audio caveat as Prototype 1 applies.
3. Choose a palette from the dropdown. The tunnel color changes immediately.
4. Adjust Tunnel speed (0 freezes motion, 3 is very fast), Kaleidoscope (1–12 fold symmetry), and Sensitivity. These take effect on the next frame.
5. The visualizer runs indefinitely. Click Stop to mute the audio source; the tunnel continues.

---

## Prototype 3 — Native Terrain + Sculpture

### Architecture

**Audio pipeline.** This is the most technically rigorous of the three. `AudioEngine` opens a `sounddevice.InputStream` at 44100 Hz, mono, blocksize 1024. The audio callback (`_on_audio`) is called on a dedicated OS audio thread; it mono-mixes the input and appends it into a 2048-sample ring buffer via `np.roll`. There is no shared-mutable state beyond the ring buffer, which is protected by a `threading.Lock`.

The render thread calls `analyze()` once per frame. It acquires the lock, copies the buffer, releases immediately, then applies a Hanning window and computes `np.fft.rfft`. The spectrum is log10-scaled (`log10(1 + 9 × spec × norm) / log10(10)`) so quiet content remains visible — this is the key behavioral difference from the browser prototypes, which use linear scaling on byte values. Band extraction and beat detection follow the same algorithm as the browser version, but the beat envelope is seeded from the dB-scaled bass value rather than the linear byte average, which makes it significantly more sensitive to transients. The 128-bin FFT texture is built using a vectorized index computation (`np.power(linspace, 1.8)`) rather than the loop used in Prototype 2, though the resampling math is equivalent.

**Rendering stack.** `moderngl` wraps OpenGL 3.3 core on top of a pygame window. There are two scenes toggled with the Space key, sharing an `AudioEngine` instance and per-scene FFT texture.

`TerrainScene` renders a 129×129 grid (16,641 vertices, about 33k triangles) where height displacement happens in the vertex shader. The shader maps each vertex's UV radial distance from center to an FFT bin, so a disk of radius 0 samples bass and radius 1 samples the upper spectrum. On top of the FFT energy it adds a traveling ripple (`sin(r×20 - time×3)`) and a gentle additive noise term so the terrain has shape even in silence. The coloring uses HSV with hue offset by vertex height, plus a rim-glow term (`smoothstep(0.5, 1.5, height) × 0.6`) that lights up peaks independently of the base hue — this gives the terrain a sense of depth without any lighting calculation.

`SculptureScene` starts from an icosahedron subdivided 4 times (producing a smooth sphere approximation) and displaces each vertex outward along its normal in the vertex shader. The displacement is mapped from the sphere's spherical coordinates to FFT UV: azimuth wraps the equator to the full frequency spectrum, polar angle maps top-to-bottom, and the whole UV shifts forward over time so the pattern rotates. This means north-facing vertices respond to different frequency content than equator-facing ones, giving the sculpture an organic asymmetric swell that avoids the uniform "balloon on a beat" look.

The camera is spherical-coordinate-based (`azimuth`, `elevation`, `distance`) with continuous keyboard input via `pygame.key.get_pressed()`. Arrow keys orbit the camera; `+`/`-` adjust sensitivity; `h` cycles hue by 0.05; `f` toggles fullscreen without restarting the audio stream; `r` resets camera. The projection is standard 60° perspective. `--list-devices` prints sounddevice's device table; `--device` accepts either an integer index or a substring of the device name, resolved at startup.

**Performance characteristics.** This is the most CPU-efficient of the three because numpy's FFT and the terrain mesh are both small. The 120fps cap in the pygame clock is the actual limiter on fast machines, not GPU throughput. The main extension risk is the icosphere subdivision level: subdiv=4 produces 5,120 triangles; subdiv=5 produces 20,480. For smooth animation they are both cheap; for wireframe overlays or per-face normal computation they diverge.

### UI/UX direction

The native prototype has the most immersive 3D presence. Where the browser prototypes are 2D surfaces you watch through a window, the terrain and sculpture feel like objects you are examining. The terrain scene reads as geological — reactive, landscape-scale, somewhere between a seismograph and an alien terrain model. The sculpture scene reads as biological — a membrane or organism that breathes and spikes with the music.

The interaction model is exploratory. Keyboard orbit encourages the user to find angles: the terrain looks entirely different from directly above (a frequency-ring topography map) versus from the side (a mountain range profile). The hue key cycles the palette without stopping playback. The experience category is contemplative-reactive; it rewards looking rather than glancing.

### User workflow

1. Install dependencies: `pip install -r prototype-3-native-terrain/requirements.txt`. This pulls in `pygame`, `moderngl`, `sounddevice`, `numpy`, and `pyrr`.
2. Check your audio device: `python prototype-3-native-terrain/visualizer.py --list-devices`. Find the index or name of the input you want.
3. Run with that device: `python prototype-3-native-terrain/visualizer.py --device "Built-in Microphone"` (substring match). Omit `--device` to use the system default.
4. The window opens in terrain mode. Arrow keys orbit the camera; Space switches to the sculpture scene.
5. `+`/`-` raise and lower sensitivity. `h` cycles the base hue. `f` toggles fullscreen. `r` resets the camera.
6. `q` or Escape quits cleanly, stopping the audio stream before exit.

Optional flags: `--scene sculpture` to start in sculpture mode; `--fullscreen` to skip the windowed phase; `--width`/`--height` to set a non-default resolution; `--samplerate 48000` if your device prefers 48k.

---

## Prototype 4 — Model Deform

### Architecture

**Audio pipeline.** Identical in contract to Prototypes 1 and 2 — the same `AudioEngine` class with the same three input paths, the same FFT 2048 analyser with `smoothingTimeConstant` 0.78, and the same `buildFFTTexture(out)` method that log-resamples 1024 analyser bins into 128 output bins (`Math.pow(t, 1.8)` index mapping). The resampled data is written each frame into a `Uint8Array` that backs a Three.js `DataTexture` (128×1, `RedFormat`, `UnsignedByteType`). Setting `needsUpdate = true` on the texture each frame triggers an upload to GPU without any buffer reallocation.

**Rendering stack.** Three.js manages the scene graph, camera, and WebGL2 context. The subject is a `THREE.TorusKnotGeometry(1.8, 0.55, 512, 64, 2, 3)` — a 2,3-torus knot (trefoil) with 512 tubular segments and 64 radial segments, yielding approximately 33,000 vertices. The geometry is static on the CPU; all deformation happens in the vertex shader.

The key UV mapping insight: `uv.x` on a `TorusKnotGeometry` runs 0→1 continuously along the tubular path of the knot. This makes it a natural carrier for the FFT spectrum — the shader applies a slight log bias (`pow(uv.x, 0.75)`) and samples the FFT texture at that position, so the bass end of the spectrum deforms one region of the knot and the treble end deforms another. Because the 2,3-knot winds twice around its axis before closing, the same frequency region appears in two spatially separated but topologically connected locations, creating the characteristic doubled spiral deformation pattern.

The vertex shader computes displacement as the sum of three terms: the FFT-driven component (`e × strength × sensitivity`), a slow sinusoidal wobble keyed to both `uv.x` (along the path) and `uv.y` (around the cross-section) that keeps the mesh alive during silence, and a treble-driven micro-ripple that oscillates around the tube cross-section (`sin(uv.y × 4 × 2π + time × 5) × 0.03 × treble`). The final displacement vector is `normal × disp`, added to the vertex position in local space. The original (pre-displacement) normal is passed to the fragment shader for lighting, which is correct for smooth, continuous deformation.

The fragment shader computes a Fresnel term (`pow(1 - dot(N,V), 3.5)`) for silhouette rim glow, applies a HSV color whose hue shifts proportionally to displacement amount plus a slow global time drift, adds a simple key-light diffuse for depth, and overlays a complementary-hue rim color on the Fresnel mask. The complementary hue is `fract(uHue + 0.5)` — exactly opposite on the color wheel — so whatever base hue is selected, the silhouette rim is always high-contrast.

Post-processing uses two passes: `UnrealBloomPass` (strength 1.1, radius 0.6, threshold 0.0) catches the bright rim and peak-displacement regions and builds halos, and a custom `ShaderPass` implements chromatic aberration by offsetting the R channel outward from screen center and the B channel inward by `(vUv - 0.5) × (0.003 + beat × 0.018)`. The CA amount is negligible at rest but snaps visibly on drum hits, giving the beat detector a direct perceptual outlet.

**Performance characteristics.** At ~33k vertices plus two post-processing passes, the bottleneck is almost always the bloom pass rather than vertex throughput. On a mid-range GPU at 1440p this is solidly above 60fps. On an integrated GPU the bloom pass at full resolution is the risk; halving the pixel ratio cap from 2.0 to 1.5 or reducing `UnrealBloomPass` resolution is the first lever if needed. Unlike Prototype 1, reducing vertex count meaningfully changes the visual quality (fewer tubular segments means visible faceting when the knot deforms), so the tube segment count is less negotiable than P1's particle count.

### UI/UX direction

Prototype 4 occupies the space between Prototype 1's field-of-stars diffusion and Prototype 2's tunnel immersion — there is one discrete object, centered, rotating slowly, that the viewer can examine from any angle. The visual language is sculptural: a single luminous form in a dark void that changes shape with the music. The slow constant rotation (0.09 rad/s on Y plus a gentle sinusoidal X tilt) means the object is always revealing a new face without requiring user interaction, but OrbitControls lets an engaged viewer lock onto a specific angle.

The hue-by-displacement coloring produces an X-ray-like reading of the audio energy distribution: at rest, the knot is a relatively uniform color; under bass-heavy music, the bass-frequency regions swell outward and shift hue, creating a spatial map of which frequencies are dominant. The complementary Fresnel rim ties the silhouette to the color palette regardless of deformation state, ensuring the form always reads cleanly against the dark background.

The experience category is focal-reactive. It works as a center-stage display behind a performer, as a gallery installation piece, or as a screensaver-grade ambient display — but unlike Prototype 1, it draws the eye to a specific object rather than filling the frame with distributed motion.

### User workflow

1. Open `prototype-4-model-deform.html` in Chrome or Firefox (any browser with WebGL2 and Web Audio).
2. From the Audio input dropdown, pick your source: Microphone, Browser tab audio, or Local file. Same tab-audio caveat as Prototypes 1 and 2 applies — tick "Share tab audio" in the Chrome share picker.
3. Click Start. The status bar turns green and confirms the active source.
4. Drag to orbit the knot, scroll to zoom. The knot rotates on its own; orbit lets you find a preferred viewing angle and hold it.
5. Adjust the three sliders: Sensitivity scales the audio response globally; Base hue sets the color palette (the complementary rim shifts automatically); Deform strength scales the physical displacement amplitude independently of sensitivity — useful for tuning the visual to quieter or louder material.
6. Click Stop to disconnect audio. The knot continues rotating and wobbling at rest.

---

## Tradeoffs and which to pick

**Pick Prototype 1 (Particle Galaxy)** when the session is long and the viewer is passive. The galaxy never needs attention to look good — the camera drifts, the particles orbit, and the additive blending keeps it readable across a wide range of music energy levels. The Three.js dependency is the largest footprint, but it buys reliable cross-browser matrix math, OrbitControls, and the bloom pass without any maintenance cost. The bloom post-processing pass is also the easiest place to extend: additional passes (depth-of-field, glitch, LUT color grade) drop in with two lines. The main limitation is the fixed particle count: 200k is a reasonable ceiling, and you cannot reactively vary geometry topology without rebuilding the buffer.

**Pick Prototype 2 (Shader Tunnel)** when visual density and forward motion matter more than navigability. Because the scene is entirely implicit — defined by the SDF rather than any mesh — it has no polygon budget and no geometry allocation. Adding a new surface feature means adding a new SDF term, which is two to five lines of GLSL. The kaleidoscope fold in particular is a one-line manipulation of the angular coordinate that produces dramatic visual results. The limitation is debuggability: there is no scene graph, no object to inspect, no Three.js helper objects. When the shader misbehaves you are reading GLSL error output and working through the march geometry by hand. It is also the hardest to extend toward 3D navigation, because the camera is baked into the ray direction calculation.

**Pick Prototype 3 (Native Terrain)** when you need a desktop-first, offline tool with a Python extension path, or when the audio source must be a hardware device rather than a browser media stream. The architecture is the most separation-clean of the three: `AudioEngine` can be replaced by any class that provides `bass`, `mid`, `treble`, `beat`, and `fft_texture_bytes()`. New scenes drop in by subclassing `Scene` and implementing `render()`. The numpy FFT path makes it easy to add pitch detection, onset detection, or MIDI output alongside the existing analysis. The trade-off is distribution: it requires Python plus five native dependencies, which adds friction compared to opening an HTML file. It is also the only prototype without a file-input mode — it is microphone/line-in only.

**Pick Prototype 4 (Model Deform)** when the context is a single focal object — a live performance backdrop where the performer stands in front of the screen, a gallery piece where viewers circle the display, or any context where a clearly-shaped form communicates better than an abstract field or tunnel. Swapping the torus knot for a different geometry (a skull, a custom GLTF mesh, a procedurally generated head) requires only changing the `TorusKnotGeometry` constructor and re-checking that the geometry has UVs with the same `uv.x`-along-path convention. The post-processing pipeline (bloom + CA) is the most compositional of the four prototypes: additional passes slot in cleanly.

For building toward a shippable product, Prototype 1 is the best starting point: it has the cleanest separation between the audio engine and the renderer, the most accessible interaction model, and the lowest dependency risk. Prototype 3 is the best platform for adding analysis intelligence (pitch, chord detection, BPM grid) because numpy is the right tool for that work. Prototype 2 is a specialized aesthetic choice — breathtaking in the right context, brittle to extend. Prototype 4 is the most natural starting point if the end goal is a named, branded visual identity around a specific 3D form.
