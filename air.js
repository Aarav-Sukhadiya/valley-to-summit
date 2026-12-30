// Light and air: the time of day, the sky, haze, shadows of whole mountains, and alpine(), which every material goes through.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { FAR, FAR_SIZE, MIDDLE_Z, NEAR, NEAR_SIZE, heightGLSL, terrain, clamp, lerp, pathX, toPath, toRiver } from './world.js';

// ---------- The time of day ----------
// The day passes as you climb. z: where on the route. sun: [height, direction] in degrees, 0 = straight ahead, 90 = right.
// light: sunlight (colours are linear, so they can be above 1). top/low/glow: sky overhead, at the horizon, around the sun.
// sky/earth: soft light from above and below. haze: per kilometre.
const DAY = [
  { z: 60, sun: [15, 163], light: [4.6, 2.5, 1.2], top: [0.085, 0.17, 0.40], low: [0.62, 0.50, 0.48], glow: [0.95, 0.42, 0.16], sky: [0.62, 0.70, 0.95], earth: [0.24, 0.21, 0.17], haze: 0.36, exposure: 1.12 },
  { z: -160, sun: [22, 154], light: [5.0, 3.4, 2.0], top: [0.09, 0.20, 0.48], low: [0.62, 0.62, 0.66], glow: [0.75, 0.42, 0.20], sky: [0.44, 0.56, 0.82], earth: [0.25, 0.24, 0.17], haze: 0.28, exposure: 1.08 },
  { z: -420, sun: [25, 170], light: [4.8, 3.6, 2.3], top: [0.085, 0.21, 0.52], low: [0.52, 0.64, 0.78], glow: [0.5, 0.36, 0.2], sky: [0.66, 0.82, 1.0], earth: [0.30, 0.31, 0.19], haze: 0.24, exposure: 1.16 },
  { z: -520, sun: [25, 206], light: [4.9, 4.0, 2.9], top: [0.08, 0.21, 0.54], low: [0.48, 0.64, 0.82], glow: [0.4, 0.32, 0.2], sky: [0.48, 0.62, 0.86], earth: [0.27, 0.27, 0.20], haze: 0.18, exposure: 1.02 },
  { z: -640, sun: [38, 176], light: [4.7, 4.1, 3.2], top: [0.072, 0.20, 0.54], low: [0.46, 0.63, 0.83], glow: [0.38, 0.31, 0.2], sky: [0.47, 0.62, 0.88], earth: [0.22, 0.22, 0.17], haze: 0.16, exposure: 0.96 },
  { z: -820, sun: [47, 118], light: [4.7, 4.2, 3.4], top: [0.065, 0.19, 0.54], low: [0.44, 0.62, 0.84], glow: [0.35, 0.3, 0.2], sky: [0.46, 0.62, 0.90], earth: [0.17, 0.17, 0.14], haze: 0.15, exposure: 0.92 },
  { z: -1060, sun: [38, 60], light: [4.7, 4.0, 3.0], top: [0.06, 0.18, 0.53], low: [0.46, 0.62, 0.84], glow: [0.4, 0.32, 0.2], sky: [0.46, 0.62, 0.90], earth: [0.18, 0.18, 0.16], haze: 0.14, exposure: 0.88 },
  { z: -1280, sun: [24, -38], light: [4.7, 3.3, 1.95], top: [0.065, 0.17, 0.48], low: [0.60, 0.60, 0.66], glow: [0.75, 0.45, 0.2], sky: [0.44, 0.56, 0.86], earth: [0.2, 0.18, 0.16], haze: 0.17, exposure: 0.88 },
  { z: -1480, sun: [13, -58], light: [4.6, 2.6, 1.15], top: [0.07, 0.16, 0.44], low: [0.72, 0.56, 0.50], glow: [1.0, 0.45, 0.16], sky: [0.42, 0.50, 0.82], earth: [0.22, 0.20, 0.2], haze: 0.18, exposure: 0.92 },
  { z: -1640, sun: [8, -58], light: [4.3, 2.0, 0.78], top: [0.075, 0.14, 0.40], low: [0.78, 0.48, 0.40], glow: [1.2, 0.45, 0.13], sky: [0.40, 0.46, 0.78], earth: [0.24, 0.20, 0.2], haze: 0.18, exposure: 0.94 },
  { z: -1800, sun: [3.2, -50], light: [4.2, 1.45, 0.42], top: [0.07, 0.11, 0.34], low: [0.86, 0.38, 0.26], glow: [1.9, 0.55, 0.12], sky: [0.36, 0.36, 0.66], earth: [0.30, 0.18, 0.18], haze: 0.14, exposure: 0.92 },
  { z: -1865, sun: [-3, -46], light: [0.0, 0.0, 0.0], top: [0.028, 0.045, 0.16], low: [0.30, 0.14, 0.18], glow: [0.75, 0.2, 0.08], sky: [0.16, 0.18, 0.38], earth: [0.10, 0.08, 0.12], haze: 0.10, exposure: 1.10, stars: 0.35 },
  { z: -1925, sun: [-12, -42], light: [0.20, 0.27, 0.42], top: [0.0035, 0.0075, 0.024], low: [0.022, 0.040, 0.072], glow: [0.02, 0.012, 0.01], sky: [0.034, 0.058, 0.095], earth: [0.022, 0.032, 0.05], haze: 0.07, exposure: 1.45, stars: 1, aurora: 1, moon: 1 },
];
// The cloud layer you climb above: [where on the route, bottom, top, how much of it is cloud, thickness].
// It comes and goes by getting thicker or thinner, slowly. It only changes height where its thickness is 0, or by rising just below you.
const MIST = [[-700, 40, 100, 0.85, 0], [-935, 50, 118, 0.85, 0.006], [-1030, 60, 130, 0.85, 0.014], [-1110, 78, 176, 0.85, 0.022], [-1230, 90, 250, 0.85, 0.03], [-1410, 90, 250, 0.85, 0.03], [-1545, 90, 250, 0.85, 0],
  [-1546, 392, 478, 0.92, 0], [-1570, 392, 478, 0.92, 0], [-1632, 392, 478, 0.95, 0.045], [-1700, 392, 478, 1, 0.05], [-2000, 392, 478, 1, 0.05]];
