export const FFT_BINS = 128;

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.analyser = null;
    this.source = null;
    this.stream = null;
    this.fftSize = 2048;
    this.freq = null;
    this.beat = 0;
    this._beatEnv = 0;
    this._lastBass = 0;
  }

  async startMic() {
    const s = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    });
    this._wire(s); return s;
  }
  async startTab() {
    const s = await navigator.mediaDevices.getDisplayMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: { width: 2, height: 2, frameRate: 1 }
    });
    if (!s.getAudioTracks().length) {
      s.getTracks().forEach(t => t.stop());
      throw new Error('No audio track captured. In the picker, choose a Chrome tab and tick "Share tab audio" before clicking Share.');
    }
    s.getVideoTracks().forEach(t => t.stop());
    this._wire(s);
    return s;
  }
  async startFile(file) {
    const ctx = this._ctx();
    const buf = await file.arrayBuffer();
    const audio = await ctx.decodeAudioData(buf);
    const src = ctx.createBufferSource();
    src.buffer = audio; src.loop = true;
    this._wireNode(src, true); src.start(); this.source = src;
  }
  _ctx() {
    if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    return this.ctx;
  }
  _wire(stream) {
    const src = this._ctx().createMediaStreamSource(stream);
    this.stream = stream;
    this._wireNode(src, false);
  }
  _wireNode(node, toDest) {
    const ctx = this._ctx();
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = this.fftSize;
    this.analyser.smoothingTimeConstant = 0.78;
    node.connect(this.analyser);
    if (toDest) this.analyser.connect(ctx.destination);
    this.freq = new Uint8Array(this.analyser.frequencyBinCount);
  }
  stop() {
    if (this.source)   { try { this.source.stop(); }      catch(e) {} this.source = null; }
    if (this.stream)   { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
    if (this.analyser) { try { this.analyser.disconnect(); } catch(e) {} this.analyser = null; }
  }

  update(dt, bus) {
    if (!this.analyser) {
      this.beat = 0;
      if (bus) bus.set('audio.beat', 0);
      return;
    }
    this.analyser.getByteFrequencyData(this.freq);
    // Compute bass from 20-200Hz for the internal beat detector.
    const n = this.analyser.frequencyBinCount;
    const hz = this.ctx.sampleRate / 2 / n;
    const a = Math.max(1, Math.floor(20 / hz)), b = Math.min(n - 1, Math.ceil(200 / hz));
    let s = 0; for (let i = a; i < b; i++) s += this.freq[i];
    const bass = (s / Math.max(1, b - a)) / 255;
    const delta = Math.max(0, bass - this._lastBass);
    this._beatEnv  = Math.max(this._beatEnv * Math.exp(-dt * 4), delta * 2.2);
    this._lastBass = this._lastBass * 0.92 + bass * 0.08;
    this.beat = Math.min(1, this._beatEnv);
    if (bus) bus.set('audio.beat', this.beat);
  }

  buildFFTTexture(out) {
    if (!this.analyser) { out.fill(0); return; }
    const n = this.analyser.frequencyBinCount, bins = out.length;
    for (let i = 0; i < bins; i++) {
      const lo = Math.floor(Math.pow(i / bins, 1.8) * (n - 2));
      const hi = Math.floor(Math.pow((i + 1) / bins, 1.8) * (n - 1));
      const span = Math.max(1, hi - lo);
      let s = 0; for (let j = lo; j < lo + span; j++) s += this.freq[j];
      out[i] = Math.min(255, Math.round(s / span));
    }
  }
}
