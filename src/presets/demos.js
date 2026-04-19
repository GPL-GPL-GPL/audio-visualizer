// Three ready-made patches that show off the signal graph. Each one is a full
// preset the PresetManager can load directly: bands, modulators, routes, and
// scene-params all set. No file loading required.

const DEFAULT_BANDS = [
  { name: 'bass',   loHz: 20,   hiHz: 200,  smoothing: 0.15 },
  { name: 'mid',    loHz: 200,  hiHz: 2000, smoothing: 0.12 },
  { name: 'treble', loHz: 2000, hiHz: 8000, smoothing: 0.10 },
];

// Chill Pulse — slow-swelling Galaxy patch. Lazy hue drift, bass-envelope swell,
// and every 4th kick accentuates the spin flatten for a breathing effect.
export const chillPulse = {
  version: 1,
  sceneId: 'galaxy',
  bands: [
    { name: 'sub',    loHz: 20,  hiHz: 80,   smoothing: 0.25 },
    { name: 'bass',   loHz: 80,  hiHz: 200,  smoothing: 0.18 },
    { name: 'mid',    loHz: 200, hiHz: 2000, smoothing: 0.12 },
    { name: 'treble', loHz: 2000,hiHz: 8000, smoothing: 0.10 },
    { name: 'air',    loHz: 8000,hiHz: 16000,smoothing: 0.08 },
  ],
  modulators: [
    { name: 'drift',    type: 'lfo',         shape: 'sine', rate: 0.03, phase: 0, depth: 1.0 },
    { name: 'bassSwell',type: 'env',         sourceId: 'band.bass', attack: 120, envRelease: 900, scale: 1.2 },
    { name: 'every4',   type: 'beatCounter', n: 4, nOffset: 0, release: 700, scale: 1.0 },
    { name: 'airShim',  type: 'env',         sourceId: 'band.air',  attack: 40,  envRelease: 300, scale: 0.9 },
  ],
  routes: [
    { srcId: 'mod.drift',     destId: 'scene.galaxy.hue',         amount: 0.5, offset: 0, curve: 'lin' },
    { srcId: 'mod.bassSwell', destId: 'scene.galaxy.size',        amount: 1.2, offset: 0, curve: 'smoothstep' },
    { srcId: 'mod.every4',    destId: 'scene.galaxy.spinFlatten', amount: 0.5, offset: 0, curve: 'lin' },
    { srcId: 'mod.every4',    destId: 'scene.galaxy.bloom',       amount: 0.5, offset: 0, curve: 'smoothstep' },
    { srcId: 'mod.airShim',   destId: 'scene.galaxy.exposure',    amount: 0.25, offset: 0, curve: 'lin' },
  ],
  sceneParams: {
    galaxy: { skin: 0, sensitivity: 1.0, hue: 0.58, size: 1.6, exposure: 0.7, bloom: 0.2, spinFlatten: 0.9, clickZoom: 0.5, zoomSpeed: 1.0 },
  },
};