// The valley's morning mist: [where on the route, height it lies at, how high it reaches, thickness]. Thins out little by little on the way up.
const FOG = [[60, 3.5, 6.5, 0.0100], [-60, 4, 6.5, 0.0080], [-150, 5, 7, 0.0066], [-240, 8, 8, 0.0052], [-330, 16, 11, 0.0042], [-420, 26, 13, 0.0022], [-500, 34, 14, 0.0008], [-570, 38, 14, 0]];
function along(table, z) {
  let i = 0;
  while (i < table.length - 2 && z < table[i + 1][0]) i++;
  const p = table[i], q = table[i + 1], t = clamp((z - p[0]) / (q[0] - p[0]), 0, 1);
  return p.slice(1).map((v, k) => lerp(v, q[k + 1], t));
}
for (const d of DAY) { d.stars ??= 0; d.aurora ??= 0; d.moon ??= 0; }
const blend = (p, q, t) => Array.isArray(p) ? p.map((v, i) => lerp(v, q[i], t)) : lerp(p, q, t);
export function dayAt(z) {
  let i = 0;
  while (i < DAY.length - 2 && z < DAY[i + 1].z) i++;
  const p = DAY[i], q = DAY[i + 1], t = clamp((z - p.z) / (q.z - p.z), 0, 1);
  return Object.fromEntries(Object.keys(p).map(k => [k, blend(p[k], q[k], t)]));
}
const MOON = new THREE.Vector3(0.55, 0.62, 0.72).normalize();

