import * as THREE from 'three';
import { OrbitControls }   from 'three/addons/controls/OrbitControls.js';
import { EffectComposer }  from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass }      from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { makeParams, readParam, setBase } from '../Scene.js';

const SKINS = { Aurora: 0, Magma: 1, Void: 2, Monochrome: 3 };

const schema = [
  { key: 'skin',         label: 'Skin',           default: 0, options: SKINS, modulatable: false,
    description: 'Color treatment. Aurora = cool teal + magenta. Magma = warm orange/red. Void = deep purple. Monochrome = grayscale.' },
  { key: 'sensitivity',  label: 'Sensitivity',    min: 0.2, max: 3, default: 1.0, step: 0.05, modulatable: true,
    description: 'Multiplier on audio-reactive terms: orbit swell, particle size, core displacement, radial ripple amplitude.' },
  { key: 'hue',          label: 'Hue (0-1)',      min: 0, max: 1, default: 180/360, step: 0.001, modulatable: true, wrap: true,
    description: 'Base hue. Core gets this; particles get hue+0.3, fresnel uses hue+0.5 (complementary). Wraps at 1.0.' },
  { key: 'coreStrength', label: 'Core deform',    min: 0, max: 3, default: 1.0, step: 0.05, modulatable: true,
    description: 'How much the central icosahedron deforms from fractal noise + bass/beat. 0 = rigid crystal. 3 = chaotic blob.' },
  { key: 'orbitSpeed',   label: 'Orbit speed',    min: 0, max: 3, default: 1.0, step: 0.05, modulatable: true,
    description: 'Multiplier on particle angular velocities. 1 = default Keplerian-ish. Higher = faster orbits.' },
  { key: 'particleSize', label: 'Particle size',  min: 0.5, max: 4, default: 1.4, step: 0.1, modulatable: true,
    description: 'Base pixel size of orbiting particles; scaled further by distance, band energy, beat.' },
  { key: 'exposure',     label: 'Exposure',       min: 0, max: 0.9, default: 0.5, step: 0.01, modulatable: true,
    description: 'Final brightness multiplier after skin tone. Capped at 0.9 — never blows past neutral brightness.' },
  { key: 'bloom',        label: 'Bloom',          min: 0, max: 0.7, default: 0.22, step: 0.01, modulatable: true,
    description: 'UnrealBloomPass strength. Capped at 0.7 to prevent eye-searing halos.' },
  { key: 'clickZoom',    label: 'Click zoom',     min: 0.1, max: 0.95, default: 0.55, step: 0.05, modulatable: false,
    description: 'How much each click zooms in. 0.55 = default. Lower = aggressive plunge.' },
  { key: 'zoomSpeed',    label: 'Zoom time (s)',  min: 0.1, max: 3, default: 0.85, step: 0.05, modulatable: false,
    description: 'Camera fly-to duration in seconds.' },

  // Deep-galaxy grid: copies of the core on a 3D XYZ lattice extending outward.
  { key: 'gridSize',      label: 'Grid size',      min: 1, max: 5, default: 2, step: 1, modulatable: false,
    description: 'Number of replicas per axis direction. 2 = 5x5x5-1 = 124 replicas. 3 = 7x7x7-1 = 342. 4 = 729. Raise carefully — every step cubes the count.' },
  { key: 'gridSpacing',   label: 'Grid spacing',   min: 6, max: 60, default: 18, step: 0.5, modulatable: true,
    description: 'Distance between lattice cells in world units. Small = tight cluster of nearby copies. Large = copies stretch off into the distance.' },
  { key: 'gridFade',      label: 'Grid fade',      min: 0.2, max: 2, default: 1, step: 0.05, modulatable: true,
    description: 'How quickly far replicas fade out. 0.2 = keep distant copies bright. 2 = near copies only, distant ones fully gone.' },
  { key: 'gridWobble',    label: 'Grid wobble',    min: 0, max: 1, default: 0.4, step: 0.05, modulatable: true,
    description: 'How much each replica bobs/deforms from noise + audio. 0 = rigid lattice. 1 = heaving cluster.' },

  // Wave shells emitted on rising edges of each band — density tunes how readily each emits.
  { key: 'waveStrength',  label: 'Wave strength',  min: 0, max: 2, default: 0.9, step: 0.05, modulatable: true,
    description: 'Master amplitude multiplier on every wave shell, regardless of band.' },
  { key: 'waveSpeed',     label: 'Wave speed',     min: 0.2, max: 3, default: 1.0, step: 0.05, modulatable: true,
    description: 'How fast each wave shell expands outward and fades.' },
  { key: 'bassWaveDensity',   label: 'Bass waves',    min: 0, max: 1, default: 0.75, step: 0.01, modulatable: true,
    description: 'How aggressively the bass band emits waves. 0 = never. 1 = nearly every bass rise fires one. Each wave is tinted with the base hue.' },
  { key: 'midWaveDensity',    label: 'Mid waves',     min: 0, max: 1, default: 0.3, step: 0.01, modulatable: true,
    description: 'Wave density for the mid band. Mid waves are tinted with hue + 0.33 (triadic).' },
  { key: 'trebleWaveDensity', label: 'Treble waves',  min: 0, max: 1, default: 0.15, step: 0.01, modulatable: true,
    description: 'Wave density for the treble band. Treble waves are tinted with hue + 0.66 (complementary-ish).' },
];

