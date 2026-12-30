// Shape of the world: the mountains' heights, the route up, and seeded random numbers.
// The heights come from assets/terrain.bin.gz, made by tools/make-terrain.sh from route.json.
import * as THREE from 'three';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';

export const EYE = 1.75;               // camera height above the path
export const { route: ROUTE, river: RIVER, lake: LAKE, falls: FALLS } = await (await fetch('route.json')).json();
export const SUMMIT = ROUTE.at(-1);

// The two height maps. These must match make-terrain.c.
export const NEAR = 2048, FAR = 1024, NEAR_SIZE = 4096, FAR_SIZE = 24576, MIDDLE_Z = -1000;
const LOW = -100, SPAN = 1400;

let seed = 7;
export const random = () => {          // same layout on every load
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
export function withSeed(own, make) {  // runs 'make' with its own random numbers, so it doesn't shift anything else
  const before = seed;
  seed = own;
  const made = make();
  seed = before;
  return made;
}
export const between = (a, b) => a + random() * (b - a);
export const pick = list => list[Math.floor(random() * list.length)];
const simplex = new SimplexNoise({ random });
export const noise = (x, y, z = 0) => simplex.noise3d(x, y, z);
export const { clamp, lerp, smoothstep } = THREE.MathUtils;      // smoothstep(value, from, to)

// ---------- Reading the heights ----------
const packed = await (await fetch('assets/terrain.bin.gz')).arrayBuffer();
const zipped = new Uint8Array(packed, 0, 2)[0] === 0x1f;          // some servers unpack it on the way
const bytes = zipped ? await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : packed;
function heights(offset, n) {
  const stored = new Uint16Array(bytes, offset, n * n), out = new Float32Array(n * n);
  for (let y = 0, i = 0; y < n; y++) for (let x = 0, v = 0; x < n; x++, i++) { v = (v + stored[i]) & 65535; out[i] = LOW + v / 65535 * SPAN; }
  return out;
}
const near = heights(0, NEAR), far = heights(NEAR * NEAR * 2, FAR);
export const masks = new Uint8Array(bytes, (NEAR * NEAR + FAR * FAR) * 2);      // per spot: water ran, open (light) or sheltered, soil, glacier

// Smooth (cubic B-spline) height. The same sum is in heightGLSL below.
const a = new Float64Array(4), b = new Float64Array(4);
const weights = (t, w) => { const s = 1 - t; w[0] = s * s * s / 6; w[1] = (3 * t * t * t - 6 * t * t + 4) / 6; w[2] = (3 * s * s * s - 6 * s * s + 4) / 6; w[3] = t * t * t / 6; };
function sample(map, n, size, x, z) {
  let u = clamp((x / size + 0.5) * n - 0.5, 1, n - 2.001), v = clamp(((z - MIDDLE_Z) / size + 0.5) * n - 0.5, 1, n - 2.001), h = 0;
  const i = Math.floor(u), j = Math.floor(v);
  weights(u - i, a); weights(v - j, b);
  for (let y = 0; y < 4; y++) { const row = (j + y - 1) * n + i - 1; h += b[y] * (a[0] * map[row] + a[1] * map[row + 1] + a[2] * map[row + 2] + a[3] * map[row + 3]); }
  return h;
}
const isNear = (x, z) => Math.max(Math.abs(x), Math.abs(z - MIDDLE_Z)) < NEAR_SIZE / 2 - 8;
export const groundHeight = (x, z) => isNear(x, z) ? sample(near, NEAR, NEAR_SIZE, x, z) : sample(far, FAR, FAR_SIZE, x, z);
export const steepness = (x, z, d = 1.5) => Math.hypot(groundHeight(x + d, z) - groundHeight(x - d, z), groundHeight(x, z + d) - groundHeight(x, z - d)) / (2 * d);
export function groundNormal(x, z, out = new THREE.Vector3(), d = 1.5) {
  return out.set(groundHeight(x - d, z) - groundHeight(x + d, z), 2 * d, groundHeight(x, z - d) - groundHeight(x, z + d)).normalize();
}

// ---------- The same for the graphics card ----------
const plainTexture = (data, n, format, type) => { const t = new THREE.DataTexture(data, n, n, format, type); t.needsUpdate = true; return t; };
// Slopes instead of normals, because averages of slopes (for far away) stay correct.
function slopes(map, n, size) {
  const out = new Uint16Array(n * n * 2), d = 2 * size / n, half = THREE.DataUtils.toHalfFloat;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x;
    out[i * 2] = half((map[x < n - 1 ? i + 1 : i] - map[x ? i - 1 : i]) / d);
    out[i * 2 + 1] = half((map[y < n - 1 ? i + n : i] - map[y ? i - n : i]) / d);
  }
  const t = plainTexture(out, n, THREE.RGFormat, THREE.HalfFloatType);
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8;
  return t;
}
const maskTexture = plainTexture(masks, NEAR / 2, THREE.RGBAFormat, THREE.UnsignedByteType);
maskTexture.minFilter = THREE.LinearMipmapLinearFilter; maskTexture.magFilter = THREE.LinearFilter; maskTexture.generateMipmaps = true;
export const terrain = {
  uNear: { value: plainTexture(near, NEAR, THREE.RedFormat, THREE.FloatType) }, uFar: { value: plainTexture(far, FAR, THREE.RedFormat, THREE.FloatType) },
  uNearSlope: { value: slopes(near, NEAR, NEAR_SIZE) }, uFarSlope: { value: slopes(far, FAR, FAR_SIZE) }, uMasks: { value: maskTexture },
};
export const heightGLSL = /* glsl */`
  uniform highp sampler2D uNear, uFar;
  vec4 cubicW(float t) { float s = 1.0 - t; return vec4(s * s * s, 3.0 * t * t * t - 6.0 * t * t + 4.0, 3.0 * s * s * s - 6.0 * s * s + 4.0, t * t * t) / 6.0; }
  float cubicAt(highp sampler2D map, float n, float size, vec2 p) {
    vec2 c = clamp((vec2(p.x, p.y - (${MIDDLE_Z.toFixed(1)})) / size + 0.5) * n - 0.5, 1.0, n - 2.001), i = floor(c);
    vec4 a = cubicW(c.x - i.x), b = cubicW(c.y - i.y); ivec2 o = ivec2(i) - 1; float h = 0.0;
    for (int y = 0; y < 4; y++) h += b[y] * dot(a, vec4(texelFetch(map, o + ivec2(0, y), 0).r, texelFetch(map, o + ivec2(1, y), 0).r, texelFetch(map, o + ivec2(2, y), 0).r, texelFetch(map, o + ivec2(3, y), 0).r));
    return h;
  }
  bool isNear(vec2 p) { return max(abs(p.x), abs(p.y - (${MIDDLE_Z.toFixed(1)}))) < ${(NEAR_SIZE / 2 - 8).toFixed(1)}; }
  float groundHeight(vec2 p) { return isNear(p) ? cubicAt(uNear, ${NEAR}.0, ${NEAR_SIZE}.0, p) : cubicAt(uFar, ${FAR}.0, ${FAR_SIZE}.0, p); }
`;
export const slopeGLSL = /* glsl */`
  uniform sampler2D uNearSlope, uFarSlope, uMasks;
  vec2 nearUv(vec2 p) { return vec2(p.x, p.y - (${MIDDLE_Z.toFixed(1)})) / ${NEAR_SIZE}.0 + 0.5; }
  vec2 farUv(vec2 p) { return vec2(p.x, p.y - (${MIDDLE_Z.toFixed(1)})) / ${FAR_SIZE}.0 + 0.5; }
  vec2 groundSlope(vec2 p) {
    vec2 at = nearUv(p); float edge = max(abs(at.x - 0.5), abs(at.y - 0.5));
    return mix(texture2D(uNearSlope, at).rg, texture2D(uFarSlope, farUv(p)).rg, smoothstep(0.470, 0.496, edge));
  }
  vec4 groundMask(vec2 p) { vec2 at = nearUv(p); return mix(texture2D(uMasks, at), vec4(0.3, 0.5, 0.2, 0.0), smoothstep(0.45, 0.49, max(abs(at.x - 0.5), abs(at.y - 0.5)))); }
`;