// How far each spot is from the path (red: 0 to 1 for 0 to 8 metres) and from the river's edge (green: 0 is 8 metres into the water, 0.25 the
// edge, 1 is 24 metres away), so the ground can show a trail and gravel, and plants can keep off both.
function pathPicture() {
  const w = 160, h = 1050, data = new Uint8Array(w * h * 2);
  for (let j = 0; j < h; j++) { const z = -2000 + (j + 0.5) * 2, middle = pathX(z); for (let i = 0; i < w; i++) { const x = -160 + (i + 0.5) * 2; const o = (j * w + i) * 2; data[o] = Math.abs(x - middle) > 30 ? 255 : Math.min(255, toPath(x, z) / 8 * 255); data[o + 1] = z < -760 || x < -20 ? 255 : clamp((toRiver(x, z) + 8) / 32, 0, 1) * 255; } }
  const t = new THREE.DataTexture(data, w, h, THREE.RGFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

// ---------- What every shader shares ----------
const color = () => ({ value: new THREE.Vector3() });
export const shared = {
  uTime: { value: 0 }, uEye: { value: new THREE.Vector3() }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunset: { value: new THREE.Vector3(0, 1, 0) },     // uSun: where light comes from (the moon at night), uSunset: always the sun
  uLight: color(), uMoon: { value: MOON },
  uTop: color(), uLow: color(), uGlow: color(), uHaze: { value: 0 }, uStars: { value: 0 }, uAurora: { value: 0 }, uMist: { value: new THREE.Vector4() }, uFog: { value: new THREE.Vector3() },
  uSkyLight: color(), uShade: { value: null }, uGust: { value: 0 }, uMeteor: { value: -1 }, uPulse: { value: 0 }, uWalker: { value: new THREE.Vector3() }, uScale: { value: 1 }, ...terrain,
  uPath: { value: pathPicture() },
};

// ---------- GLSL ----------
export const airGLSL = /* glsl */`
  uniform vec3 uEye, uSun, uSunset, uLight, uTop, uLow, uGlow, uSkyLight; uniform float uHaze, uTime;
  float hash2(vec2 p) { uvec2 q = uvec2(ivec2(floor(p))); uint h = q.x * 374761393u + q.y * 668265263u; h = (h ^ (h >> 13)) * 1274126177u; h ^= h >> 16; return float(h & 0xffffffu) / 16777216.0; }      // whole numbers: fractions can round differently from cell to cell and leave visible edges
  float noise2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y); }
  float fbm2(vec2 p) { float a = 0.5, t = 0.0; for (int i = 0; i < 5; i++) { t += a * noise2(p); a *= 0.5; p = mat2(1.6, 1.2, -1.2, 1.6) * p; } return t; }
  float hash3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float noise3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
  vec3 skyColor(vec3 d) {
    float up = max(d.y, 0.0), toSun = max(dot(d, uSunset), 0.0);
    vec3 c = mix(uLow, uTop, 1.0 - exp(-up * 4.2));
    float side = 0.5 + 0.5 * dot(normalize(d.xz + 1e-4), normalize(uSunset.xz + 1e-4));
    c += uGlow * (exp(-up * 5.0) * (0.10 + 0.55 * side * side * side) + 0.35 * pow(toSun, 9.0) + 0.5 * pow(toSun, 90.0));
    return c;
  }
  // Air between the eye and a place: far mountains fade to blue, towards the sun to gold. Thinner higher up.
  vec3 hazed(vec3 c, vec3 p) {
    vec3 v = p - uEye; float d = length(v), rise = v.y / 420.0; vec3 dir = v / max(d, 0.001);
    float thin = exp(-max(uEye.y, 0.0) / 420.0) * (abs(rise) > 0.001 ? (1.0 - exp(-rise)) / rise : 1.0);
    vec3 gone = exp(-uHaze * 0.001 * d * thin * vec3(0.72, 1.0, 1.45));
    return c * gone + skyColor(normalize(vec3(dir.x, max(dir.y, 0.0) * 0.4 + 0.02, dir.z))) * (1.0 - gone);
  }
  uniform sampler2D uShade;
  // 1 where the sun gets past the mountains. uShade holds how high the shadow reaches above each spot of the map.
  float mountainSun(vec3 p) {
    vec2 at = vec2(p.x, p.z - (${MIDDLE_Z.toFixed(1)})) / ${NEAR_SIZE}.0 + 0.5;
    if (min(min(at.x, at.y), min(1.0 - at.x, 1.0 - at.y)) < 0.0) return 1.0;
    return smoothstep(-5.0, 4.0, p.y - texture2D(uShade, at).r);
  }
`;

// ---------- Shadows of whole mountains ----------
// For every spot of the map: the height below which the sun is hidden. Redone whenever the sun has moved a little.
export class MountainShade {
  constructor() {
    this.target = new THREE.WebGLRenderTarget(1024, 1024, { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false });
    shared.uShade.value = this.target.texture;
    this.sun = new THREE.Vector3(9, 9, 9);
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { ...terrain, uDir: { value: new THREE.Vector3() } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */`
        varying vec2 vUv; uniform highp sampler2D uNear, uFar; uniform vec3 uDir;
        float quick(vec2 p) {                      // plain lookup, good enough for shadows
          vec2 at = p / ${NEAR_SIZE}.0 + 0.5;
          if (all(greaterThan(at, vec2(0.002))) && all(lessThan(at, vec2(0.998)))) return texelFetch(uNear, ivec2(at * ${NEAR}.0), 0).r;
          return texelFetch(uFar, ivec2(clamp(p / ${FAR_SIZE}.0 + 0.5, 0.0, 0.999) * ${FAR}.0), 0).r;
        }
        void main() {
          vec2 p = (vUv - 0.5) * ${NEAR_SIZE}.0, way = normalize(uDir.xz); float rise = uDir.y / length(uDir.xz), best = -200.0, t = 6.0;
          for (int i = 0; i < 110; i++) { best = max(best, quick(p + way * t) - t * rise); t += 4.0 + t * 0.045; }
          gl_FragColor = vec4(best, 0.0, 0.0, 1.0);
        }`,
    }));
  }
  update(renderer, sun, force) {
    if (!force && this.sun.distanceToSquared(sun) < 4e-6) return;
    this.sun.copy(sun);
    this.quad.material.uniforms.uDir.value.copy(sun);
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
    renderer.setRenderTarget(before);
  }
}

