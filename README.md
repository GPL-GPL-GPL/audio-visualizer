# audio-visualizer

Real-time 3D music visualizer. Three prototypes exploring different rendering approaches against the same audio-analysis pipeline (FFT → bass/mid/treble bands + beat envelope).

All three accept the same three audio sources: microphone / line-in, browser tab audio (browser prototypes), and local MP3/WAV. The native prototype can also read any system input device (Stereo Mix, VB-Cable, BlackHole, PulseAudio monitor) so Spotify / Rekordbox / YouTube work without extra drivers.

## Prototypes

### 1. `prototype-1-particle-galaxy.html` — Three.js particle galaxy

~200,000 GPU points arranged in a spiral galaxy. Per-particle radius, size, and hue are driven by the FFT bands through a custom `ShaderMaterial`. Bloom post-processing via `EffectComposer` + `UnrealBloomPass`. Single file, opens directly in Chrome.

### 2. `prototype-2-shader-tunnel.html` — Raw WebGL2 raymarched tunnel

One full-screen fragment shader doing raymarched SDF geometry. FFT bins uploaded as a 1D texture every frame and sampled from GLSL. Kaleidoscope + palette presets (Neon / Sunset / Ice / Toxic / Monochrome). No geometry — everything is math. Scales trivially to 4K.

### 3. `prototype-3-native-terrain/` — Python desktop (moderngl + pygame)

Native OpenGL 3.3 desktop app, two scenes: a 128×128 heightmap deformed by the FFT, and a morphing icosahedron sculpture. Uses `sounddevice` for direct system audio capture, so latency is materially lower than the browser prototypes (~5–15 ms vs. ~20–50 ms).

## Comparison

| | Particle Galaxy | Shader Tunnel | Native Terrain |
|---|---|---|---|
| Platform | Browser | Browser | Desktop (Python) |
| Rendering | Geometry (Points) | Pure shader | Geometry (mesh) |
| CPU cost | Low | Near zero | Low |
| GPU cost | Medium | Medium–high | Low |
| Best for | Density, depth | Abstract / club | DJ / immersive |
| Audio latency | ~20–50 ms | ~20–50 ms | ~5–15 ms |
| Extend w/ Spotify Web API | Yes | Yes | Needs auth bridge |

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