// ---------- The route and the river ----------
// Rounded corners: the same Catmull-Rom curve as in make-terrain.c.
export function rounded(points, parts = 6) {
  const out = [];
  const kinds = [...points[0].keys()];
  for (let i = 0; i + 1 < points.length; i++) for (let s = 0; s < parts; s++) {
    const t = s / parts, p = [points[Math.max(i - 1, 0)], points[i], points[i + 1], points[Math.min(i + 2, points.length - 1)]];
    out.push(kinds.map(k => 0.5 * (2 * p[1][k] + (p[2][k] - p[0][k]) * t + (2 * p[0][k] - 5 * p[1][k] + 4 * p[2][k] - p[3][k]) * t * t + (3 * p[1][k] - p[0][k] - 3 * p[2][k] + p[3][k]) * t * t * t)));
  }
  out.push(points.at(-1));
  return out;
}
export const pathLine = rounded(ROUTE), riverLine = rounded(RIVER, 10);
// Height smoothed along the way, so the camera glides instead of stumbling.
const smoothed = pathLine.map((p, i) => {
  let sum = 0, share = 0;
  for (let k = -2; k <= 2; k++) { const q = pathLine[clamp(i + k, 0, pathLine.length - 1)], w = 3 - Math.abs(k); sum += Math.max(groundHeight(q[0], q[2]), q[1] - 1) * w; share += w; }
  return new THREE.Vector3(p[0], Math.max(sum / share, groundHeight(p[0], p[2])) + EYE, p[2]);
});
export const route = new THREE.CatmullRomCurve3(smoothed, false, 'centripetal');
route.arcLengthDivisions = 2000;