// Rush Hour — high-energy Tunnel patch. Mid-envelope pushes speed, fast kaleido LFO,
// every 2nd kick punches exposure, 30% chance gate sends a chaotic burst on any beat.
export const rushHour = {
  version: 1,
  sceneId: 'tunnel',
  bands: [
    { name: 'bass',   loHz: 20,   hiHz: 180,  smoothing: 0.08 },
    { name: 'mid',    loHz: 180,  hiHz: 2200, smoothing: 0.06 },
    { name: 'treble', loHz: 2200, hiHz: 9000, smoothing: 0.05 },
  ],
  modulators: [
    { name: 'kalSweep',  type: 'lfo',         shape: 'triangle', rate: 0.22, phase: 0, depth: 1.0 },
    { name: 'midDrive',  type: 'env',         sourceId: 'band.mid', attack: 30, envRelease: 180, scale: 1.5 },
    { name: 'every2',    type: 'beatCounter', n: 2, nOffset: 0, release: 220, scale: 1.0 },
    { name: 'wildcard',  type: 'chance',      probability: 0.3, release: 400, scale: 1.0 },
    { name: 'sh',        type: 'lfo',         shape: 'sh',       rate: 2.5, phase: 0, depth: 1.0 },
  ],
  routes: [
    { srcId: 'mod.midDrive', destId: 'scene.tunnel.speed',       amount: 1.0, offset: 0.3, curve: 'exp' },
    { srcId: 'mod.kalSweep', destId: 'scene.tunnel.kaleido',     amount: 3.0, offset: 0,   curve: 'lin' },
    { srcId: 'mod.every2',   destId: 'scene.tunnel.exposure',    amount: 0.4, offset: 0,   curve: 'smoothstep' },
    { srcId: 'mod.wildcard', destId: 'scene.tunnel.sensitivity', amount: 1.2, offset: 0,   curve: 'lin' },
    { srcId: 'mod.sh',       destId: 'scene.tunnel.kaleido',     amount: 2.0, offset: 0,   curve: 'lin' },
  ],
  sceneParams: {
    tunnel: { skin: 1, palette: 1, speed: 1.2, kaleido: 6, sensitivity: 1.2, exposure: 0.55 },
  },
};

// Meditate — ambient Orbit patch. Glacial hue drift, long bass envelope sustains
// the core bloom, every 8th kick nudges exposure. Void skin. No fast transients.
export const meditate = {
  version: 1,
  sceneId: 'orbit',
  bands: [
    { name: 'sub',    loHz: 20,  hiHz: 80,    smoothing: 0.35 },
    { name: 'bass',   loHz: 80,  hiHz: 220,   smoothing: 0.28 },
    { name: 'mid',    loHz: 220, hiHz: 2000,  smoothing: 0.22 },
    { name: 'treble', loHz: 2000,hiHz: 8000,  smoothing: 0.18 },
  ],
  modulators: [
    { name: 'glacier', type: 'lfo',         shape: 'sine', rate: 0.015, phase: 0, depth: 1.0 },
    { name: 'subSwell',type: 'env',         sourceId: 'band.sub', attack: 400, envRelease: 2200, scale: 1.2 },
    { name: 'breath',  type: 'lfo',         shape: 'sine', rate: 0.08, phase: 0, depth: 1.0 },
    { name: 'every8',  type: 'beatCounter', n: 8, nOffset: 0, release: 1800, scale: 1.0 },
  ],
  routes: [
    { srcId: 'mod.glacier',  destId: 'scene.orbit.hue',          amount: 0.5, offset: 0, curve: 'lin' },
    { srcId: 'mod.subSwell', destId: 'scene.orbit.coreStrength', amount: 1.4, offset: 0, curve: 'smoothstep' },
    { srcId: 'mod.subSwell', destId: 'scene.orbit.bloom',        amount: 0.5, offset: 0, curve: 'lin' },
    { srcId: 'mod.breath',   destId: 'scene.orbit.particleSize', amount: 0.5, offset: 0, curve: 'lin' },
    { srcId: 'mod.every8',   destId: 'scene.orbit.exposure',     amount: 0.35, offset: 0, curve: 'smoothstep' },
    { srcId: 'mod.every8',   destId: 'scene.orbit.orbitSpeed',   amount: 0.4, offset: 0, curve: 'smoothstep' },
  ],
  sceneParams: {
    orbit: {
      skin: 2, sensitivity: 0.9, hue: 0.72, coreStrength: 0.8,
      orbitSpeed: 0.5, particleSize: 1.6, exposure: 0.5, bloom: 0.35,
      clickZoom: 0.7, zoomSpeed: 1.4,
      gridSize: 2, gridSpacing: 22, gridFade: 1.0, gridWobble: 0.35,
      waveStrength: 1.0, waveSpeed: 0.5,
      bassWaveDensity: 0.75, midWaveDensity: 0.25, trebleWaveDensity: 0.1,
    },
  },
};

export const demos = { chillPulse, rushHour, meditate };
