import { FFT_BINS } from '../../audio/AudioEngine.js';
import { makeParams, readParam, setBase } from '../Scene.js';

const SKINS = { Classic: 0, Midnight: 1, Prism: 2, Minimal: 3 };
const PALETTES = { Neon: 0, Sunset: 1, Ice: 2, Toxic: 3, Monochrome: 4 };

const schema = [
  { key: 'skin',        label: 'Skin',         default: 1, options: SKINS, modulatable: false,
    description: 'Post-color treatment. Classic = raw palette. Midnight = dim cool slate. Prism = saturation boost. Minimal = grayscale.' },
  { key: 'palette',     label: 'Palette',      default: 0, options: PALETTES, modulatable: false,
    description: 'Cosine-palette ring color. Neon = cyan/blue/magenta. Sunset = orange/pink/teal. Ice = pale blue. Toxic = green/yellow. Monochrome = white.' },
  { key: 'speed',       label: 'Tunnel speed', min: 0,   max: 3,   default: 1.0, step: 0.05, modulatable: true,
    description: 'Forward camera velocity and ring-scroll speed. 0 = stationary. 1 = default. 3 = blistering flythrough.' },
  { key: 'kaleido',     label: 'Kaleidoscope', min: 1,   max: 12,  default: 6,   step: 1,    modulatable: true,
    description: 'Number of radial symmetry slices. 1 = no kaleidoscope. 6 = hexagonal (default). Higher values produce tighter mandala patterns.' },
  { key: 'sensitivity', label: 'Sensitivity',  min: 0.2, max: 3,   default: 1.0, step: 0.05, modulatable: true,
    description: 'Multiplier on audio-reactive terms: FFT ring radius, camera drift, and vignette pulse.' },
  { key: 'exposure',    label: 'Exposure',     min: 0,   max: 0.9, default: 0.5, step: 0.01, modulatable: true,
    description: 'Final brightness multiplier before gamma. Capped at 0.9 to keep the tunnel from going full-white on beats.' },
];

const VS = `#version 300 es
  precision highp float;
  out vec2 vUv;
  void main() {
    const vec2 pos[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
    vec2 p = pos[gl_VertexID];
    vUv = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.0, 1.0);
  }`;

const FS = `#version 300 es
  precision highp float;
  in vec2 vUv; out vec4 outColor;
  uniform vec2 uRes, uClickUV;
  uniform float uTime, uBass, uMid, uTreble, uBeat, uSpeed, uKaleido, uSensitivity, uExposure, uClickPulse;
  uniform int uPalette, uSkin; uniform sampler2D uFFT;
  vec3 palette(float t, int kind) {
    vec3 a,b,c,d;
    if (kind == 0) { a=vec3(0.5); b=vec3(0.5); c=vec3(1.0); d=vec3(0.0,0.33,0.67); }
    else if (kind == 1) { a=vec3(0.5,0.3,0.2); b=vec3(0.5,0.4,0.3); c=vec3(1.0,0.8,0.5); d=vec3(0.0,0.25,0.5); }
    else if (kind == 2) { a=vec3(0.3,0.5,0.7); b=vec3(0.2,0.3,0.5); c=vec3(1.0); d=vec3(0.0,0.15,0.2); }
    else if (kind == 3) { a=vec3(0.4,0.55,0.3); b=vec3(0.6,0.4,0.6); c=vec3(1.0,1.2,0.7); d=vec3(0.0,0.4,0.2); }
    else { a=vec3(0.6); b=vec3(0.4); c=vec3(1.0); d=vec3(0.0); }
    return a + b * cos(6.28318 * (c * t + d));
  }
  vec3 applySkin(vec3 col, int skin) {
    if (skin == 1) {
      // Midnight — cool slate, dim
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 slate = vec3(0.45, 0.55, 0.8) * lum;
      return mix(slate, col * 0.5, 0.3);
    } else if (skin == 2) {
      // Prism — saturation boost, gentle
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      return mix(vec3(lum), col, 1.35) * 0.85;
    } else if (skin == 3) {
      // Minimal — grayscale
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      return vec3(lum) * 0.85;
    }
    // Classic (default)
    return col;
  }
  float fft(float x) { return texture(uFFT, vec2(clamp(x, 0.0, 1.0), 0.5)).r; }
  float sdTunnel(vec3 p) {
    float a = p.z * 0.18 + uTime * 0.3 * uSpeed;
    float s = sin(a), c = cos(a);
    p.xy = mat2(c, -s, s, c) * p.xy;
    float k = float(int(uKaleido));
    float ang = atan(p.y, p.x); float r = length(p.xy);
    ang = mod(ang, 6.28318 / k) - 3.14159 / k;
    vec2 q = vec2(cos(ang), sin(ang)) * r;
    p.xy = q;
    float ring = fract(p.z * 0.25 + uTime * 0.6 * uSpeed);
    float bin  = fft(ring);
    float radius = 1.4 + 0.65 * bin * uSensitivity
                 + 0.25 * uBass * uSensitivity
                 + 0.15 * uBeat;
    radius -= 0.12 * sin(p.z * 2.2 + uTime * 2.0) * (0.4 + uMid);
    return radius - length(p.xy);
  }
  void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
    // uClickUV is pre-transformed into the same centered-aspect-corrected uv space.
    vec2 clickOff = uClickUV;
    float clickR  = length(clickOff - uv);
    vec3 ro = vec3(0.0, 0.0, -uTime * 2.0 * uSpeed);
    // Click steers the ray briefly — feels like banking toward the click point.
    vec3 rd = normalize(vec3(uv - clickOff * uClickPulse * 0.45, 1.2));
    ro.xy += 0.15 * vec2(sin(uTime * 0.5), cos(uTime * 0.42)) * (0.5 + uTreble * uSensitivity);
    float t = 0.0; float glow = 0.0; vec3 hit = vec3(0.0);
    for (int i = 0; i < 96; i++) {
      vec3 p = ro + rd * t;
      float d = sdTunnel(p);
      glow += exp(-abs(d) * 4.0) * 0.02;
      if (d < 0.002) { hit = p; break; }
      t += max(d * 0.6, 0.01);
      if (t > 40.0) break;
    }
    vec3 p = hit;
    float ring = fract(p.z * 0.25 + uTime * 0.6 * uSpeed);
    float paletteT = ring + uTime * 0.05 + 0.2 * uBass;
    vec3 col = palette(paletteT, uPalette);
    float shade = 1.0 - smoothstep(0.0, 18.0, t);
    col *= 0.2 + 0.9 * shade;
    col += palette(uTime * 0.1, uPalette) * glow * (1.0 + uMid);
    col = mix(col, col * (1.0 + 2.0 * uBeat), 0.7);
    float vig = smoothstep(1.3, 0.4, length(uv));
    col *= mix(0.55, 1.0, vig) * (1.0 + 0.4 * uBass * uSensitivity);
    float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233))) * 43758.5453);
    col += (grain - 0.5) * 0.03;
    // Click flash — expanding bright ring from click point, decays with uClickPulse.
    float clickRingR = 0.08 + (1.0 - uClickPulse) * 0.9;
    float clickRing  = exp(-pow((clickR - clickRingR) * 10.0, 2.0)) * uClickPulse;
    col += palette(uTime * 0.2 + 0.3, uPalette) * clickRing * 2.2;
    col = applySkin(col, uSkin) * uExposure;
    col = min(col, vec3(0.85));
    outColor = vec4(pow(max(col, 0.0), vec3(0.88)), 1.0);
  }`;

