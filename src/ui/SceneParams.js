import { tip } from './tooltip.js';

export function createSceneParamsPanel(pane, getActiveScene, onChange) {
  let folder = null;

  function rebuild() {
    if (folder) { try { folder.dispose(); } catch(e) {} }
    const scene = getActiveScene();
    folder = pane.addFolder({ title: `Scene params — ${scene.id}`, expanded: true });

    for (const s of scene.schema) {
      const proxy = { [s.key]: scene.params.find(p => p.key === s.key)._base };
      const opts = { label: s.label ?? s.key };
      if (s.options) {
        opts.options = s.options;
      } else {
        opts.min = s.min;
        opts.max = s.max;
        opts.step = s.step ?? 0.01;
      }
      const binding = folder.addBinding(proxy, s.key, opts);
      tip(binding, s.description);
      binding.on('change', e => {
        scene.setBase(s.key, e.value);
        onChange?.();
      });
    }
  }

  rebuild();
  return { rebuild };
}