function beside(line, x, z) {          // distance to a line on the map, and its height there
  let best = 1e9, height = 0, wide = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const p = line[i], q = line[i + 1], dx = q[0] - p[0], dz = q[2] - p[2];
    const t = clamp(((x - p[0]) * dx + (z - p[2]) * dz) / (dx * dx + dz * dz), 0, 1), d = Math.hypot(x - p[0] - dx * t, z - p[2] - dz * t);
    if (d < best) { best = d; height = p[1] + (q[1] - p[1]) * t; wide = p[3]; }
  }
  return { d: best, height, wide };
}
export const toPath = (x, z) => beside(pathLine, x, z).d;
export const toRiver = (x, z) => { const { d, wide } = beside(riverLine, x, z); return d - wide; };      // metres from the water's edge, below 0 in the water
export const inLake = (x, z, extra = 0) => Math.hypot((x - LAKE.x) / (LAKE.rx + extra), (z - LAKE.z) / (LAKE.rz + extra)) < 1.03;
export function pathX(z) { let i = 0; while (i < pathLine.length - 2 && pathLine[i + 1][2] > z) i++; const p = pathLine[i], q = pathLine[i + 1]; return lerp(p[0], q[0], clamp((z - p[2]) / (q[2] - p[2]), 0, 1)); }
// True where a tree would stand in front of something worth seeing: [from x, from z, to x, to z, half width at the far end]
const SIGHTS = [[0, 30, 10, -235, 48], [8, -120, 30, -235, 26], [-6, -500, 62, -575, 44], [-32, -735, -40, -1010, 40], [-104, -930, 60, -800, 26], [-47, -1050, 12, -850, 62], [-47, -1056, -24, -1000, 38]];
export const blocksView = (x, z) => SIGHTS.some(([x1, z1, x2, z2, wide]) => {
  const dx = x2 - x1, dz = z2 - z1, l = Math.hypot(dx, dz), along = ((x - x1) * dx + (z - z1) * dz) / l, across = Math.abs((x - x1) * dz - (z - z1) * dx) / l;
  return along > -4 && along < l * 1.1 && across < 4 + wide * along / l;
});
