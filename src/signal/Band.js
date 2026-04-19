export class Band {
  constructor({ name, loHz, hiHz, smoothing = 0.0 }) {
    this.name = name;
    this.loHz = loHz;
    this.hiHz = hiHz;
    this.smoothing = smoothing;
    this._value = 0;
  }
  update(analyser, freq, sampleRate) {
    const n = analyser.frequencyBinCount;
    const binHz = sampleRate / 2 / n;
    const a = Math.max(1, Math.floor(this.loHz / binHz));
    const b = Math.min(n - 1, Math.ceil(this.hiHz / binHz));
    let s = 0; for (let i = a; i < b; i++) s += freq[i];
    const raw = (s / Math.max(1, b - a)) / 255;
    this._value = this._value * this.smoothing + raw * (1 - this.smoothing);
    return this._value;
  }
}

export class BandSet {
  constructor(bands = []) {
    this.bands = bands;
  }
  add(band) { this.bands.push(band); }
  remove(name) { this.bands = this.bands.filter(b => b.name !== name); }
  get(name) { return this.bands.find(b => b.name === name); }
  list() { return this.bands; }
  update(audio, bus) {
    if (!audio.analyser) {
      for (const b of this.bands) { b._value = 0; bus.set('band.' + b.name, 0); }
      return;
    }
    for (const b of this.bands) {
      const v = b.update(audio.analyser, audio.freq, audio.ctx.sampleRate);
      bus.set('band.' + b.name, v);
    }
  }
}

export function defaultBands() {
  return new BandSet([
    new Band({ name: 'bass',   loHz: 20,   hiHz: 200 }),
    new Band({ name: 'mid',    loHz: 200,  hiHz: 2000 }),
    new Band({ name: 'treble', loHz: 2000, hiHz: 8000 }),
  ]);
}
