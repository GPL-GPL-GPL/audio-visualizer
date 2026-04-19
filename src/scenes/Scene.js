export class SceneParam {
  constructor({ key, label, min, max, default: def, step = 0.01, modulatable = false, wrap = false }) {
    this.key = key;
    this.label = label ?? key;
    this.min = min;
    this.max = max;
    this.default = def;
    this.step = step;
    this.modulatable = modulatable;
    this.wrap = wrap;
    this._base = def;
    this._current = def;
  }
  value() {
    if (this.wrap) {
      const range = this.max - this.min;
      let v = this._current - this.min;
      v = ((v % range) + range) % range;
      return v + this.min;
    }
    return this._current;
  }
}

export function makeParams(schema) {
  return schema.map(s => new SceneParam(s));
}

export function readParam(params, key) {
  const p = params.find(x => x.key === key);
  return p ? p.value() : 0;
}

export function setBase(params, key, value) {
  const p = params.find(x => x.key === key);
  if (p) { p._base = value; p._current = value; }
}
