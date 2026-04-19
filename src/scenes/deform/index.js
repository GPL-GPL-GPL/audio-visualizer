import * as THREE from 'three';
import { OrbitControls }   from 'three/addons/controls/OrbitControls.js';
import { EffectComposer }  from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass }      from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass }      from 'three/addons/postprocessing/ShaderPass.js';
import { FFT_BINS } from '../../audio/AudioEngine.js';
import { makeParams, readParam, setBase } from '../Scene.js';

const SKINS = { Obsidian: 0, Ember: 1, Cyan: 2, Monochrome: 3 };

const schema = [
  { key: 'skin',        label: 'Skin',           default: 0, options: SKINS, modulatable: false,
    description: 'Color treatment. Obsidian = cool desaturated. Ember = warm orange/red. Cyan = default blue-green. Monochrome = grayscale.' },
  { key: 'sensitivity', label: 'Sensitivity',    min: 0.2, max: 3,   default: 1.0, step: 0.05, modulatable: true,
    description: 'Multiplier on the audio-reactive component of vertex displacement (FFT per-band, wobble, tube pulse).' },
  { key: 'hue',         label: 'Hue (0-1)',      min: 0,   max: 1,   default: 160/360, step: 0.001, modulatable: true, wrap: true,
    description: 'Base hue. The fresnel highlight uses hue + 0.5 (complementary) automatically. Wraps at 1.0.' },
  { key: 'strength',    label: 'Deform strength',min: 0.1, max: 2.5, default: 1.0, step: 0.05, modulatable: true,
    description: 'How far vertices are pushed along their normal. 0.1 = subtle ripple. 2.5 = wild spiky blob.' },
  { key: 'exposure',    label: 'Exposure',       min: 0,   max: 0.9, default: 0.5, step: 0.01, modulatable: true,
    description: 'Final brightness multiplier applied after skin tone. Capped at 0.9 — never blowout bright.' },
  { key: 'bloom',       label: 'Bloom',          min: 0,   max: 0.7, default: 0.25, step: 0.01, modulatable: true,
    description: 'UnrealBloomPass strength. Capped at 0.7 to prevent eye-searing plasma halos.' },
];