export function createOrbit(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.setClearColor(0x02030a, 1);

  const scene  = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 200);
  camera.position.set(0, 5, 22);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.06;
  controls.minDistance = 3; controls.maxDistance = 80;

  // --- Central core: icosahedron with fractal vertex displacement ---
  const coreUniforms = {
    uTime:{value:0}, uBass:{value:0}, uMid:{value:0}, uTreble:{value:0}, uBeat:{value:0},
    uHue:{value:180/360}, uStrength:{value:1.0}, uSensitivity:{value:1.0},
    uExposure:{value:0.8}, uSkin:{value:0},
    uClickPos:{value:new THREE.Vector3()}, uClickPulse:{value:0},
  };
  const coreMat = new THREE.ShaderMaterial({
    uniforms: coreUniforms,
    vertexShader: `
      uniform float uTime, uBass, uMid, uTreble, uBeat, uStrength, uSensitivity, uClickPulse;
      uniform vec3  uClickPos;
      varying vec3 vNorm; varying vec3 vPos; varying float vDisp; varying float vClick;

      float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      float noise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f*f*(3.0-2.0*f);
        float n = mix(mix(mix(hash(i+vec3(0,0,0)), hash(i+vec3(1,0,0)), f.x),
                          mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
                      mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x),
                          mix(hash(i+vec3(0,1,1)), hash(i+vec3(1,1,1)), f.x), f.y), f.z);
        return n * 2.0 - 1.0;
      }
      float fbm(vec3 p) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.0; a *= 0.5; }
        return s;
      }

      void main() {
        vec3 n = normal;
        float f = fbm(position * 0.9 + vec3(uTime * 0.3));
        float audio = uBass * 0.4 + uBeat * 0.45 + uMid * 0.12;
        float disp = (f * 0.35 + audio * 0.3) * uStrength * uSensitivity;
        float cd = distance(position, uClickPos);
        float click = sin(cd * 4.0 - uTime * 12.0) * exp(-cd * 1.2) * uClickPulse;
        disp += click * 0.35;
        vec3 pos = position + n * disp;
        vDisp = disp; vClick = exp(-cd * 1.2) * uClickPulse;
        vNorm = normalMatrix * n;
        vPos = (modelViewMatrix * vec4(pos, 1.0)).xyz;
        gl_Position = projectionMatrix * vec4(vPos, 1.0);
      }`,
    fragmentShader: `
      precision highp float;
      uniform float uHue, uBeat, uExposure;
      uniform int uSkin;
      varying vec3 vNorm; varying vec3 vPos; varying float vDisp; varying float vClick;
      vec3 hsv(vec3 c){
        vec4 K = vec4(1.0, 2.0/3.0, 1.0/3.0, 3.0);
        vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
        return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
      }
      vec3 applySkin(vec3 col, int skin) {
        if (skin == 1) {
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          return mix(vec3(lum * 1.2, lum * 0.5, lum * 0.2), col * vec3(1.1, 0.7, 0.5), 0.4) * 0.8;
        } else if (skin == 2) {
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          return mix(vec3(lum * 0.4, lum * 0.3, lum * 0.7), col * vec3(0.6, 0.5, 1.0), 0.4) * 0.55;
        } else if (skin == 3) {
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          return vec3(lum) * 0.8;
        }
        return col * vec3(0.7, 1.1, 1.0) * 0.85;
      }
      void main() {
        vec3 N = normalize(vNorm); vec3 V = normalize(-vPos);
        float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.0);
        float hue = fract(uHue + vDisp * 1.5 + 0.1);
        vec3 L = normalize(vec3(0.4, 0.7, 0.6));
        float diff = max(0.1, dot(N, L));
        vec3 col = hsv(vec3(hue, 0.75 - vDisp * 0.1, 0.55 + vDisp * 0.5)) * diff;
        col += hsv(vec3(fract(uHue + 0.5),  0.8,  0.75)) * fresnel * (0.4 + 0.6 * uBeat);
        col += hsv(vec3(fract(uHue + 0.25), 0.8,  0.9))  * vClick * 0.6;
        col = applySkin(col, uSkin) * uExposure;
        col = min(col, vec3(0.85));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(2.8, 4), coreMat);
  scene.add(core);

  // --- Wireframe cage around the core ---
  const cage = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(3.6, 1), 1),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending }),
  );
  scene.add(cage);

  // --- Orbital particles ---
  const P = 22000;
  const pGeom = new THREE.BufferGeometry();
  const pPos    = new Float32Array(P * 3);
  const pTheta  = new Float32Array(P);
  const pRadius = new Float32Array(P);
  const pInc    = new Float32Array(P);
  const pSpeed  = new Float32Array(P);
  const pBand   = new Float32Array(P);
  const pSeed   = new Float32Array(P);
  for (let i = 0; i < P; i++) {
    const r     = 4 + Math.pow(Math.random(), 0.6) * 10;
    const theta = Math.random() * Math.PI * 2;
    const inc   = (Math.random() - 0.5) * Math.PI * 0.7;
    const speed = 0.15 + 0.7 / Math.pow(r, 0.5);
    const band  = Math.floor(Math.random() * 3);
    pPos[i*3+0] = Math.cos(theta) * r * Math.cos(inc);
    pPos[i*3+1] = Math.sin(inc) * r;
    pPos[i*3+2] = Math.sin(theta) * r * Math.cos(inc);
    pTheta[i]  = theta; pRadius[i] = r; pInc[i]   = inc;
    pSpeed[i]  = speed; pBand[i]   = band; pSeed[i] = Math.random();
  }
  pGeom.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeom.setAttribute('aTheta',   new THREE.BufferAttribute(pTheta, 1));
  pGeom.setAttribute('aRadius',  new THREE.BufferAttribute(pRadius, 1));
  pGeom.setAttribute('aInc',     new THREE.BufferAttribute(pInc, 1));
  pGeom.setAttribute('aSpeed',   new THREE.BufferAttribute(pSpeed, 1));
  pGeom.setAttribute('aBand',    new THREE.BufferAttribute(pBand, 1));
  pGeom.setAttribute('aSeed',    new THREE.BufferAttribute(pSeed, 1));

  const pUniforms = {
    uTime:{value:0}, uBass:{value:0}, uMid:{value:0}, uTreble:{value:0}, uBeat:{value:0},
    uHue:{value:180/360}, uSensitivity:{value:1.0}, uSize:{value:1.4},
    uPixelRatio:{value:renderer.getPixelRatio()}, uOrbit:{value:1.0},
    uExposure:{value:0.8}, uSkin:{value:0},
    uClickPos:{value:new THREE.Vector3()}, uClickPulse:{value:0},
  };
  const pMat = new THREE.ShaderMaterial({
    uniforms: pUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aTheta; attribute float aRadius; attribute float aInc;
      attribute float aSpeed; attribute float aBand; attribute float aSeed;
      uniform float uTime, uBass, uMid, uTreble, uBeat, uSize, uSensitivity, uOrbit, uPixelRatio, uClickPulse;
      uniform vec3 uClickPos;
      varying float vIntensity; varying float vBand; varying float vClick;
      void main() {
        float band = (aBand < 0.5) ? uBass : (aBand < 1.5) ? uMid : uTreble;
        float energy = band * uSensitivity;
        float th = aTheta + uTime * aSpeed * uOrbit;
        float r = aRadius * (1.0 + 0.18 * energy + 0.25 * uBeat);
        float ci = cos(aInc), si = sin(aInc);
        vec3 pos = vec3(cos(th) * ci * r, si * r, sin(th) * ci * r);
        float d = length(pos);
        float ripple = sin(d * 1.4 - uTime * 5.0) * 0.25 * uBass * uSensitivity;
        pos += normalize(pos) * ripple;
        float cd = distance(pos, uClickPos);
        float cgain = exp(-cd * 0.15) * uClickPulse;
        pos += normalize(pos) * cgain * 1.5;
        vec4 mv = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mv;
        float pointSize = uSize * (80.0 / -mv.z) * uPixelRatio * (0.6 + 0.9 * energy + 0.7 * uBeat + 1.5 * cgain);
        gl_PointSize = clamp(pointSize, 1.0, 22.0);
        vIntensity = energy; vBand = aBand; vClick = cgain;
      }`,
    fragmentShader: `
      precision highp float;
      uniform float uHue, uBeat, uExposure;
      uniform int uSkin;
      varying float vIntensity; varying float vBand; varying float vClick;
      vec3 hsv(vec3 c){
        vec4 K = vec4(1.0, 2.0/3.0, 1.0/3.0, 3.0);
        vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
        return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
      }
      vec3 applySkin(vec3 col, int skin) {
        if (skin == 1) return col * vec3(1.2, 0.7, 0.4) * 0.85;
        if (skin == 2) return col * vec3(0.55, 0.45, 1.1) * 0.75;
        if (skin == 3) { float lum = dot(col, vec3(0.299, 0.587, 0.114)); return vec3(lum) * 0.85; }
        return col * vec3(0.7, 1.1, 1.05) * 0.9;
      }
      void main() {
        vec2 c = gl_PointCoord - 0.5; float d = length(c);
        if (d > 0.5) discard;
        float alpha = smoothstep(0.5, 0.0, d);
        alpha *= 0.3 + 0.3 * vIntensity + 0.35 * vClick;
        float hueOff = (vBand < 0.5) ? 0.3 : (vBand < 1.5) ? 0.45 : 0.6;
        float hue = fract(uHue + hueOff + vIntensity * 0.1 + vClick * 0.3);
        vec3 col = hsv(vec3(hue, 0.8 - 0.2 * vIntensity, 0.55 + 0.15 * uBeat + 0.25 * vClick));
        col = applySkin(col, uSkin) * uExposure;
        col = min(col, vec3(0.85));
        gl_FragColor = vec4(col, alpha);
      }`,
  });
  const points = new THREE.Points(pGeom, pMat);
  scene.add(points);

  // --- Deep-galaxy grid: copies of the core on a 3D XYZ lattice ---
  // Pre-allocate for the max user-selectable size (N=5 → 11^3 - 1 = 1330).
  // We only write matrices for the active cells per frame and cap the instance
  // count so the rest aren't drawn.
  const GRID_MAX_N   = 5;
  const GRID_CAP     = Math.pow(GRID_MAX_N * 2 + 1, 3) - 1; // 1330 replicas
  const CLUSTER_CAP  = GRID_CAP + 1;                         // +1 for the origin core
  // Cluster-center DataTexture: slot 0 = origin, slots 1..GRID_CAP = replicas.
  // Each texel is (x, y, z, fade). Replica particles + wave shells read this
  // texture to find their "home" cluster each frame without needing instanced
  // attributes on the Points cloud.
  const CLUSTER_TEX_SIZE = 64; // 64*64 = 4096 texels >= CLUSTER_CAP
  const clusterData = new Float32Array(CLUSTER_TEX_SIZE * CLUSTER_TEX_SIZE * 4);
  // Origin slot — static, never moves.
  clusterData[0] = 0; clusterData[1] = 0; clusterData[2] = 0; clusterData[3] = 1;
  const clusterTex = new THREE.DataTexture(
    clusterData, CLUSTER_TEX_SIZE, CLUSTER_TEX_SIZE,
    THREE.RGBAFormat, THREE.FloatType,
  );
  clusterTex.magFilter = THREE.NearestFilter;
  clusterTex.minFilter = THREE.NearestFilter;
  clusterTex.needsUpdate = true;
  const gridCells  = [];
  for (let x = -GRID_MAX_N; x <= GRID_MAX_N; x++) {
    for (let y = -GRID_MAX_N; y <= GRID_MAX_N; y++) {
      for (let z = -GRID_MAX_N; z <= GRID_MAX_N; z++) {
        if (x === 0 && y === 0 && z === 0) continue;
        const chebyshev = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
        gridCells.push({ x, y, z, ring: chebyshev, seed: Math.random() });
      }
    }
  }
  // Sort so small Chebyshev-rings come first — that way when we cap the instance
  // count for a given gridSize=N, the first (2N+1)^3 - 1 entries are exactly the
  // inner N-cube and nothing outside.
  gridCells.sort((a, b) => a.ring - b.ring);

  const replicaGeom = new THREE.IcosahedronGeometry(2.8, 1);
  const replicaMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime:{value:0}, uBass:{value:0}, uBeat:{value:0},
      uHue:{value:180/360}, uExposure:{value:0.5},
      uFadeDist:{value:80}, uWobble:{value:0.4},
    },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      uniform float uTime, uBass, uBeat, uFadeDist, uWobble;
      varying float vFade; varying vec3 vNorm; varying vec3 vLocal;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      void main() {
        vec4 wp = instanceMatrix * vec4(position, 1.0);
        float seed = hash(floor(wp.xyz * 0.1));
        float disp = (sin(uTime * 0.5 + seed * 6.283) * 0.25 + uBass * 0.25 + uBeat * 0.2) * uWobble;
        wp.xyz += normal * disp;
        vec4 mv = viewMatrix * wp;
        float dist = length(wp.xyz);
        vFade = smoothstep(uFadeDist, 8.0, dist);
        vNorm = normalize(mat3(instanceMatrix) * normal);
        vLocal = position;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      precision highp float;
      uniform float uHue, uExposure;
      varying float vFade; varying vec3 vNorm; varying vec3 vLocal;
      vec3 hsv(vec3 c){
        vec4 K = vec4(1.0, 2.0/3.0, 1.0/3.0, 3.0);
        vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
        return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
      }
      void main() {
        vec3 L = normalize(vec3(0.5, 0.7, 0.4));
        vec3 N = normalize(vNorm);
        float diff = max(0.18, dot(N, L));
        float fres = pow(1.0 - abs(dot(N, normalize(-vLocal))), 2.5);
        vec3 col = hsv(vec3(uHue, 0.7, 0.45)) * diff * vFade * uExposure;
        col += hsv(vec3(fract(uHue + 0.5), 0.7, 0.55)) * fres * vFade * 0.35 * uExposure;
        col = min(col, vec3(0.8));
        gl_FragColor = vec4(col, vFade * 0.5);
      }`,
  });
  const replicas = new THREE.InstancedMesh(replicaGeom, replicaMat, GRID_CAP);
  replicas.count = 0; // start hidden; update() sets the count each frame.
  scene.add(replicas);

  // Scratch objects reused every frame when rebuilding the grid transforms.
  const _m4 = new THREE.Matrix4();
  const _q  = new THREE.Quaternion();
  const _v  = new THREE.Vector3();
  const _s  = new THREE.Vector3();
  const _axis = new THREE.Vector3(0, 1, 0);
  let gridLastKey = '';
  function rebuildGrid(n, spacing, time) {
    const count = Math.pow(n * 2 + 1, 3) - 1;
    const key = n + '|' + spacing.toFixed(2);
    if (key === gridLastKey) return count; // static placement — skip work
    gridLastKey = key;
    // Zero out stale replica slots in the cluster texture so orphaned particles
    // + wave instances can't flash at a now-inactive ring when gridSize shrinks.
    for (let i = count; i < GRID_CAP; i++) {
      const slot = (i + 1) * 4; // slot 0 is origin
      clusterData[slot + 0] = 0;
      clusterData[slot + 1] = 0;
      clusterData[slot + 2] = 0;
      clusterData[slot + 3] = 0; // fade = 0 → particles collapse to origin, waves hidden
    }
    for (let i = 0; i < count; i++) {
      const c = gridCells[i];
      _v.set(c.x * spacing, c.y * spacing, c.z * spacing);
      // Scale inner shell fully, outer shells shrink slightly for a vanishing-point feel.
      const s = 1.0 - Math.min(0.45, (c.ring - 1) * 0.08);
      _s.setScalar(s);
      _q.setFromAxisAngle(_axis, c.seed * Math.PI * 2);
      _m4.compose(_v, _q, _s);
      replicas.setMatrixAt(i, _m4);
      // Mirror into the cluster texture (slot 0 is the origin core, slot 1+ are replicas).
      const slot = (i + 1) * 4;
      clusterData[slot + 0] = _v.x;
      clusterData[slot + 1] = _v.y;
      clusterData[slot + 2] = _v.z;
      clusterData[slot + 3] = s; // reuse scale as fade factor
    }
    replicas.instanceMatrix.needsUpdate = true;
    clusterTex.needsUpdate = true;
    return count;
  }

  // --- Replica particle clouds ---
  // Each replica gets its own orbiting particles, drawn in a single Points call.
  // Particles are pre-allocated per slot (REP_PARTICLES × GRID_CAP) and indexed
  // by aReplicaIdx; the vertex shader samples the cluster texture to find the
  // orbit center each frame. setDrawRange caps rendering to the active cube.
  const REP_PARTICLES = 30;
  const REP_TOTAL     = GRID_CAP * REP_PARTICLES;
  const repGeom   = new THREE.BufferGeometry();
  const repPos    = new Float32Array(REP_TOTAL * 3); // unused but required by three.js
  const repIdx    = new Float32Array(REP_TOTAL);
  const repTheta  = new Float32Array(REP_TOTAL);
  const repRadius = new Float32Array(REP_TOTAL);
  const repInc    = new Float32Array(REP_TOTAL);
  const repSpeed  = new Float32Array(REP_TOTAL);
  const repBand   = new Float32Array(REP_TOTAL);
  const repSeed   = new Float32Array(REP_TOTAL);
  for (let i = 0; i < REP_TOTAL; i++) {
    const cluster = Math.floor(i / REP_PARTICLES); // 0..GRID_CAP-1 (Chebyshev-sorted)
    repIdx[i]    = cluster + 1;                    // slot 0 reserved for origin
    const r      = 3.5 + Math.pow(Math.random(), 0.6) * 3;
    repTheta[i]  = Math.random() * Math.PI * 2;
    repRadius[i] = r;
    repInc[i]    = (Math.random() - 0.5) * Math.PI * 0.6;
    repSpeed[i]  = 0.2 + 0.5 / Math.pow(r, 0.5);
    repBand[i]   = Math.floor(Math.random() * 3);
    repSeed[i]   = Math.random();
  }
  repGeom.setAttribute('position',    new THREE.BufferAttribute(repPos, 3));
  repGeom.setAttribute('aReplicaIdx', new THREE.BufferAttribute(repIdx, 1));
  repGeom.setAttribute('aTheta',      new THREE.BufferAttribute(repTheta, 1));
  repGeom.setAttribute('aRadius',     new THREE.BufferAttribute(repRadius, 1));
  repGeom.setAttribute('aInc',        new THREE.BufferAttribute(repInc, 1));
  repGeom.setAttribute('aSpeed',      new THREE.BufferAttribute(repSpeed, 1));
  repGeom.setAttribute('aBand',       new THREE.BufferAttribute(repBand, 1));
  repGeom.setAttribute('aSeed',       new THREE.BufferAttribute(repSeed, 1));
  repGeom.setDrawRange(0, 0); // update() sets the active slice per frame

  const repUniforms = {
    uTime:{value:0}, uBass:{value:0}, uMid:{value:0}, uTreble:{value:0}, uBeat:{value:0},
    uHue:{value:180/360}, uSensitivity:{value:1.0}, uSize:{value:1.0},
    uPixelRatio:{value:renderer.getPixelRatio()}, uOrbit:{value:1.0},
    uExposure:{value:0.5}, uSkin:{value:0},
    uClusterTex:{value:clusterTex},
    uTexSize:{value:new THREE.Vector2(CLUSTER_TEX_SIZE, CLUSTER_TEX_SIZE)},
  };
  const repParticleMat = new THREE.ShaderMaterial({
    uniforms: repUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aReplicaIdx; attribute float aTheta; attribute float aRadius;
      attribute float aInc; attribute float aSpeed; attribute float aBand; attribute float aSeed;
      uniform sampler2D uClusterTex; uniform vec2 uTexSize;
      uniform float uTime, uBass, uMid, uTreble, uBeat, uSize, uSensitivity, uOrbit, uPixelRatio;
      varying float vIntensity; varying float vBand; varying float vFade;
      void main() {
        vec2 uv = (vec2(mod(aReplicaIdx, uTexSize.x), floor(aReplicaIdx / uTexSize.x)) + 0.5) / uTexSize;
        vec4 info = texture2D(uClusterTex, uv);
        vec3 center = info.xyz;
        float fade = info.w;
        if (fade < 0.01) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // outside clip space — culled
          gl_PointSize = 0.0;
          vFade = 0.0; vIntensity = 0.0; vBand = 0.0;
          return;
        }
        float band = (aBand < 0.5) ? uBass : (aBand < 1.5) ? uMid : uTreble;
        float energy = band * uSensitivity;
        float th = aTheta + uTime * aSpeed * uOrbit + aSeed * 0.4;
        float r = aRadius * fade * (1.0 + 0.18 * energy + 0.25 * uBeat);
        float ci = cos(aInc), si = sin(aInc);
        vec3 local = vec3(cos(th) * ci * r, si * r, sin(th) * ci * r);
        vec3 world = center + local;
        vec4 mv = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mv;
        float pointSize = uSize * (60.0 / -mv.z) * uPixelRatio
                        * (0.5 + 0.8 * energy + 0.6 * uBeat) * fade;
        gl_PointSize = clamp(pointSize, 1.0, 10.0);
        vIntensity = energy; vBand = aBand; vFade = fade;
      }`,
    fragmentShader: `
      precision highp float;
      uniform float uHue, uBeat, uExposure;
      uniform int uSkin;
      varying float vIntensity; varying float vBand; varying float vFade;
      vec3 hsv(vec3 c){
        vec4 K = vec4(1.0, 2.0/3.0, 1.0/3.0, 3.0);
        vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
        return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
      }
      vec3 applySkin(vec3 col, int skin) {
        if (skin == 1) return col * vec3(1.2, 0.7, 0.4) * 0.85;
        if (skin == 2) return col * vec3(0.55, 0.45, 1.1) * 0.75;
        if (skin == 3) { float lum = dot(col, vec3(0.299, 0.587, 0.114)); return vec3(lum) * 0.85; }
        return col * vec3(0.7, 1.1, 1.05) * 0.9;
      }
      void main() {
        if (vFade < 0.01) discard;
        vec2 c = gl_PointCoord - 0.5; float d = length(c);
        if (d > 0.5) discard;
        float alpha = smoothstep(0.5, 0.0, d);
        alpha *= (0.35 + 0.35 * vIntensity) * vFade;
        float hueOff = (vBand < 0.5) ? 0.3 : (vBand < 1.5) ? 0.45 : 0.6;
        float hue = fract(uHue + hueOff + vIntensity * 0.1);
        vec3 col = hsv(vec3(hue, 0.8 - 0.2 * vIntensity, 0.55 + 0.15 * uBeat));
        col = applySkin(col, uSkin) * uExposure;
        col = min(col, vec3(0.8));
        gl_FragColor = vec4(col, alpha);
      }`,
  });
  const replicaPoints = new THREE.Points(repGeom, repParticleMat);
  replicaPoints.frustumCulled = false; // bounding box is (0,0,0) for dummy positions
  scene.add(replicaPoints);

  // --- Wave shells: expanding spheres emitted on rising beat edges ---
  // Each wave is an InstancedMesh with CLUSTER_CAP slots. When a band triggers
  // a wave, we sync the active instance count + matrices to the current grid
  // (origin + every active replica) so every sphere in the view emits at once.
  // Per-frame the radius grows; we rewrite the instance matrices to scale them.
  const WAVE_POOL = 8;
  const waveGeom  = new THREE.SphereGeometry(1, 24, 12);
  const waveMeshes = [];
  const _qIdentity = new THREE.Quaternion();
  const waveMat = () => new THREE.ShaderMaterial({
    uniforms: {
      uAge:{value:1}, uHue:{value:180/360}, uHueOffset:{value:0},
      uStrength:{value:1}, uExposure:{value:0.5},
    },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `
      varying vec3 vNorm; varying vec3 vView;
      void main() {
        // instanceMatrix is auto-injected by three.js for InstancedMesh +
        // ShaderMaterial when USE_INSTANCING is defined. It carries the
        // cluster center + current wave radius (composed each frame).
        vec4 mv = viewMatrix * instanceMatrix * vec4(position, 1.0);
        vView = -mv.xyz;
        vNorm = mat3(viewMatrix) * mat3(instanceMatrix) * normal;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      precision highp float;
      uniform float uAge, uHue, uHueOffset, uStrength, uExposure;
      varying vec3 vNorm; varying vec3 vView;
      vec3 hsv(vec3 c){
        vec4 K = vec4(1.0, 2.0/3.0, 1.0/3.0, 3.0);
        vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
        return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
      }
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vNorm), normalize(vView))), 3.2);
        float life = (1.0 - uAge);
        float alpha = fres * life * uStrength * 0.45;
        vec3 col = hsv(vec3(fract(uHue + uHueOffset + 0.08), 0.7, 0.6)) * uExposure;
        col = min(col, vec3(0.8));
        gl_FragColor = vec4(col, alpha);
      }`,
  });
  for (let i = 0; i < WAVE_POOL; i++) {
    const m = new THREE.InstancedMesh(waveGeom, waveMat(), CLUSTER_CAP);
    m.visible = false;
    m.count = 0;
    m.frustumCulled = false;
    m.userData = { age: 1, strength: 0 };
    waveMeshes.push(m);
    scene.add(m);
  }
  // syncWaveInstances writes one instance matrix per (origin + active replica)
  // sized to `radius`. Called on spawn and every frame while the wave is alive.
  function syncWaveInstances(w, radius, activeCount) {
    const count = 1 + activeCount; // +1 for origin slot
    w.count = count;
    _s.setScalar(radius);
    for (let i = 0; i < count; i++) {
      const slot = i * 4;
      _v.set(clusterData[slot], clusterData[slot + 1], clusterData[slot + 2]);
      _m4.compose(_v, _qIdentity, _s);
      w.setMatrixAt(i, _m4);
    }
    w.instanceMatrix.needsUpdate = true;
  }
  let lastActiveCount = 0; // updated in update() — waves read it for instancing
  function spawnWave(hueOffset, strength) {
    const w = waveMeshes.find(w => w.userData.age >= 1) || waveMeshes[0];
    w.userData.age = 0;
    w.userData.strength = strength;
    w.visible = true;
    w.material.uniforms.uStrength.value  = strength;
    w.material.uniforms.uHueOffset.value = hueOffset;
    syncWaveInstances(w, 2.5, lastActiveCount);
  }

  // Each band tracks its own rising-edge detector so they can fire independently.
  // densityKey = scene param that controls emission probability per rising edge.
  // hueOffset shifts the wave color so bass/mid/treble shells are visually distinct.
  const WAVE_CFG = [
    { key: 'band.bass',   densityKey: 'bassWaveDensity',   hueOffset: 0.0,  prev: 0 },
    { key: 'band.mid',    densityKey: 'midWaveDensity',    hueOffset: 0.33, prev: 0 },
    { key: 'band.treble', densityKey: 'trebleWaveDensity', hueOffset: 0.66, prev: 0 },
  ];
  const WAVE_TRIG = 0.35;

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.22, 0.55, 0.4);
  composer.addPass(bloomPass);

  const params = makeParams(schema);

  // --- Click-to-zoom + ripple ---
  const raycaster = new THREE.Raycaster();
  const mouseNDC  = new THREE.Vector2();
  const sphere    = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 12);
  const hit       = new THREE.Vector3();
  let tween = null;

  function flyTo(worldHit, localCoreHit) {
    const dist    = camera.position.distanceTo(controls.target);
    const zoomAmt = readParam(params, 'clickZoom');
    const dur     = Math.max(0.05, readParam(params, 'zoomSpeed'));
    const newDist = Math.max(controls.minDistance, dist * zoomAmt);
    const offset  = camera.position.clone().sub(controls.target).normalize().multiplyScalar(newDist);
    tween = {
      t: 0, dur,
      fromTarget: controls.target.clone(),
      toTarget:   worldHit.clone(),
      fromPos:    camera.position.clone(),
      toPos:      worldHit.clone().add(offset),
    };
    coreUniforms.uClickPos.value.copy(localCoreHit ?? worldHit);
    coreUniforms.uClickPulse.value = 1.0;
    pUniforms.uClickPos.value.copy(worldHit);
    pUniforms.uClickPulse.value    = 1.0;
  }

  let pdX = 0, pdY = 0, pdT = 0;
  canvas.addEventListener('pointerdown', e => { pdX = e.clientX; pdY = e.clientY; pdT = performance.now(); });
  canvas.addEventListener('pointerup', e => {
    const dx = e.clientX - pdX, dy = e.clientY - pdY;
    if (dx*dx + dy*dy > 25 || performance.now() - pdT > 300) return;
    const rect = canvas.getBoundingClientRect();
    mouseNDC.x =  ((e.clientX - rect.left) / rect.width)  * 2 - 1;
    mouseNDC.y = -((e.clientY - rect.top)  / rect.height) * 2 + 1;
    raycaster.setFromCamera(mouseNDC, camera);
    const hits = raycaster.intersectObject(core, false);
    if (hits.length) {
      const localHit = core.worldToLocal(hits[0].point.clone());
      flyTo(hits[0].point, localHit);
      return;
    }
    if (raycaster.ray.intersectSphere(sphere, hit)) flyTo(hit, hit);
  });
  const easeInOut = t => t < 0.5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3) / 2;

  const INIT_CAM = camera.position.clone();
  const INIT_TGT = controls.target.clone();
  function resetView() {
    tween = {
      t: 0, dur: 0.6,
      fromTarget: controls.target.clone(),
      toTarget:   INIT_TGT.clone(),
      fromPos:    camera.position.clone(),
      toPos:      INIT_CAM.clone(),
    };
    coreUniforms.uClickPulse.value = 0;
    pUniforms.uClickPulse.value    = 0;
  }

  return {
    id: 'orbit',
    schema,
    params,
    camera, controls, flyTo, resetView,
    update(dt, bus) {
      const t = (coreUniforms.uTime.value += dt);
      pUniforms.uTime.value = t;
      const bass = bus.get('band.bass')   ?? 0,
            mid  = bus.get('band.mid')    ?? 0,
            tre  = bus.get('band.treble') ?? 0,
            beat = bus.get('audio.beat')  ?? 0;
      coreUniforms.uBass.value   = pUniforms.uBass.value   = bass;
      coreUniforms.uMid.value    = pUniforms.uMid.value    = mid;
      coreUniforms.uTreble.value = pUniforms.uTreble.value = tre;
      coreUniforms.uBeat.value   = pUniforms.uBeat.value   = beat;
      coreUniforms.uSensitivity.value = pUniforms.uSensitivity.value = readParam(params, 'sensitivity');
      coreUniforms.uHue.value         = pUniforms.uHue.value         = readParam(params, 'hue');
      coreUniforms.uExposure.value    = pUniforms.uExposure.value    = readParam(params, 'exposure');
      const skin = Math.round(readParam(params, 'skin'));
      coreUniforms.uSkin.value = pUniforms.uSkin.value = skin;
      coreUniforms.uStrength.value = readParam(params, 'coreStrength');
      pUniforms.uOrbit.value       = readParam(params, 'orbitSpeed');
      pUniforms.uSize.value        = readParam(params, 'particleSize');
      bloomPass.strength           = readParam(params, 'bloom');

      // Deep-galaxy grid: place replicas on a 3D lattice, cap instance count to
      // the active cube. Fade distance derived from spacing * extent / gridFade
      // so the outer shells naturally vanish before the GPU hates us.
      const gridSize    = Math.round(readParam(params, 'gridSize'));
      const gridSpacing = readParam(params, 'gridSpacing');
      const gridFade    = readParam(params, 'gridFade');
      const gridWobble  = readParam(params, 'gridWobble');
      const activeCount = rebuildGrid(gridSize, gridSpacing, t);
      replicas.count   = activeCount;
      replicas.visible = activeCount > 0;
      replicaMat.uniforms.uTime.value     = t;
      replicaMat.uniforms.uBass.value     = bass;
      replicaMat.uniforms.uBeat.value     = beat;
      replicaMat.uniforms.uHue.value      = coreUniforms.uHue.value;
      replicaMat.uniforms.uExposure.value = coreUniforms.uExposure.value;
      replicaMat.uniforms.uFadeDist.value = gridSpacing * (gridSize + 1) * 2 / Math.max(0.2, gridFade);
      replicaMat.uniforms.uWobble.value   = gridWobble;
      lastActiveCount = activeCount;

      // Replica particle cloud — mirrors the main orbit cloud but every particle
      // looks up its cluster center from the DataTexture. Draw range caps the
      // cloud to the active cube so shrinking gridSize culls extras instantly.
      repUniforms.uTime.value   = t;
      repUniforms.uBass.value   = bass;
      repUniforms.uMid.value    = mid;
      repUniforms.uTreble.value = tre;
      repUniforms.uBeat.value   = beat;
      repUniforms.uSensitivity.value = readParam(params, 'sensitivity');
      repUniforms.uHue.value         = coreUniforms.uHue.value;
      repUniforms.uExposure.value    = coreUniforms.uExposure.value;
      repUniforms.uSkin.value        = skin;
      repUniforms.uOrbit.value       = readParam(params, 'orbitSpeed');
      repUniforms.uSize.value        = readParam(params, 'particleSize') * 0.7; // slightly smaller than core cloud
      repGeom.setDrawRange(0, activeCount * REP_PARTICLES);
      replicaPoints.visible = activeCount > 0;

      // Waves: each band has its own density + rising-edge detector. Density 0
      // never fires, 1 fires on nearly every rising edge. Wave hue is shifted
      // per band so bass/mid/treble shells are visually distinguishable.
      // Every wave fires simultaneously from the origin + all active replicas
      // via an InstancedMesh — one trigger lights up the whole cluster.
      const waveStrength = readParam(params, 'waveStrength');
      const waveSpeed    = readParam(params, 'waveSpeed');
      for (const cfg of WAVE_CFG) {
        const v = bus.get(cfg.key) ?? 0;
        const density = readParam(params, cfg.densityKey);
        const rising = v > WAVE_TRIG && cfg.prev <= WAVE_TRIG;
        cfg.prev = v;
        if (rising && waveStrength > 0.01 && density > 0.01 && Math.random() < density) {
          spawnWave(cfg.hueOffset, waveStrength * (0.5 + v * 0.8));
        }
      }
      for (const w of waveMeshes) {
        if (!w.visible) continue;
        w.userData.age += dt * 0.5 * waveSpeed;
        if (w.userData.age >= 1) { w.visible = false; continue; }
        const radius = 2.5 + w.userData.age * 35 * waveSpeed;
        syncWaveInstances(w, radius, activeCount);
        w.material.uniforms.uAge.value      = w.userData.age;
        w.material.uniforms.uHue.value      = coreUniforms.uHue.value;
        w.material.uniforms.uExposure.value = coreUniforms.uExposure.value;
      }

      coreUniforms.uClickPulse.value *= Math.exp(-dt * 1.8);
      pUniforms.uClickPulse.value    *= Math.exp(-dt * 1.6);
      if (coreUniforms.uClickPulse.value < 1e-3) coreUniforms.uClickPulse.value = 0;
      if (pUniforms.uClickPulse.value    < 1e-3) pUniforms.uClickPulse.value    = 0;

      core.rotation.y += dt * 0.1;
      core.rotation.x  = Math.sin(t * 0.07) * 0.25;
      cage.rotation.y -= dt * 0.04;
      cage.rotation.z += dt * 0.03;
      cage.scale.setScalar(1 + 0.08 * bass + 0.12 * beat);

      if (tween) {
        tween.t = Math.min(1, tween.t + dt / tween.dur);
        const k = easeInOut(tween.t);
        controls.target.lerpVectors(tween.fromTarget, tween.toTarget, k);
        camera.position.lerpVectors(tween.fromPos,    tween.toPos,    k);
        if (tween.t >= 1) tween = null;
      }

      controls.update();
      composer.render();
    },
    onResize(w, h) {
      renderer.setSize(w, h);
      composer.setSize(w, h);
      camera.aspect = w / h; camera.updateProjectionMatrix();
      pUniforms.uPixelRatio.value   = renderer.getPixelRatio();
      repUniforms.uPixelRatio.value = renderer.getPixelRatio();
    },
    setBase(key, value) { setBase(params, key, value); },
  };
}
