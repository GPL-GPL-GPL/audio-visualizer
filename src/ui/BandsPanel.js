import { Band } from '../signal/Band.js';
import { tip } from './tooltip.js';

const TIPS = {
  add:       'Add a new frequency band. Bands average the FFT magnitude between loHz and hiHz and emit a 0-1 value on the bus as band.<name>.',
  name:      "Identifier used in routes (as 'band.<name>'). Renaming does NOT auto-update existing routes — you'll need to re-point them.",
  loHz:      'Lower frequency bound in Hz. 20Hz is the typical audible floor; sub-bass sits 20-60Hz, bass 60-200Hz.',
  hiHz:      'Upper frequency bound in Hz. 20000Hz is the audible ceiling; vocal presence 2-5kHz, air/brilliance 8-20kHz.',
  smoothing: 'Exponential smoothing factor (0-0.99). 0 = raw frame-to-frame response. 0.9 = heavy smoothing — slow to rise, slow to fall. Use smoothing to calm down jittery visuals.',
  value:     'Live output of this band, graphed over time. Confirm your lo/hi range is capturing the content you expect.',
  remove:    'Delete this band. Any routes that referenced it will go silent.',
};

export function createBandsPanel(pane, bandSet, onChange) {
  let folder = null;

  function rebuild() {
    if (folder) { try { folder.dispose(); } catch(e) {} }
    folder = pane.addFolder({ title: 'Bands', expanded: false });

    tip(folder.addButton({ title: '+ Add band' }), TIPS.add).on('click', () => {
      const n = bandSet.list().length + 1;
      bandSet.add(new Band({ name: 'band' + n, loHz: 200, hiHz: 2000 }));
      rebuild();
      onChange?.();
    });

    for (const b of bandSet.list()) {
      const sub = folder.addFolder({ title: b.name, expanded: false });
      const nameProxy = { name: b.name };
      tip(sub.addBinding(nameProxy, 'name'), TIPS.name).on('change', e => {
        b.name = e.value;
        sub.title = e.value;
        onChange?.();
      });
      tip(sub.addBinding(b, 'loHz', { min: 10, max: 20000, step: 1, label: 'Lo (Hz)' }), TIPS.loHz);
      tip(sub.addBinding(b, 'hiHz', { min: 10, max: 20000, step: 1, label: 'Hi (Hz)' }), TIPS.hiHz);
      tip(sub.addBinding(b, 'smoothing', { min: 0, max: 0.99, step: 0.01 }), TIPS.smoothing);
      tip(sub.addBinding(b, '_value', {
        readonly: true, view: 'graph', min: 0, max: 1, label: 'out',
      }), TIPS.value);
      tip(sub.addButton({ title: 'Remove' }), TIPS.remove).on('click', () => {
        bandSet.remove(b.name);
        rebuild();
        onChange?.();
      });
    }
  }

  rebuild();
  return { rebuild };
}
