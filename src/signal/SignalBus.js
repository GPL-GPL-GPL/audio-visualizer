export class SignalBus {
  constructor() {
    this._map = new Map();
    this._subs = new Set();
  }
  set(key, value) { this._map.set(key, value); }
  get(key) { return this._map.get(key); }
  has(key) { return this._map.has(key); }
  delete(key) { this._map.delete(key); }
  keys() { return this._map.keys(); }
  entries() { return this._map.entries(); }
  subscribe(fn) { this._subs.add(fn); return () => this._subs.delete(fn); }
  notify() { for (const fn of this._subs) fn(this); }
}
