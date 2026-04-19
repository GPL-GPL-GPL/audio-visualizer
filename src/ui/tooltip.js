// Attach a native browser tooltip to a Tweakpane blade (binding / button / folder).
// Tweakpane v4 exposes `.element` as the blade's root HTMLElement.
export function tip(blade, text) {
  if (blade?.element && text) blade.element.title = text;
  return blade;
}