// ---------- alpine(): how things look in mountain air ----------
function swap(text, find, put) {
  if (!text.includes(find)) throw new Error(`three.js no longer contains: ${find.slice(0, 60)}`);      // better loud than quietly wrong
  return text.replace(find, () => put);
}
const lightChunk = swap(THREE.ShaderChunk.lights_fragment_begin, 'getDirectionalLightInfo( directionalLight, directLight );',
  'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= mountainSun(vWorldP);');
// sway: how far wind moves it (metres, at 1 m above its foot). snow: 0-1, settles on top above the snow line.
// head/body: more vertex code, before main and after the shape is known (may change 'transformed').
// top/paint/bump: more fragment code: before main; changes diffuseColor, may add to 'glow'; changes 'normal'.
export function alpine(material, { sway = 0, snow = 0, head = '', body = '', place = '', top = '', paint = '', bump = '', through = 0, uniforms = {}, depth = false } = {}) {
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, shared, uniforms);
    let v = shader.vertexShader, f = shader.fragmentShader;
    v = swap(v, '#include <common>', `#include <common>\n varying vec3 vWorldP; uniform float uGust, uTime; uniform vec3 uEye; ${head}`);
    v = swap(v, '#include <begin_vertex>', `#include <begin_vertex>
      ${body}
      #ifdef USE_INSTANCING
        vec3 foot = instanceMatrix[3].xyz; float tall = length(instanceMatrix[1].xyz);
      #else
        vec3 foot = modelMatrix[3].xyz; float tall = 1.0;
      #endif
      ${sway ? `{ float up = max(transformed.y, 0.0) * tall, when = uTime * (1.1 + 0.5 * uGust) + foot.x * 0.13 + foot.z * 0.11;
        vec2 push = vec2(sin(when) + 0.4 * sin(when * 2.7 + transformed.x * 3.0), 0.6 * sin(when * 0.83 + 2.0) + 0.3 * sin(when * 3.1 + transformed.z * 3.0) ) * ${sway.toFixed(4)} * (0.5 + 1.6 * uGust) * up;
        transformed.xz += push / max(tall, 0.001); }` : ''}`);
    if (v.includes('#include <project_vertex>')) v = swap(v, '#include <project_vertex>', `#include <project_vertex>
      { vec4 wp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
      #endif
      vWorldP = (modelMatrix * wp).xyz; ${place} }`);
    if (depth) { shader.vertexShader = v; return; }
    f = swap(f, '#include <common>', `#include <common>\n varying vec3 vWorldP; uniform float uPulse; ${airGLSL} ${top}`);
    f = swap(f, '#include <color_fragment>', `#include <color_fragment>\n vec3 glow = vec3(0.0); float wet = 0.0; ${paint}`);
    f = swap(f, '#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      ${bump}
      ${snow ? `{ vec3 wn = normalize((vec4(normal, 0.0) * viewMatrix).xyz); float line = smoothstep(205.0, 330.0, vWorldP.y + 34.0 * (noise3(vWorldP * 0.05) - 0.5));
        float cover = smoothstep(0.62 - 0.25 * line, 0.82 - 0.25 * line, wn.y + 0.25 * (noise3(vWorldP * 2.3) - 0.5)) * line * ${snow.toFixed(2)};
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.90, 0.96), cover); roughnessFactor = mix(roughnessFactor, 0.7, cover); }` : ''}`);
    f = swap(f, '#include <lights_fragment_begin>', lightChunk);
    f = swap(f, '#include <opaque_fragment>', `outgoingLight += glow;
      ${through ? `{ vec3 look = normalize(vWorldP - uEye); outgoingLight += diffuseColor.rgb * uLight * mountainSun(vWorldP) * pow(max(dot(look, uSun), 0.0), 5.0) * ${through.toFixed(2)}; }` : ''}
      outgoingLight = min(hazed(outgoingLight, vWorldP), vec3(60.0));
      if (!(dot(outgoingLight, vec3(1.0)) >= 0.0)) outgoingLight = vec3(0.0);
      #include <opaque_fragment>`);
    shader.vertexShader = v; shader.fragmentShader = f;
  };
  const key = [sway, snow, head, body, place, top, paint, bump, through, depth].join('|');
  material.customProgramCacheKey = () => key;
  return material;
}
// Shadow-casting twin of a material whose vertices move.
export const shadowTwin = (options, extra = {}) => alpine(new THREE.MeshDepthMaterial(extra), { ...options, depth: true });

