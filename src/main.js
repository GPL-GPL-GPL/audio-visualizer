import { Pane } from 'tweakpane';
import * as THREE from 'three';

import { AudioEngine, FFT_BINS } from './audio/AudioEngine.js';
import { SignalBus } from './signal/SignalBus.js';
import { defaultBands } from './signal/Band.js';
import { ModulatorHost } from './signal/Modulator.js';
import { Router } from './signal/Router.js';

import { createGalaxy } from './scenes/galaxy/index.js';
import { createTunnel } from './scenes/tunnel/index.js';
import { createDeform } from './scenes/deform/index.js';
import { createOrbit }  from './scenes/orbit/index.js';

import { createModulatorPanel }   from './ui/ModulatorPanel.js';
import { createRouterPanel }      from './ui/RouterPanel.js';
import { createSceneParamsPanel } from './ui/SceneParams.js';
import { createBandsPanel }       from './ui/BandsPanel.js';
import { createPresetManager }    from './ui/PresetManager.js';
import { createMinimap }          from './ui/Minimap.js';

const $ = id => document.getElementById(id);

// Core state
const bus     = new SignalBus();
const audio   = new AudioEngine();
const bandSet = defaultBands();
const modHost = new ModulatorHost();
const router  = new Router();
// Global tempo — published to the bus as `audio.bpm` so sync'd LFOs lock to it.
const tempo   = { bpm: 120 };

// Scenes (all initialized on their own canvases so switching is instant)
const scenes = {
  galaxy: createGalaxy($('canvas-galaxy')),
  tunnel: createTunnel($('canvas-tunnel')),
  deform: createDeform($('canvas-deform')),
  orbit:  createOrbit($('canvas-orbit')),
};
let activeId = 'galaxy';

function activeScene() { return scenes[activeId]; }

function switchTo(id) {
  if (id === activeId || !scenes[id]) return;
  activeId = id;
  document.querySelectorAll('.scene-canvas').forEach(c =>
    c.classList.toggle('active', c.id === 'canvas-' + id));
  document.querySelectorAll('#tabs button').forEach(b =>
    b.classList.toggle('active', b.dataset.scene === id));
  scenes[id].onResize(innerWidth, innerHeight);
  sceneParamsPanel.rebuild();
  routerPanel.rebuild();
  minimap.show(id === 'galaxy');
}
document.querySelectorAll('#tabs button').forEach(b => {
  b.addEventListener('click', () => switchTo(b.dataset.scene));
});

// Every .panel gets a collapse toggle via its header button.
document.querySelectorAll('.panel .collapse-btn').forEach(btn => {
  btn.addEventListener('click', () => btn.closest('.panel').classList.toggle('collapsed'));
});

// Galaxy viewfinder — hidden unless galaxy is active.
const minimap = createMinimap({
  container: document.body,
  getActiveScene: activeScene,
  getActiveId: () => activeId,
});
minimap.show(activeId === 'galaxy');

// Tweakpane — mount point is #pane
const pane = new Pane({ container: $('pane'), title: 'Patch' });

// Tempo — global BPM + tap-tempo button. Published to bus as 'audio.bpm'.
// Sync'd LFOs read it each frame and scale their rate into cycles-per-beat.
const tempoFolder = pane.addFolder({ title: 'Tempo', expanded: true });
tempoFolder.addBinding(tempo, 'bpm', { min: 40, max: 240, step: 0.5, label: 'BPM' });
const taps = [];
tempoFolder.addButton({ title: 'Tap tempo' }).on('click', () => {
  const now = performance.now();
  // Drop old taps (>2.5s since last) so stale sessions don't skew the average.
  if (taps.length && now - taps[taps.length - 1] > 2500) taps.length = 0;
  taps.push(now);
  if (taps.length > 5) taps.shift();
  if (taps.length >= 2) {
    let sum = 0;
    for (let i = 1; i < taps.length; i++) sum += taps[i] - taps[i - 1];
    const avgMs = sum / (taps.length - 1);
    tempo.bpm = Math.round((60000 / avgMs) * 10) / 10;
    pane.refresh();
  }
});

function getSources() {
  const out = [];
  for (const b of bandSet.list())  out.push('band.' + b.name);
  for (const m of modHost.list()) out.push('mod.' + m.name);
  out.push('audio.beat');
  return out;
}
function getDests() {
  const s = activeScene();
  return s.schema.filter(x => x.modulatable).map(x => 'scene.' + s.id + '.' + x.key);
}

