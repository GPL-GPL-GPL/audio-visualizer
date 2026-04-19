import { tip } from './tooltip.js';

const TIPS = {
  add:     'Create a new route. A route sends one signal source (band / LFO / beat) to one modulatable scene parameter with shaping applied.',
  empty:   "No routes yet. Click '+ Add route' to connect a source to a scene parameter.",
  src:     "Signal source to modulate from. 'band.*' = frequency-band energies (0..1). 'mod.*' = LFO output (-1..1 scaled by depth). 'audio.beat' = transient pulse (0..1) auto-detected from the bass envelope.",
  dest:    'Target scene parameter. Only parameters marked as modulatable on the active scene appear here. Switching scenes rebuilds this list.',
  amount:  'Multiplier applied to the source signal before it adds into the param. Negative inverts (e.g. bass at -1 subtracts from the base value). Values outside -1..1 can exaggerate or clip motion.',
  offset:  'Constant value added on top, independent of the source. Useful to re-center a modulation range without changing the base in scene-params.',
  curve:   'Signal shaping applied before amount/offset. Linear = identity. Exponential = emphasizes loud peaks / squashes quiet. Logarithmic = boosts quiet detail. Smoothstep = S-curve, tames extremes.',
  remove:  'Delete this route. The destination param returns to its base value.',
};

export function createRouterPanel(pane, router, getSources, getDests, onChange) {
  let folder = null;

  function optionsFor(ids) {
    const o = { '(none)': '' };
    for (const id of ids) o[id] = id;
    return o;
  }

  function rebuild() {
    if (folder) { try { folder.dispose(); } catch(e) {} }
    folder = pane.addFolder({ title: 'Routes', expanded: true });

    tip(folder.addButton({ title: '+ Add route' }), TIPS.add).on('click', () => {
      const srcs = getSources();
      const dests = getDests();
      router.add({
        srcId: srcs[0] ?? '',
        destId: dests[0] ?? '',
        amount: 1,
        offset: 0,
        curve: 'lin',
      });
      rebuild();
      onChange?.();
    });

    if (router.list().length === 0) {
      tip(folder.addBlade({ view: 'text', label: 'empty', parse: v => v, value: 'no routes yet', disabled: true }), TIPS.empty);
      return;
    }

    for (const r of router.list()) {
      const title = `${short(r.srcId)} → ${short(r.destId)}`;
      const sub = folder.addFolder({ title, expanded: false });
      tip(sub.addBinding(r, 'srcId',  { label: 'source', options: optionsFor(getSources()) }), TIPS.src)
        .on('change', () => { sub.title = `${short(r.srcId)} → ${short(r.destId)}`; onChange?.(); });
      tip(sub.addBinding(r, 'destId', { label: 'dest', options: optionsFor(getDests()) }), TIPS.dest)
        .on('change', () => { sub.title = `${short(r.srcId)} → ${short(r.destId)}`; onChange?.(); });
      tip(sub.addBinding(r, 'amount', { min: -2, max: 2, step: 0.01 }), TIPS.amount);
      tip(sub.addBinding(r, 'offset', { min: -1, max: 1, step: 0.01 }), TIPS.offset);
      tip(sub.addBinding(r, 'curve', {
        options: { Linear: 'lin', Exponential: 'exp', Logarithmic: 'log', Smoothstep: 'smoothstep' },
      }), TIPS.curve);
      tip(sub.addButton({ title: 'Remove' }), TIPS.remove).on('click', () => {
        router.remove(r.id);
        rebuild();
        onChange?.();
      });
    }
  }

  function short(s) {
    if (!s) return '—';
    const parts = s.split('.');
    return parts[parts.length - 1];
  }

  rebuild();
  return { rebuild };
}
