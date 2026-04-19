import { Band } from '../signal/Band.js';
import { tip } from './tooltip.js';
import { chillPulse, rushHour, meditate } from '../presets/demos.js';

const PRESET_VERSION = 1;

export function createPresetManager({
  pane, bandSet, modHost, router, scenes, getActiveId, switchTo, panels,
}) {
  function snapshot() {
    const sceneParams = {};
    for (const [id, s] of Object.entries(scenes)) {
      sceneParams[id] = {};
      for (const p of s.params) sceneParams[id][p.key] = p._base;
    }
    return {
      version: PRESET_VERSION,
      sceneId: getActiveId(),
      bands: bandSet.list().map(b => ({
        name: b.name, loHz: b.loHz, hiHz: b.hiHz, smoothing: b.smoothing,
      })),
      modulators: modHost.list().map(m => {
        const base = { name: m.name, type: m.type };
        if (m.type === 'lfo') {
          return { ...base, shape: m.shape, rate: m.rate, phase: m.phase, depth: m.depth, sync: m.sync };
        }
        if (m.type === 'beatCounter') {
          return { ...base, n: m.n, nOffset: m.nOffset, release: m.release, scale: m.scale };
        }
        if (m.type === 'env') {
          return { ...base, sourceId: m.sourceId, attack: m.attack, envRelease: m.envRelease, scale: m.scale };
        }
        if (m.type === 'chance') {
          return { ...base, probability: m.probability, release: m.release, scale: m.scale };
        }
        return base;
      }),
      routes: router.list().map(r => ({
        srcId: r.srcId, destId: r.destId, amount: r.amount, offset: r.offset, curve: r.curve,
      })),
      sceneParams,
    };
  }

  function apply(data) {
    if (!data || typeof data !== 'object') throw new Error('Invalid preset: not an object.');
    if (data.version !== PRESET_VERSION) {
      console.warn(`Preset version ${data.version} may not match current (${PRESET_VERSION}); proceeding best-effort.`);
    }

    // Bands
    bandSet.bands = [];
    for (const b of data.bands ?? []) bandSet.add(new Band(b));

    // Modulators — Modulator ctor picks whichever fields match its type.
    modHost.mods.clear();
    modHost._nextId = 1;
    for (const m of data.modulators ?? []) {
      modHost.add({ name: m.name, type: m.type ?? 'lfo', params: m });
    }

    // Routes
    router.clear();
    router._nextId = 1;
    for (const r of data.routes ?? []) router.add(r);

    // Scene params
    for (const [id, s] of Object.entries(scenes)) {
      const saved = data.sceneParams?.[id];
      if (!saved) continue;
      for (const p of s.params) {
        if (saved[p.key] !== undefined) s.setBase(p.key, saved[p.key]);
      }
    }

    // Active scene
    if (data.sceneId && data.sceneId !== getActiveId() && scenes[data.sceneId]) {
      switchTo(data.sceneId);
    }

    // Rebuild all panels to reflect new state
    panels.bands?.rebuild();
    panels.mods?.rebuild();
    panels.router?.rebuild();
    panels.sceneParams?.rebuild();
  }

  function download(name) {
    const filename = name || `preset-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    const blob = new Blob([JSON.stringify(snapshot(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  }

  function loadFromPrompt() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      const f = input.files[0];
      if (!f) return;
      try {
        const txt = await f.text();
        apply(JSON.parse(txt));
      } catch (e) {
        console.error(e);
        alert('Failed to load preset: ' + e.message);
      }
    };
    input.click();
  }

  async function copyToClipboard() {
    await navigator.clipboard.writeText(JSON.stringify(snapshot(), null, 2));
  }

  async function pasteFromClipboard() {
    try {
      const txt = await navigator.clipboard.readText();
      apply(JSON.parse(txt));
    } catch (e) {
      console.error(e);
      alert('Failed to paste preset: ' + e.message);
    }
  }

  // UI
  const folder = pane.addFolder({ title: 'Presets', expanded: false });

  const demosFolder = folder.addFolder({ title: 'Demos', expanded: true });
  tip(
    demosFolder.addButton({ title: 'Chill Pulse (Galaxy)' }),
    'Slow hue drift, bass-envelope swell, every 4th kick accentuates the spin flatten. Relaxed breathing feel.'
  ).on('click', () => apply(structuredClone(chillPulse)));
  tip(
    demosFolder.addButton({ title: 'Rush Hour (Tunnel)' }),
    'Mid-envelope drives speed, kaleidoscope sweeps, every 2nd kick punches exposure, 30% chance gate fires chaotic bursts.'
  ).on('click', () => apply(structuredClone(rushHour)));
  tip(
    demosFolder.addButton({ title: 'Meditate (Orbit)' }),
    'Glacial hue drift, long bass-sustain on the core, every 8th kick nudges exposure. Void skin, no fast transients.'
  ).on('click', () => apply(structuredClone(meditate)));

  tip(
    folder.addButton({ title: 'Save (download JSON)' }),
    'Download the current patch — bands, modulators, routes, active scene, and all scene-params — as a JSON file.'
  ).on('click', () => download());
  tip(
    folder.addButton({ title: 'Load (open JSON)' }),
    'Open a .json file and restore its patch. Overwrites the current state — download first if you want to keep it.'
  ).on('click', loadFromPrompt);
  tip(
    folder.addButton({ title: 'Copy to clipboard' }),
    'Put the current patch JSON on your clipboard — useful for quick sharing or dropping into a text editor.'
  ).on('click', copyToClipboard);
  tip(
    folder.addButton({ title: 'Paste from clipboard' }),
    'Load a patch from JSON already on your clipboard.'
  ).on('click', pasteFromClipboard);

  return { snapshot, apply, download, loadFromPrompt };
}