export function createDeform(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.setClearColor(0x000308, 1);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 200);
  camera.position.set(0, 0.8, 9);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.06;
  controls.minDistance = 3; controls.maxDistance = 40;

  const fftData = new Uint8Array(FFT_BINS);
  const fftTex  = new THREE.DataTexture(fftData, FFT_BINS, 1, THREE.RedFormat, THREE.UnsignedByteType);
  fftTex.minFilter = THREE.LinearFilter; fftTex.magFilter = THREE.LinearFilter;
  fftTex.needsUpdate = true;

  const geom = new THREE.TorusKnotGeometry(1.8, 0.55, 512, 64, 2, 3);
  const uniforms = {
    uFFT:{value:fftTex}, uTime:{value:0}, uBass:{value:0}, uMid:{value:0},
    uTreble:{value:0}, uBeat:{value:0}, uStrength:{value:1.0}, uSensitivity:{value:1.0},
    uHue:{value:160/360}, uExposure:{value:0.8}, uSkin:{value:0},
    uClickPos:{value:new THREE.Vector3()}, uClickPulse:{value:0},
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      uniform sampler2D uFFT;
      uniform float uTime, uBass, uMid, uTreble, uBeat, uStrength, uSensitivity, uClickPulse;
      uniform vec3  uClickPos;
      varying float vDisp; varying vec3 vNorm; varying vec3 vViewPos; varying float vClick;
      void main() {
        float t = pow(uv.x, 0.75);
        float e = texture2D(uFFT, vec2(t, 0.5)).r;
        float wobble = sin(uv.x * 18.0 - uTime * 1.6 + uv.y * 6.28318) * 0.04
                     + cos(uv.x * 11.0  + uTime * 2.1)                  * 0.025;
        float tubePulse = sin(uv.y * 6.28318 * 4.0 + uTime * 5.0) * 0.03
                        * uTreble * uSensitivity;
        // Click ripple — localized outward bulge around clicked surface point.
        float cd = distance(position, uClickPos);
        float click = sin(cd * 6.0 - uTime * 14.0) * exp(-cd * 1.6) * uClickPulse;
        float disp = (e * uStrength + wobble + tubePulse) * uSensitivity
                   + uBass * 0.08 * uStrength * uSensitivity
                   + uBeat * 0.18 * uStrength
                   + click * 0.45;
        vec3 displaced = position + normal * disp;
        vDisp = disp; vNorm = normalMatrix * normal;
        vClick = exp(-cd * 1.6) * uClickPulse;
        vec4 mv = modelViewMatrix * vec4(displaced, 1.0);
        vViewPos = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      precision highp float;
      uniform float uHue, uBeat, uTime, uExposure;
      uniform int uSkin;
      varying float vDisp; varying vec3 vNorm; varying vec3 vViewPos; varying float vClick;
      vec3 hsv(vec3 c) {
        vec4 K = vec4(1.0, 2.0/3.0, 1.0/3.0, 3.0);
        vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
        return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
      }
      vec3 applySkin(vec3 col, int skin) {
        if (skin == 0) {
          // Obsidian — desat cool slate, deep
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          vec3 slate = vec3(0.5, 0.6, 0.85) * lum;
          return mix(slate, col, 0.2) * 0.55;
        } else if (skin == 1) {
          // Ember — warm orange-red bias
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          vec3 ember = vec3(lum * 1.1, lum * 0.55, lum * 0.25);
          return mix(ember, col * vec3(1.1, 0.7, 0.5), 0.35) * 0.7;
        } else if (skin == 3) {
          // Monochrome
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          return vec3(lum) * 0.8;
        }
        // Cyan (default) — gentle blue-green pull
        return col * vec3(0.7, 1.0, 1.05) * 0.75;
      }
      void main() {
        vec3 N = normalize(vNorm); vec3 V = normalize(-vViewPos);
        float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.5);
        float hue = fract(uHue + vDisp * 1.2 + uTime * 0.015);
        vec3 L = normalize(vec3(0.5, 0.8, 0.4));
        float diff = max(0.1, dot(N, L));
        vec3 col = hsv(vec3(hue, 0.7 - vDisp * 0.15, 0.6 + vDisp * 0.7)) * diff;
        col += hsv(vec3(fract(uHue + 0.5), 0.9, 1.2)) * fresnel * (0.7 + uBeat);
        col += vec3(uBeat) * 0.15;
        col += hsv(vec3(fract(uHue + 0.33), 0.85, 1.1)) * vClick * 0.8;
        col = applySkin(col, uSkin) * uExposure;
        col = min(col, vec3(0.85));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const knot = new THREE.Mesh(geom, mat); scene.add(knot);

  const coreMesh = new THREE.Mesh(
    new THREE.SphereGeometry(1.0, 24, 24),
    new THREE.MeshBasicMaterial({ color:0xffffff, transparent:true, opacity:0.04,
      blending:THREE.AdditiveBlending, depthWrite:false })
  );
  scene.add(coreMesh);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.25, 0.55, 0.4);
  composer.addPass(bloomPass);
  const caPass = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uBeat: { value: 0 } },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform sampler2D tDiffuse; uniform float uBeat; varying vec2 vUv;
      void main() {
        vec2 off = (vUv - 0.5) * (0.003 + uBeat * 0.018);
        float r = texture2D(tDiffuse, vUv + off).r;
        float g = texture2D(tDiffuse, vUv     ).g;
        float b = texture2D(tDiffuse, vUv - off).b;
        gl_FragColor = vec4(r, g, b, 1.0);
      }`,
  });
  composer.addPass(caPass);

  // Click-to-zoom + click ripple.
  const raycaster = new THREE.Raycaster();
  const mouseNDC  = new THREE.Vector2();
  const localHit  = new THREE.Vector3();
  let pdX = 0, pdY = 0, pdT = 0;
  let tween = null;
  canvas.addEventListener('pointerdown', e => {
    pdX = e.clientX; pdY = e.clientY; pdT = performance.now();
  });
  canvas.addEventListener('pointerup', e => {
    const dx = e.clientX - pdX, dy = e.clientY - pdY;
    if (dx*dx + dy*dy > 25 || performance.now() - pdT > 300) return;
    const rect = canvas.getBoundingClientRect();
    mouseNDC.x =  ((e.clientX - rect.left) / rect.width)  * 2 - 1;
    mouseNDC.y = -((e.clientY - rect.top)  / rect.height) * 2 + 1;
    raycaster.setFromCamera(mouseNDC, camera);
    const hits = raycaster.intersectObject(knot, false);
    if (!hits.length) return;
    // Store click in geometry-local space (knot is at origin — world ≈ local here).
    knot.worldToLocal(localHit.copy(hits[0].point));
    uniforms.uClickPos.value.copy(localHit);
    uniforms.uClickPulse.value = 1.0;
    // Dolly camera toward hit point.
    const dist = camera.position.distanceTo(controls.target);
    const newDist = Math.max(controls.minDistance, dist * 0.55);
    const offset = camera.position.clone().sub(controls.target).normalize().multiplyScalar(newDist);
    tween = {
      t: 0, dur: 0.8,
      fromTarget: controls.target.clone(),
      toTarget:   hits[0].point.clone(),
      fromPos:    camera.position.clone(),
      toPos:      hits[0].point.clone().add(offset),
    };
  });
  const easeInOut = t => t < 0.5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3) / 2;

  const params = makeParams(schema);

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
    uniforms.uClickPulse.value = 0;
  }

  return {
    id: 'deform',
    resetView,
    schema,
    params,
    update(dt, bus, sharedFFT) {
      for (let i = 0; i < FFT_BINS; i++) fftData[i] = sharedFFT[i];
      fftTex.needsUpdate = true;
      uniforms.uTime.value       += dt;
      uniforms.uBass.value        = bus.get('band.bass')   ?? 0;
      uniforms.uMid.value         = bus.get('band.mid')    ?? 0;
      uniforms.uTreble.value      = bus.get('band.treble') ?? 0;
      uniforms.uBeat.value        = bus.get('audio.beat')  ?? 0;
      caPass.uniforms.uBeat.value = uniforms.uBeat.value;
      uniforms.uSensitivity.value = readParam(params, 'sensitivity');
      uniforms.uHue.value         = readParam(params, 'hue');
      uniforms.uStrength.value    = readParam(params, 'strength');
      uniforms.uExposure.value    = readParam(params, 'exposure');
      uniforms.uSkin.value        = Math.round(readParam(params, 'skin'));
      bloomPass.strength          = readParam(params, 'bloom');
      uniforms.uClickPulse.value *= Math.exp(-dt * 2.0);
      if (uniforms.uClickPulse.value < 1e-3) uniforms.uClickPulse.value = 0;
      knot.rotation.y += dt * 0.09;
      knot.rotation.x  = Math.sin(uniforms.uTime.value * 0.05) * 0.28;
      if (tween) {
        tween.t = Math.min(1, tween.t + dt / tween.dur);
        const k = easeInOut(tween.t);
        controls.target.lerpVectors(tween.fromTarget, tween.toTarget, k);
        camera.position.lerpVectors(tween.fromPos,    tween.toPos,    k);
        if (tween.t >= 1) tween = null;
      } else {
        camera.position.y += (0.8 + Math.sin(uniforms.uTime.value * 0.07) * 1.0 - camera.position.y) * Math.min(1, dt * 0.3);
      }
      controls.update();
      composer.render();
    },
    onResize(w, h) {
      renderer.setSize(w, h);
      composer.setSize(w, h);
      camera.aspect = w / h; camera.updateProjectionMatrix();
    },
    setBase(key, value) { setBase(params, key, value); },
  };
}
