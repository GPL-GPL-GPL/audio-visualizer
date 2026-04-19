import * as THREE from 'three';
import { OrbitControls }   from 'three/addons/controls/OrbitControls.js';
import { EffectComposer }  from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass }      from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { makeParams, readParam, setBase } from '../Scene.js';

const SKINS = { Obsidian: 0, Nebula: 1, Neon: 2, Pastel: 3 };

const schema = [
  { key: 'skin',        label: 'Skin',         default: 0, options: SKINS, modulatable: false,
    description: 'Visual preset. Obsidian = dim cool slate. Nebula = purple/magenta. Neon = saturated default. Pastel = soft desaturated.' },
  { key: 'sensitivity', label: 'Sensitivity',  min: 0.2, max: 3,   default: 1.0, step: 0.05, modulatable: true,
    description: 'Multiplier applied to incoming band energies (bass/mid/treble) that drive particle motion, radius swell, and size.' },
  { key: 'hue',         label: 'Hue (0-1)',    min: 0,   max: 1,   default: 215/360, step: 0.001, modulatable: true, wrap: true,
    description: 'Base color hue as a fraction of the color wheel (0 = red, 0.33 = green, 0.66 = blue). Each galaxy arm is offset from this base. Wraps at 1.0.' },
  { key: 'size',        label: 'Particle size', min: 0.5, max: 3,  default: 1.6, step: 0.1,  modulatable: true,
    description: 'Base pixel size of each particle. Final size is also scaled by distance, band energy, and beat — this sets the floor.' },
  { key: 'exposure',    label: 'Exposure',     min: 0,   max: 0.9, default: 0.7, step: 0.01, modulatable: true,
    description: 'Final brightness multiplier applied after skin tone. Capped below 1.0 — cannot blow past neutral grey even at max.' },
  { key: 'bloom',       label: 'Bloom',        min: 0,   max: 0.6, default: 0.18, step: 0.01, modulatable: true,
    description: 'Glow/halo intensity from the UnrealBloomPass. Capped at 0.6 to prevent eye-searing whiteouts. 0 = crisp points.' },
  { key: 'spinFlatten', label: 'Spin flatten', min: 0,   max: 1.5, default: 1.0, step: 0.05, modulatable: true,
    description: 'Centripetal effect — when you orbit the camera fast, the disc flattens and bulges outward. 0 disables. 1 = default. Route a modulator here for dynamic collapse.' },
  { key: 'clickZoom',   label: 'Click zoom',   min: 0.1, max: 0.95, default: 0.5, step: 0.05, modulatable: false,
    description: 'How much each click/minimap-tap zooms in. 0.5 = halve distance (default). Lower = aggressive plunge. Higher = gentle drift.' },
  { key: 'zoomSpeed',   label: 'Zoom time (s)', min: 0.1, max: 3,   default: 0.85, step: 0.05, modulatable: false,
    description: 'Camera fly-to duration in seconds. Lower = snappy cut. Higher = cinematic glide.' },
];

