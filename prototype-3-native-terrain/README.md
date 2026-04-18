# Prototype 3 — Reactive Terrain + Sculpture (Native Python)

A desktop real-time 3D audio visualizer written in Python, using `moderngl` (OpenGL 3.3 core) for rendering, `pygame` for the window + input, `sounddevice` for system audio capture, and `numpy` for FFT. Two scenes, switchable at runtime.

## Scenes

1. **Reactive terrain** — a 128×128 vertex grid whose heights are sampled per-frame from the live FFT (uploaded as a 1D texture). Deformed rows ripple outward from the listener. Phong-lit with a hot/cold height ramp; bloom-ish rim glow.
2. **Morphing sculpture** — a subdivided icosahedron that breathes with the bass, spikes with the treble, and hue-shifts on beats. The vertex shader displaces along the normal using spherical harmonics modulated by FFT bins.

## Install

```
pip install -r requirements.txt
```

On Windows, PyAudio/sounddevice needs the PortAudio binaries — `sounddevice` bundles them, so `pip install sounddevice` should just work. If you hit a wheel error, try `pip install --upgrade pip setuptools wheel` first.

> **Windows shortcut:** a `run.bat` is included. Double-click it (or run it from any terminal) and it will launch the visualizer against the local `.venv` automatically. No activation step needed. Pass flags the same way: `run.bat --scene sculpture`.

## Run

```
python visualizer.py
```

Optional flags:

```
python visualizer.py --list-devices          # print all audio input devices
python visualizer.py --device "Stereo Mix"   # capture this device (supports substring match)
python visualizer.py --samplerate 48000      # default 44100
python visualizer.py --fullscreen
python visualizer.py --scene sculpture       # start on the sculpture scene
```

## Capturing Spotify / Rekordbox / YouTube

The easiest cross-platform path is to route your system audio into a recording device that `sounddevice` can read.

- **Windows** — enable "Stereo Mix" under Sound settings → Recording devices → Show disabled devices. Then `--device "Stereo Mix"`. If your driver doesn't have Stereo Mix, install the free [VB-Audio Cable](https://vb-audio.com/Cable/) and set it as your default output device, then `--device "CABLE Output"`.
- **macOS** — install [BlackHole](https://existential.audio/blackhole/) (2-channel version), create a Multi-Output device in Audio MIDI Setup that includes BlackHole + your speakers, set it as system output, then `--device "BlackHole"`.
- **Linux (PulseAudio/PipeWire)** — every output has a `.monitor` source. `--device "alsa_output.pci-0000_00_1f.3.analog-stereo.monitor"` (list with `--list-devices`).

## Controls

| Key | Action |
|---|---|
| `Space` | Toggle scene (Terrain ↔ Sculpture) |
| `←` `→` `↑` `↓` | Orbit camera |
| `+` / `-` | Sensitivity up / down |
| `h` | Cycle hue offset |
| `f` | Toggle fullscreen |
| `r` | Reset camera |
| `q` or `Esc` | Quit |

## Architecture

```
visualizer.py
├─ AudioEngine          # sounddevice InputStream → ring buffer → numpy FFT
│   ├─ bands()          # bass/mid/treble + beat envelope
│   └─ fft_texture()    # 128-bin log-spaced uint8 for upload to GL
│
├─ Scene (ABC)
│   ├─ TerrainScene     # 128x128 grid, vertex-shader displacement from FFT texture
│   └─ SculptureScene   # icosahedron, normal-based displacement
│
└─ App                  # pygame main loop, moderngl context, UI overlay
```