export function createTunnel(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 is required for the Tunnel scene.');

  const applyDPR = (w, h) => {
    const dpr = Math.min(window.devicePixelRatio, 2);
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  };
  applyDPR(innerWidth, innerHeight);

  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw new Error('Shader compile:\n' + gl.getShaderInfoLog(s));
    return s;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VS));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error('Program link: ' + gl.getProgramInfoLog(program));

  const U = {};
  for (const name of ['uRes','uTime','uBass','uMid','uTreble','uBeat','uSpeed','uKaleido','uSensitivity','uPalette','uFFT','uExposure','uSkin','uClickPulse','uClickUV'])
    U[name] = gl.getUniformLocation(program, name);

  const fftTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, fftTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, FFT_BINS, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(FFT_BINS));

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const params = makeParams(schema);
  let time = 0;
  let clickPulse = 0;
  let clickU = 0.5, clickV = 0.5; // NDC-ish in the shader's uv space — y is up.
  let pdX = 0, pdY = 0, pdT = 0;
  canvas.addEventListener('pointerdown', e => {
    pdX = e.clientX; pdY = e.clientY; pdT = performance.now();
  });
  canvas.addEventListener('pointerup', e => {
    const dx = e.clientX - pdX, dy = e.clientY - pdY;
    if (dx*dx + dy*dy > 25 || performance.now() - pdT > 300) return;
    const rect = canvas.getBoundingClientRect();
    // Shader's uv = (gl_FragCoord - 0.5*uRes) / uRes.y + 0.5 compensation happens there.
    // We feed uClickUV in the same pre-shifted space: pixel * dpr in uRes-units / uRes.y.
    const dpr = Math.min(window.devicePixelRatio, 2);
    const px  = (e.clientX - rect.left) * dpr;
    const py  = (rect.height - (e.clientY - rect.top)) * dpr; // flip Y for GL origin-bottom
    // Map to shader uv-space: centered, aspect-corrected against canvas.height.
    clickU = (px - 0.5 * canvas.width)  / canvas.height;
    clickV = (py - 0.5 * canvas.height) / canvas.height;
    clickPulse = 1.0;
  });

  function resetView() {
    clickPulse = 0;
    clickU = 0; clickV = 0;
    time = 0;
  }

  return {
    id: 'tunnel',
    schema,
    params,
    resetView,
    update(dt, bus, fftData) {
      time += dt;
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, fftTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, FFT_BINS, 1, gl.RED, gl.UNSIGNED_BYTE, fftData);
      gl.uniform1i(U.uFFT, 0);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(U.uRes, canvas.width, canvas.height);
      gl.uniform1f(U.uTime, time);
      gl.uniform1f(U.uBass,   bus.get('band.bass')   ?? 0);
      gl.uniform1f(U.uMid,    bus.get('band.mid')    ?? 0);
      gl.uniform1f(U.uTreble, bus.get('band.treble') ?? 0);
      gl.uniform1f(U.uBeat,   bus.get('audio.beat')  ?? 0);
      gl.uniform1f(U.uSpeed,       readParam(params, 'speed'));
      gl.uniform1f(U.uKaleido,     readParam(params, 'kaleido'));
      gl.uniform1f(U.uSensitivity, readParam(params, 'sensitivity'));
      gl.uniform1f(U.uExposure,    readParam(params, 'exposure'));
      gl.uniform1i(U.uPalette,     Math.round(readParam(params, 'palette')));
      gl.uniform1i(U.uSkin,        Math.round(readParam(params, 'skin')));
      gl.uniform1f(U.uClickPulse,  clickPulse);
      gl.uniform2f(U.uClickUV,     clickU, clickV);
      clickPulse *= Math.exp(-dt * 1.6);
      if (clickPulse < 1e-3) clickPulse = 0;
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    onResize(w, h) { applyDPR(w, h); gl.viewport(0, 0, canvas.width, canvas.height); },
    setBase(key, value) { setBase(params, key, value); },
  };
}