export function createGalaxy(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.setClearColor(0x000308, 1);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 500);
  camera.position.set(0, 22, 52);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.06;
  controls.minDistance = 4; controls.maxDistance = 180;

  const PARTICLE_COUNT = 200000;
  const geom = new THREE.BufferGeometry();
  const positions = new Float32Array(PARTICLE_COUNT * 3);
  const angles    = new Float32Array(PARTICLE_COUNT);
  const radii     = new Float32Array(PARTICLE_COUNT);
  const arms      = new Float32Array(PARTICLE_COUNT);
  const seeds     = new Float32Array(PARTICLE_COUNT);
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const r = Math.pow(Math.random(), 0.6) * 40 + 2;
    const a = Math.random() * Math.PI * 2;
    const twist = r * 0.18;
    const jitterR = (Math.random() - 0.5) * 1.4;
    const jitterY = (Math.random() - 0.5) * 2.2 * Math.exp(-r * 0.05);
    const angle = a + twist;
    positions[i*3+0] = Math.cos(angle) * (r + jitterR);
    positions[i*3+1] = jitterY;
    positions[i*3+2] = Math.sin(angle) * (r + jitterR);
    angles[i] = angle; radii[i] = r;
    arms[i]   = Math.floor(Math.random() * 3);
    seeds[i]  = Math.random();
  }
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('aAngle',   new THREE.BufferAttribute(angles, 1));
  geom.setAttribute('aRadius',  new THREE.BufferAttribute(radii, 1));
  geom.setAttribute('aArm',     new THREE.BufferAttribute(arms, 1));
  geom.setAttribute('aSeed',    new THREE.BufferAttribute(seeds, 1));

  const uniforms = {
    uTime:{value:0}, uBass:{value:0}, uMid:{value:0}, uTreble:{value:0}, uBeat:{value:0},
    uSize:{value:1.8}, uHue:{value:215/360}, uSensitivity:{value:1.0},
    uPixelRatio:{value:renderer.getPixelRatio()},
    uExposure:{value:0.85}, uSkin:{value:0},
    uSpin:{value:0}, uFlatten:{value:1.0},
    uClickPos:{value:new THREE.Vector3()}, uClickPulse:{value:0},
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aAngle; attribute float aRadius; attribute float aArm; attribute float aSeed;
      uniform float uTime, uBass, uMid, uTreble, uBeat, uSize, uSensitivity, uPixelRatio;
      uniform float uSpin, uFlatten, uClickPulse;
      uniform vec3  uClickPos;
      varying float vIntensity; varying float vArm; varying float vClick;
      void main() {
        float band = (aArm < 0.5) ? uBass : (aArm < 1.5) ? uMid : uTreble;
        float energy = band * uSensitivity;
        float spinSpeed = 0.08 + 0.22 * float(aArm) * 0.3;
        float a = aAngle + uTime * spinSpeed + aSeed * 0.3;
        float r = aRadius * (1.0 + 0.22 * energy + 0.35 * uBeat * smoothstep(0.0, 15.0, aRadius));
        float y = position.y
                + sin(a * 3.0 + uTime * 2.0 + aSeed * 6.283) * 0.6 * uMid * uSensitivity
                + cos(aRadius * 0.6 + uTime * 1.3) * 0.4 * uTreble * uSensitivity;
        vec3 pos = vec3(cos(a) * r, y, sin(a) * r);

        // Centripetal flatten — orbit angular velocity squashes Y and bulges radially.
        float flat = clamp(uSpin * uFlatten, 0.0, 1.0);
        pos.y  *= (1.0 - flat * 0.85);
        pos.xz *= (1.0 + flat * 0.14);

        // Click shockwave — radial ripple from uClickPos in the XZ plane.
        float cd = distance(pos.xz, uClickPos.xz);
        float wave = sin(cd * 0.45 - uTime * 9.0) * exp(-cd * 0.07) * uClickPulse;
        pos.y += wave * 2.2;
        float cgain = exp(-cd * 0.09) * uClickPulse;
        pos.xz *= (1.0 + cgain * 0.18);

        vec4 mv = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mv;
        float pointSize = uSize * (60.0 / -mv.z) * uPixelRatio
                        * (0.6 + 0.9 * energy + 0.7 * uBeat + 1.2 * cgain);
        gl_PointSize = clamp(pointSize, 1.0, 22.0);
        vIntensity = energy; vArm = aArm; vClick = cgain;
      }`,
    fragmentShader: `
      precision highp float;
      uniform float uHue, uBeat, uExposure;
      uniform int uSkin;
      varying float vIntensity; varying float vArm; varying float vClick;
      vec3 hsv(vec3 c){
        vec4 K = vec4(1.0, 2.0/3.0, 1.0/3.0, 3.0);
        vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
        return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
      }
      vec3 applySkin(vec3 col, int skin, float beat) {
        if (skin == 0) {
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          vec3 slate = vec3(0.55, 0.65, 0.85) * lum;
          return mix(slate, col, 0.22) * 0.55;
        } else if (skin == 1) {
          vec3 nb = col.rbg * vec3(1.05, 0.8, 1.15);
          return nb * 0.8;
        } else if (skin == 3) {
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          vec3 pastel = mix(col, vec3(lum), 0.55);
          return mix(pastel, vec3(1.0), 0.18) * 0.75;
        }
        return col * (1.0 + 0.15 * beat);
      }
      void main() {
        vec2 c = gl_PointCoord - 0.5; float d = length(c);
        if (d > 0.5) discard;
        float alpha = smoothstep(0.5, 0.0, d);
        // Floor raised — quiet audio still gives clearly visible particles.
        alpha *= 0.55 + 0.35 * vIntensity + 0.4 * vClick;
        float hueOff = (vArm < 0.5) ? 0.0 : (vArm < 1.5) ? 0.14 : 0.28;
        float hue = fract(uHue + hueOff + vIntensity * 0.08 + vClick * 0.3);
        // Per-particle ceiling below 1 + final additive clamp = never blinding.
        vec3 col = hsv(vec3(hue, 0.85 - 0.25 * vIntensity, 0.75 + 0.18 * uBeat + 0.3 * vClick));
        col = applySkin(col, uSkin, uBeat) * uExposure;
        col = min(col, vec3(0.75));
        gl_FragColor = vec4(col, alpha);
      }`,
  });

  const points = new THREE.Points(geom, mat); scene.add(points);
  const core = new THREE.Mesh(
    new THREE.SphereGeometry(3.2, 32, 32),
    new THREE.MeshBasicMaterial({ color:0x6a7aa8, transparent:true, opacity:0.025,
      blending:THREE.AdditiveBlending, depthWrite:false })
  );
  scene.add(core);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  // Threshold sits below the shader's quiescent output (~0.29 after exposure +
  // skin dim) so dim particles still get a glow pass. The shader's hard 0.75
  // cap and the capped bloom strength (0.6 max) prevent any whiteout on peaks.
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.12, 0.55, 0.15);
  composer.addPass(bloomPass);

  const params = makeParams(schema);

  // Click-to-zoom + click shockwave.
  const raycaster = new THREE.Raycaster();
  const mouseNDC  = new THREE.Vector2();
  const galaxyPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();
  let tween = null;

  function flyTo(worldHit) {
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
    uniforms.uClickPos.value.copy(worldHit);
    uniforms.uClickPulse.value = 1.0;
  }

  let pdX = 0, pdY = 0, pdT = 0;
  canvas.addEventListener('pointerdown', e => {
    pdX = e.clientX; pdY = e.clientY; pdT = performance.now();
  });
  canvas.addEventListener('pointerup', e => {
    const dx = e.clientX - pdX, dy = e.clientY - pdY;
    if (dx*dx + dy*dy > 25 || performance.now() - pdT > 300) return; // drag, not click
    const rect = canvas.getBoundingClientRect();
    mouseNDC.x =  ((e.clientX - rect.left) / rect.width)  * 2 - 1;
    mouseNDC.y = -((e.clientY - rect.top)  / rect.height) * 2 + 1;
    raycaster.setFromCamera(mouseNDC, camera);
    if (!raycaster.ray.intersectPlane(galaxyPlane, hit)) return;
    flyTo(hit);
  });
  const easeInOut = t => t < 0.5 ? 4*t*t*t : 1 - Math.pow(-2*t + 2, 3) / 2;

  // Spin tracking for centripetal flatten.
  let prevAz = controls.getAzimuthalAngle();
  let spinSmoothed = 0;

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
    id: 'galaxy',
    schema,
    params,
    camera,
    controls,
    flyTo,
    resetView,
    worldRadius: 42, // used by the minimap to size the disc
    update(dt, bus) {
      uniforms.uTime.value   += dt;
      uniforms.uBass.value    = bus.get('band.bass')   ?? 0;
      uniforms.uMid.value     = bus.get('band.mid')    ?? 0;
      uniforms.uTreble.value  = bus.get('band.treble') ?? 0;
      uniforms.uBeat.value    = bus.get('audio.beat')  ?? 0;
      uniforms.uSensitivity.value = readParam(params, 'sensitivity');
      uniforms.uHue.value         = readParam(params, 'hue');
      uniforms.uSize.value        = readParam(params, 'size');
      uniforms.uExposure.value    = readParam(params, 'exposure');
      uniforms.uSkin.value        = Math.round(readParam(params, 'skin'));
      uniforms.uFlatten.value     = readParam(params, 'spinFlatten');
      bloomPass.strength          = readParam(params, 'bloom');

      // Tween camera/target to clicked point.
      if (tween) {
        tween.t = Math.min(1, tween.t + dt / tween.dur);
        const k = easeInOut(tween.t);
        controls.target.lerpVectors(tween.fromTarget, tween.toTarget, k);
        camera.position.lerpVectors(tween.fromPos,    tween.toPos,    k);
        if (tween.t >= 1) tween = null;
      } else {
        // Only drift camera when not tweening.
        camera.position.y += (22 + Math.sin(uniforms.uTime.value * 0.08) * 3 - camera.position.y) * Math.min(1, dt * 0.3);
      }

      // Track orbit angular velocity → uSpin.
      const az = controls.getAzimuthalAngle();
      let dAz = az - prevAz;
      if (dAz >  Math.PI) dAz -= 2 * Math.PI;
      if (dAz < -Math.PI) dAz += 2 * Math.PI;
      prevAz = az;
      const angVel = Math.abs(dAz) / Math.max(dt, 1e-3);
      const alpha = 1 - Math.exp(-dt * 6);
      spinSmoothed += (angVel - spinSmoothed) * alpha;
      uniforms.uSpin.value = Math.min(1, spinSmoothed / 2.5);

      // Decay click shockwave.
      uniforms.uClickPulse.value *= Math.exp(-dt * 1.8);
      if (uniforms.uClickPulse.value < 1e-3) uniforms.uClickPulse.value = 0;

      core.scale.setScalar(1 + uniforms.uBass.value * 1.6 + uniforms.uBeat.value * 0.8);
      controls.update();
      composer.render();
    },
    onResize(w, h) {
      renderer.setSize(w, h);
      composer.setSize(w, h);
      camera.aspect = w / h; camera.updateProjectionMatrix();
      uniforms.uPixelRatio.value = renderer.getPixelRatio();
    },
    setBase(key, value) { setBase(params, key, value); },
  };
}