const sceneParamsPanel = createSceneParamsPanel(pane, activeScene, () => {});
const bandsPanel       = createBandsPanel(pane, bandSet, () => routerPanel.rebuild());
const modPanel         = createModulatorPanel(pane, modHost, getSources, (evt) => {
  // On modulator rename we have to rewrite any routes pointing to the old name.
  if (evt && evt.type === 'rename') {
    const oldId = 'mod.' + evt.oldName, newId = 'mod.' + evt.newName;
    for (const r of router.list()) if (r.srcId === oldId) r.srcId = newId;
  }
  routerPanel.rebuild();
});
const routerPanel = createRouterPanel(pane, router, getSources, getDests, () => {});

createPresetManager({
  pane, bandSet, modHost, router, scenes,
  getActiveId: () => activeId,
  switchTo,
  panels: { bands: bandsPanel, mods: modPanel, router: routerPanel, sceneParams: sceneParamsPanel },
});

// Audio input UI (plain DOM — kept out of Tweakpane for clarity)
const statusEl = $('status');
const setStatus = (msg, cls = '') => { statusEl.textContent = msg; statusEl.className = cls; };
$('inputSel').addEventListener('change', e => { if (e.target.value === 'file') $('fileInput').click(); });
let fileChosen = null;
$('fileInput').addEventListener('change', e => { fileChosen = e.target.files[0] || null; });

$('startBtn').addEventListener('click', async () => {
  const kind = $('inputSel').value;
  try {
    if      (kind === 'mic')  { await audio.startMic(); setStatus('Live from microphone.', 'ok'); }
    else if (kind === 'tab')  { await audio.startTab(); setStatus('Live from shared tab.', 'ok'); }
    else if (kind === 'file') {
      if (!fileChosen) { $('fileInput').click(); setStatus('Pick an audio file first.', 'err'); return; }
      await audio.startFile(fileChosen); setStatus('Playing: ' + fileChosen.name, 'ok');
    } else { setStatus('Pick a source.', 'err'); return; }
    $('startBtn').disabled = true; $('stopBtn').disabled = false;
  } catch (e) { console.error(e); setStatus('Error: ' + e.message, 'err'); }
});
$('stopBtn').addEventListener('click', () => {
  audio.stop(); setStatus('Stopped.'); $('startBtn').disabled = false; $('stopBtn').disabled = true;
});

// Fullscreen — button + F key.
function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen().catch(() => {});
  }
}
$('fullscreenBtn').addEventListener('click', toggleFullscreen);
addEventListener('keydown', e => {
  // Ignore when typing in any text field
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (e.key === 'f' || e.key === 'F') toggleFullscreen();
  else if (e.key === ' ' || e.code === 'Space') {
    e.preventDefault(); // don't let the browser scroll or re-click the last button
    activeScene().resetView?.();
  }
});

// Resize every canvas so switching never reveals a stale buffer.
addEventListener('resize', () => {
  for (const s of Object.values(scenes)) s.onResize(innerWidth, innerHeight);
});

// Meters
const meter = {
  bass: { bar: $('mBass'), val: $('vBass') },
  mid:  { bar: $('mMid'),  val: $('vMid')  },
  tre:  { bar: $('mTre'),  val: $('vTre')  },
};

// Render loop
const fftData = new Uint8Array(FFT_BINS);
const clock = new THREE.Clock();
let frames = 0, fpsLast = performance.now();
function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, clock.getDelta());

  // 1. Audio → bus (beat + analyser state)
  audio.update(dt, bus);
  // 2. Bands → bus
  bandSet.update(audio, bus);
  // 2b. Publish tempo so sync'd LFOs can lock to it.
  bus.set('audio.bpm', tempo.bpm);
  // 3. Modulators → bus
  modHost.update(dt, bus);
  // 4. Router applies routes to the active scene's params (_base → _current)
  router.apply(bus, activeScene());
  // 5. Shared FFT for scenes that want it
  audio.buildFFTTexture(fftData);
  // 6. Active scene renders
  activeScene().update(dt, bus, fftData);
  // 7. Refresh Tweakpane live readouts (band/LFO graphs)
  pane.refresh();

  // Meters read back-compat bands directly from the bus
  const bass = bus.get('band.bass')   ?? 0;
  const mid  = bus.get('band.mid')    ?? 0;
  const tre  = bus.get('band.treble') ?? 0;
  meter.bass.bar.style.height = (bass * 100).toFixed(0) + '%';
  meter.mid.bar.style.height  = (mid  * 100).toFixed(0) + '%';
  meter.tre.bar.style.height  = (tre  * 100).toFixed(0) + '%';
  meter.bass.val.textContent  = bass.toFixed(2);
  meter.mid.val.textContent   = mid.toFixed(2);
  meter.tre.val.textContent   = tre.toFixed(2);

  frames++;
  const now = performance.now();
  if (now - fpsLast > 500) {
    $('fps').textContent = (frames * 1000 / (now - fpsLast)).toFixed(0) + ' fps · ' + activeId;
    frames = 0; fpsLast = now;
  }
}
tick();
