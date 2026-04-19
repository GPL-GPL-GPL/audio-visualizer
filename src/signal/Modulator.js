// Modulator types:
//   lfo          — periodic oscillator (sine/tri/saw/sq/sh) in [-depth..+depth]
//   beatCounter  — fires a decaying pulse on every Nth detected beat (with optional offset)
//   env          — envelope follower over any bus source with A/R smoothing
//   chance       — probabilistic pulse gate on each beat
// All four share output slot `_value` so the panel can graph them identically.

const BEAT_THRESHOLD = 0.45; // edge-detect threshold on audio.beat (0..1)

export class Modulator {
  constructor({ id, name, type = 'lfo', params = {} }) {
    this.id = id;
    this.name = name;
    this.type = type;

    // LFO params
    this.shape = params.shape ?? 'sine';
    this.rate  = params.rate  ?? 0.5;
    this.phase = params.phase ?? 0;
    this.depth = params.depth ?? 1.0;
    // When sync=true, `rate` is interpreted as cycles-per-beat (0.25 = whole note,
    // 1 = quarter note, 4 = sixteenth). Effective Hz = rate * bpm / 60.
    this.sync  = params.sync  ?? false;

    // BeatCounter params
    this.n        = params.n        ?? 4;
    this.nOffset  = params.nOffset  ?? 0;
    this.release  = params.release  ?? 400; // ms (also shared by chance)
    this.scale    = params.scale    ?? 1.0; // shared by beatCounter/env/chance

    // Envelope-follower params
    this.sourceId   = params.sourceId   ?? 'band.bass';
    this.attack     = params.attack     ?? 80;  // ms
    this.envRelease = params.envRelease ?? 300; // ms

    // Chance params
    this.probability = params.probability ?? 0.25;

    // State
    this._t = 0; this._shHold = 0; this._shTimer = 0;   // LFO
    this._count = 0; this._lastBeat = 0; this._pulse = 0; // beatCounter / chance
    this._env = 0;                                       // env follower
    this._value = 0;
  }

  update(dt, bus) {
    switch (this.type) {
      case 'beatCounter': return this._updateBeatCounter(dt, bus);
      case 'env':         return this._updateEnv(dt, bus);
      case 'chance':      return this._updateChance(dt, bus);
      case 'lfo':
      default:            return this._updateLFO(dt, bus);
    }
  }

  _updateLFO(dt, bus) {
    const bpm = (bus && bus.get('audio.bpm')) || 120;
    const effectiveRate = this.sync ? this.rate * (bpm / 60) : this.rate;
    this._t += dt * effectiveRate;
    const phase = ((this._t + this.phase) % 1 + 1) % 1;
    let v;
    switch (this.shape) {
      case 'triangle': v = phase < 0.5 ? (phase * 4 - 1) : (3 - phase * 4); break;
      case 'saw':      v = phase * 2 - 1; break;
      case 'square':   v = phase < 0.5 ? 1 : -1; break;
      case 'sh': {
        this._shTimer += dt * effectiveRate;
        if (this._shTimer >= 1) {
          this._shTimer -= Math.floor(this._shTimer);
          this._shHold = Math.random() * 2 - 1;
        }
        v = this._shHold;
        break;
      }
      case 'sine':
      default:         v = Math.sin(phase * Math.PI * 2);
    }
    this._value = v * this.depth;
    return this._value;
  }

  _updateBeatCounter(dt, bus) {
    const beat = bus.get('audio.beat') ?? 0;
    const rising = beat > BEAT_THRESHOLD && this._lastBeat <= BEAT_THRESHOLD;
    this._lastBeat = beat;
    const n = Math.max(1, Math.round(this.n));
    if (rising) {
      this._count++;
      if ((this._count % n) === (Math.round(this.nOffset) % n)) this._pulse = this.scale;
    }
    this._pulse *= Math.exp(-dt * 1000 / Math.max(1, this.release));
    this._value = this._pulse;
    return this._value;
  }

  _updateEnv(dt, bus) {
    const target = bus.get(this.sourceId) ?? 0;
    const tau = target > this._env ? this.attack : this.envRelease;
    const coef = 1 - Math.exp(-dt * 1000 / Math.max(1, tau));
    this._env += coef * (target - this._env);
    this._value = this._env * this.scale;
    return this._value;
  }

  _updateChance(dt, bus) {
    const beat = bus.get('audio.beat') ?? 0;
    const rising = beat > BEAT_THRESHOLD && this._lastBeat <= BEAT_THRESHOLD;
    this._lastBeat = beat;
    if (rising && Math.random() < this.probability) this._pulse = this.scale;
    this._pulse *= Math.exp(-dt * 1000 / Math.max(1, this.release));
    this._value = this._pulse;
    return this._value;
  }
}

const PREFIX = { lfo: 'lfo', beatCounter: 'bc', env: 'env', chance: 'ch' };

export class ModulatorHost {
  constructor() {
    this.mods = new Map();
    this._nextId = 1;
  }
  add({ name, type = 'lfo', params = {} } = {}) {
    const id = this._nextId++;
    const prefix = PREFIX[type] ?? 'mod';
    const finalName = name || (prefix + id);
    const m = new Modulator({ id, name: finalName, type, params });
    this.mods.set(id, m);
    return m;
  }
  remove(id) { this.mods.delete(id); }
  get(id) { return this.mods.get(id); }
  list() { return Array.from(this.mods.values()); }
  rename(id, newName) {
    const m = this.mods.get(id);
    if (m) m.name = newName;
  }
  update(dt, bus) {
    for (const m of this.mods.values()) {
      const v = m.update(dt, bus);
      bus.set('mod.' + m.name, v);
    }
  }
}
