import { tip } from './tooltip.js';

const TIPS = {
  addLFO: 'Low-Frequency Oscillator. Emits a periodic signal in [-depth..+depth] you can route anywhere. Good for slow hue sweeps, camera drift, breathing motion.',
  addBC:  "Beat counter. Fires a short pulse every Nth detected beat (with optional offset). Perfect for 'only every 4th bass kick triggers a bloom wash' style accents.",
  addEnv: "Envelope follower. Smooths any bus source with separate attack/release. Long release = the band 'sustains' after the beat dies — great for big swells.",
  addCh:  'Chance gate. Fires a pulse with probability P on each detected beat. Use to sprinkle unpredictability — 20% probability = roughly 1 in 5 beats.',

  name:   "Identifier used in routes (as 'mod.<name>'). Renaming auto-updates any existing routes that reference this modulator.",
  value:  'Live output of this modulator, graphed over time. If the graph is flat, check rate/depth/source/release.',
  remove: 'Delete this modulator. Any routes that referenced it will go silent (source lookup will return undefined).',

  // LFO
  shape:  'Waveform. Sine = smooth. Triangle = linear up/down. Saw = ramp then reset. Square = hard on/off. Sample & Hold = random stepped values that update once per cycle.',
  rate:   'Oscillation frequency. When Sync is off: Hz (cycles per second). When Sync is on: cycles per beat (0.25 = 1 cycle per 4 beats = whole note, 1 = quarter, 4 = sixteenth).',
  phase:  'Offset within the cycle (0–1). Useful to phase multiple LFOs against each other.',
  depth:  "Amplitude. At 1.0 the signal swings from -1 to +1; at 0.5 from -0.5 to +0.5. Combines with the route's 'amount'.",
  sync:   'Sync rate to the global BPM. When on, Rate means cycles-per-beat — so patching to tempo stays locked when you change BPM.',

  // BeatCounter
  bcN:     'Fire every Nth detected beat. 1 = every beat. 4 = every 4th (one per bar in 4/4). 16 = once per 4 bars.',
  bcOff:   "Start offset. N=4, offset=0 fires on beat 1, 5, 9…. offset=2 fires on 3, 7, 11…. Lets multiple BCs interleave without collision.",
  bcRel:   'Pulse decay time in milliseconds. 400 ms = smooth quarter-note-ish tail. 50 ms = sharp click. 2000 ms = long wash.',
  bcScale: "Output scale. 1.0 = default 0..1 pulse. 0..2 lets you attenuate or exaggerate before the route's amount.",

  // Envelope follower
  envSrc:  "Signal source to follow. Usually a band ('band.bass'). Can also follow another modulator.",
  envAtk:  'Attack time in ms. How fast the envelope catches up when the source rises. 10 ms = snappy. 200 ms = smooth climb.',
  envRel:  'Release time in ms. How slowly the envelope falls when the source drops. Long release = sustain/swell after the bass dies.',
  envScale:'Output scale multiplier after smoothing.',

  // Chance
  chProb:  '0..1. Probability of firing on each detected beat. 0.25 = roughly 1 in 4.',
  chRel:   'Pulse decay time in milliseconds (same meaning as beat-counter release).',
  chScale: 'Output scale multiplier.',
};

const SHAPE_OPTS = { Sine: 'sine', Triangle: 'triangle', Saw: 'saw', Square: 'square', 'Sample & Hold': 'sh' };

