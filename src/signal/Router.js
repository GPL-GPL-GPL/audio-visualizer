const CURVES = {
  lin:        x => x,
  exp:        x => Math.sign(x) * x * x,
  log:        x => Math.sign(x) * Math.sqrt(Math.abs(x)),
  smoothstep: x => {
    const a = Math.max(-1, Math.min(1, x));
    const u = (a + 1) * 0.5;
    return (u * u * (3 - 2 * u)) * 2 - 1;
  },
};

export class Router {
  constructor() {
    this.routes = [];
    this._nextId = 1;
  }
  add({ srcId, destId, amount = 1, offset = 0, curve = 'lin' } = {}) {
    const id = this._nextId++;
    this.routes.push({ id, srcId, destId, amount, offset, curve });
    return id;
  }
  remove(id) { this.routes = this.routes.filter(r => r.id !== id); }
  update(id, patch) {
    const r = this.routes.find(r => r.id === id);
    if (r) Object.assign(r, patch);
  }
  get(id) { return this.routes.find(r => r.id === id); }
  list() { return this.routes; }
  clear() { this.routes = []; }

  apply(bus, scene) {
    if (!scene || !scene.params) return;
    for (const p of scene.params) p._current = p._base;
    const byKey = new Map();
    for (const p of scene.params) byKey.set('scene.' + scene.id + '.' + p.key, p);
    for (const r of this.routes) {
      const p = byKey.get(r.destId);
      if (!p) continue;
      const src = bus.get(r.srcId);
      if (src === undefined) continue;
      const fn = CURVES[r.curve] || CURVES.lin;
      p._current += fn(src) * r.amount + r.offset;
    }
  }
}