// ---------- Sky ----------
export function makeSky() {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 32), new THREE.ShaderMaterial({
    uniforms: shared, side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      varying vec3 vDir; uniform float uStars, uAurora, uMeteor; uniform vec3 uMoon; ${airGLSL}
      vec3 stars(vec3 d) {
        vec3 sum = vec3(0.0);
        for (int k = 0; k < 3; k++) {
          float n = 90.0 + float(k) * 95.0; vec3 p = d * n, c = floor(p); float h = hash3(c + float(k) * 17.0);
          if (h > 0.962) { vec3 o = vec3(hash3(c + 3.1), hash3(c + 5.7), hash3(c + 9.2)) * 0.6 + 0.2; float r = length(p - c - o), b = pow((h - 0.962) / 0.038, 5.0);
            sum += mix(vec3(1.0, 0.82, 0.62), vec3(0.68, 0.82, 1.0), hash3(c + 1.3)) * smoothstep(0.20 + 0.12 * b, 0.0, r) * (0.10 + 2.6 * b) * (0.8 + 0.2 * sin(uTime * (1.5 + 3.0 * h) + h * 400.0)); }
        }
        // the Milky Way
        vec3 axis = normalize(vec3(0.72, 0.42, 0.30)); float off = dot(d, axis), cloud = fbm2(vec2(atan(d.y, d.z) * 3.2, off * 7.0) + 4.0), dark = fbm2(vec2(atan(d.y, d.z) * 6.0, off * 15.0) + 11.0);
        sum += vec3(0.42, 0.46, 0.62) * exp(-off * off * 16.0) * smoothstep(0.25, 0.8, cloud) * smoothstep(0.68, 0.36, dark) * 0.16;
        return sum;
      }
      // Curtains of light: thin winding lines on layers stacked upwards, so they smear into tall folds.
      vec3 aurora(vec3 d) {
        if (d.y < 0.03) return vec3(0.0);
        vec3 sum = vec3(0.0); float jitter = hash2(gl_FragCoord.xy) ;
        for (int i = 0; i < 34; i++) {
          float h = (float(i) + jitter) / 34.0, t = (1.0 + h * 1.15) / (d.y + 0.16); vec2 p = d.xz * t * 0.62; p.y += uTime * 0.012;
          float bend = noise2(p * 0.7 + uTime * 0.02) * 2.6 + noise2(p * 2.3 - uTime * 0.035) * 0.55;
          float line = abs(sin(p.x * 0.9 + p.y * 1.35 + bend * 1.7)), sheet = smoothstep(0.20, 0.0, line) * (0.35 + 0.65 * noise2(vec2(p.x * 9.0 + bend * 3.0, p.y * 2.0 + uTime * 0.25)));
          float where = smoothstep(0.16, 0.50, noise2(p * 0.42 + 21.0 + uTime * 0.01));
          sum += mix(mix(vec3(0.10, 1.0, 0.42), vec3(0.08, 0.72, 0.78), smoothstep(0.1, 0.5, h)), vec3(0.62, 0.16, 0.85), smoothstep(0.4, 1.0, h)) * sheet * where * exp(-h * 2.6) * smoothstep(0.0, 0.06, h);
        }
        return sum * 0.105 * smoothstep(0.03, 0.22, d.y);
      }
      void main() {
        vec3 d = normalize(vDir), c = skyColor(d); float toSun = dot(d, uSun);
        // high thin clouds, lit from below when the sun is low
        if (d.y > 0.01) {
          vec2 p = d.xz / (d.y + 0.10); p += uTime * 0.0012;
          float streak = fbm2(vec2(p.x * 0.9 + p.y * 0.5, p.y * 2.6 - p.x * 0.7) + fbm2(p * 1.4) * 1.3);
          float veil = smoothstep(0.50, 0.88, streak) * smoothstep(0.02, 0.22, d.y);
          vec3 lit = uLow * 0.8 + uLight * (0.10 + 0.25 * pow(max(toSun, 0.0), 6.0)) + uGlow * 0.35;
          c = mix(c, lit, veil * 0.55 * (1.0 - uStars * 0.93));
        }
        if (uLight.r > 1.0 && uStars < 0.9) c += normalize(uLight) * smoothstep(0.99985, 0.99994, toSun) * 26.0 * smoothstep(-0.01, 0.01, uSun.y);
        if (uStars > 0.0) {
          float clear = uStars * smoothstep(-0.02, 0.16, d.y); c += stars(d) * clear;
          float m = dot(d, uMoon); c += (vec3(0.9, 0.93, 1.0) * smoothstep(0.99979, 0.99984, m) * 2.4 * (0.75 + 0.4 * noise3(d * 130.0)) + vec3(0.10, 0.14, 0.22) * pow(max(m, 0.0), 180.0)) * uStars;
        }
        if (uAurora > 0.0) c += aurora(d) * uAurora;
        if (uMeteor >= 0.0) for (int i = 0; i < 6; i++) {
          float n = float(i), t = uMeteor - n * 1.7 - 1.5 * hash2(vec2(n, 3.0));
          if (t < 0.0 || t > 1.1) continue;
          vec3 from = normalize(vec3(hash2(vec2(n, 1.0)) * 1.6 - 0.9, 0.62 + 0.25 * hash2(vec2(n, 2.0)), -1.0)), way = normalize(vec3(0.7, -0.45, 0.12)), at = normalize(from + way * t * 0.55), tail = normalize(from + way * max(t - 0.28, 0.0) * 0.55);
          vec3 line = tail - at; float s = clamp(dot(d - at, line) / max(dot(line, line), 1e-6), 0.0, 1.0);
          c += vec3(0.9, 1.0, 1.0) * smoothstep(0.0022 * (1.0 - s * 0.7), 0.0, length(d - at - line * s)) * (1.0 - s) * (1.0 - t / 1.1) * 3.0;
        }
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  sky.frustumCulled = false;
  sky.renderOrder = 10;              // after everything solid, so only the visible part is worked out
  return sky;
}

const DEG = Math.PI / 180;
// Sets sun, sky, haze and lights for a place on the route. extra: what a moment adds.
export function setDay(z, { sun, soft, renderer, shade }, extra = {}) {
  const day = dayAt(z), [up, side] = day.sun, u = shared;
  u.uSunset.value.set(Math.sin(side * DEG) * Math.cos(up * DEG), Math.sin(up * DEG), -Math.cos(side * DEG) * Math.cos(up * DEG));
  u.uSun.value.copy(day.moon > 0 ? MOON : u.uSunset.value);      // they change places while neither gives light
  u.uLight.value.fromArray(day.light);
  u.uTop.value.fromArray(day.top); u.uLow.value.fromArray(day.low); u.uGlow.value.fromArray(day.glow);
  u.uHaze.value = day.haze; u.uStars.value = day.stars; u.uAurora.value = day.aurora * (0.6 + 1.0 * (extra.aurora ?? 0));
  u.uMist.value.fromArray(along(MIST, z)); u.uFog.value.fromArray(along(FOG, z)); u.uFog.value.z *= 1 - 0.45 * (extra.clear ?? 0);
  u.uSkyLight.value.fromArray(day.sky);
  const green = u.uAurora.value;
  sun.color.setRGB(...u.uLight.value.toArray()); sun.intensity = 1;
  soft.color.setRGB(day.sky[0] + 0.004 * green, day.sky[1] + 0.05 * green, day.sky[2] + 0.02 * green); soft.groundColor.setRGB(...day.earth); soft.intensity = Math.PI * 0.55;
  renderer.toneMappingExposure = day.exposure;
  shade.update(renderer, u.uSun.value);
  return day;
}