export function createModulatorPanel(pane, modHost, getSources, onChange) {
  let folder = null;

  function rebuild() {
    if (folder) { try { folder.dispose(); } catch(e) {} }
    folder = pane.addFolder({ title: 'Modulators', expanded: true });

    const add = folder.addFolder({ title: '+ Add modulator', expanded: false });
    tip(add.addButton({ title: '+ LFO' }), TIPS.addLFO).on('click', () => {
      modHost.add({ type: 'lfo', params: { shape: 'sine', rate: 0.5, phase: 0, depth: 1.0 } });
      rebuild(); onChange?.();
    });
    tip(add.addButton({ title: '+ Beat counter (every Nth)' }), TIPS.addBC).on('click', () => {
      modHost.add({ type: 'beatCounter', params: { n: 4, nOffset: 0, release: 400, scale: 1.0 } });
      rebuild(); onChange?.();
    });
    tip(add.addButton({ title: '+ Envelope follower' }), TIPS.addEnv).on('click', () => {
      modHost.add({ type: 'env', params: { sourceId: 'band.bass', attack: 80, envRelease: 300, scale: 1.0 } });
      rebuild(); onChange?.();
    });
    tip(add.addButton({ title: '+ Chance gate' }), TIPS.addCh).on('click', () => {
      modHost.add({ type: 'chance', params: { probability: 0.25, release: 400, scale: 1.0 } });
      rebuild(); onChange?.();
    });

    for (const m of modHost.list()) {
      const sub = folder.addFolder({ title: `${m.name} · ${m.type}`, expanded: false });

      const nameProxy = { name: m.name };
      tip(sub.addBinding(nameProxy, 'name'), TIPS.name).on('change', e => {
        const oldName = m.name;
        modHost.rename(m.id, e.value);
        sub.title = `${e.value} · ${m.type}`;
        onChange?.({ type: 'rename', oldName, newName: e.value });
      });

      if (m.type === 'lfo') {
        tip(sub.addBinding(m, 'shape', { options: SHAPE_OPTS }), TIPS.shape);
        tip(sub.addBinding(m, 'sync',  { label: 'Sync to BPM' }), TIPS.sync).on('change', () => rebuild());
        const rateOpts = m.sync
          ? { min: 0.125, max: 8, step: 0.125, label: 'Rate (/beat)' }
          : { min: 0.01,  max: 20, step: 0.01,  label: 'Rate (Hz)' };
        tip(sub.addBinding(m, 'rate',  rateOpts), TIPS.rate);
        tip(sub.addBinding(m, 'phase', { min: 0, max: 1, step: 0.001 }), TIPS.phase);
        tip(sub.addBinding(m, 'depth', { min: 0, max: 1, step: 0.001 }), TIPS.depth);
      } else if (m.type === 'beatCounter') {
        tip(sub.addBinding(m, 'n',       { min: 1, max: 64, step: 1, label: 'Every N beats' }), TIPS.bcN);
        tip(sub.addBinding(m, 'nOffset', { min: 0, max: 64, step: 1, label: 'Offset' }), TIPS.bcOff);
        tip(sub.addBinding(m, 'release', { min: 20, max: 3000, step: 10, label: 'Release (ms)' }), TIPS.bcRel);
        tip(sub.addBinding(m, 'scale',   { min: 0, max: 2, step: 0.01, label: 'Scale' }), TIPS.bcScale);
      } else if (m.type === 'env') {
        const opts = { '(none)': '' };
        for (const s of getSources()) opts[s] = s;
        tip(sub.addBinding(m, 'sourceId',   { options: opts, label: 'Source' }), TIPS.envSrc);
        tip(sub.addBinding(m, 'attack',     { min: 0,  max: 1000, step: 1, label: 'Attack (ms)' }), TIPS.envAtk);
        tip(sub.addBinding(m, 'envRelease', { min: 1,  max: 3000, step: 1, label: 'Release (ms)' }), TIPS.envRel);
        tip(sub.addBinding(m, 'scale',      { min: 0,  max: 2,    step: 0.01, label: 'Scale' }), TIPS.envScale);
      } else if (m.type === 'chance') {
        tip(sub.addBinding(m, 'probability', { min: 0, max: 1, step: 0.01, label: 'Probability' }), TIPS.chProb);
        tip(sub.addBinding(m, 'release',     { min: 20, max: 3000, step: 10, label: 'Release (ms)' }), TIPS.chRel);
        tip(sub.addBinding(m, 'scale',       { min: 0, max: 2, step: 0.01, label: 'Scale' }), TIPS.chScale);
      }

      const graphMin = m.type === 'lfo' ? -1 : 0;
      tip(sub.addBinding(m, '_value', {
        readonly: true, view: 'graph', min: graphMin, max: 1, label: 'out',
      }), TIPS.value);

      tip(sub.addButton({ title: 'Remove' }), TIPS.remove).on('click', () => {
        modHost.remove(m.id);
        rebuild();
        onChange?.({ type: 'remove' });
      });
    }
  }

  rebuild();
  return { rebuild };
}
