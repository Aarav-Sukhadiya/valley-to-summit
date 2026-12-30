// What the mountain does by itself: snow blowing off the peaks and over the ground, and now and then an avalanche. Also the ibex on the ridge.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { airGLSL, alpine, shadowTwin, shared } from './air.js';
import { between, groundHeight, heightGLSL, lerp, pathX, random, steepness, toPath, withSeed } from './world.js';

const puffs = (count, uniforms, move, look = '', extra = {}) => {
  const seeds = new Float32Array(count * 4); for (let i = 0; i < seeds.length; i++) seeds[i] = random();
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3)).setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4)); for (const [k, v] of Object.entries(extra)) g.setAttribute(k, v);
  const points = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { ...shared, ...uniforms }, transparent: true, depthWrite: false,
    vertexShader: `attribute vec4 aSeed; ${Object.entries(extra).map(([k, v]) => `attribute vec${v.itemSize} ${k};`).join(' ')} uniform float uTime, uScale, uGust; uniform vec3 uEye; ${heightGLSL} varying float vA, vTurn; varying vec3 vP; ${Object.entries(uniforms).map(([k, u]) => Array.isArray(u.value) ? `uniform vec3 ${k}[${u.value.length}];` : `uniform float ${k};`).join(' ')}
      void main() { vec3 p = vec3(0.0); float size = 1.0; vA = 0.0; vTurn = aSeed.w * 6.283; ${move} vP = p; vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = vA > 0.001 ? min(uScale * size / max(-mv.z, 0.5), 520.0) : 0.0; if (vA <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
    fragmentShader: `varying float vA, vTurn; varying vec3 vP; ${airGLSL} void main() { vec2 o = gl_PointCoord - 0.5; o = mat2(cos(vTurn), sin(vTurn), -sin(vTurn), cos(vTurn)) * o; float r = length(o) * 2.0, wisps = mix(1.0, 0.25 + 1.5 * fbm2(o * 4.5 + vTurn * 9.0), 0.85), a = vA * smoothstep(1.0, 0.15, r) * wisps; if (a < 0.003) discard;
      vec3 look = normalize(vP - uEye); vec3 c = uSkyLight * 0.80 + uLight * mountainSun(vP) * (0.17 + 0.30 * pow(max(dot(look, uSun), 0.0), 4.0)); ${look} gl_FragColor = vec4(hazed(c, vP), a); }` }));
  points.frustumCulled = false; points.renderOrder = 4; return points;
};

export function makeWeather() {
  const group = new THREE.Group();
  withSeed(401, () => {
    // Peaks with a plume of snow behind them: the highest spots around, not too close together.
    const tops = []; for (let x = -1100; x <= 1100; x += 40) for (let z = -2650; z <= -1000; z += 40) { const h = groundHeight(x, z); if (h > 400 && Math.hypot(x, z + 1958) > 260 && [[40, 0], [-40, 0], [0, 40], [0, -40], [40, 40], [-40, -40], [40, -40], [-40, 40]].every(([a, b]) => groundHeight(x + a, z + b) < h)) tops.push([x, h, z]); }
    tops.sort((a, b) => b[1] - a[1]); const chosen = []; for (const t of tops) if (chosen.length < 14 && chosen.every(c => Math.hypot(c[0] - t[0], c[2] - t[2]) > 170)) chosen.push(t);
    // walk from there to the very top
    for (const t of chosen) for (let step = 16; step > 1; step /= 2) for (let again = 0; again < 6; again++) for (const [a, b] of [[step, 0], [-step, 0], [0, step], [0, -step]]) { const h = groundHeight(t[0] + a, t[2] + b); if (h > t[1]) { t[0] += a; t[2] += b; t[1] = h; } }
    const EACH = 60, from = new Float32Array(chosen.length * EACH * 3); chosen.forEach((t, i) => { for (let k = 0; k < EACH; k++) { const a = between(-26, 26), b = between(-26, 26); from.set([t[0] + a, Math.max(groundHeight(t[0] + a, t[2] + b), t[1] - 16), t[2] + b], (i * EACH + k) * 3); } });
    if (chosen.length) group.add(puffs(chosen.length * EACH, {}, /* glsl */`float t = fract(aSeed.x + uTime * (0.045 + 0.035 * aSeed.y)); p = aFrom + vec3(0.86, 0.02, 0.51) * t * (120.0 + 70.0 * aSeed.z) + vec3(0.0, 2.0 * t + 4.0 * sin(t * 9.0 + aSeed.y * 6.0) * t, 0.0); size = 9.0 + 46.0 * t; vA = 0.075 * smoothstep(0.0, 0.06, t) * pow(1.0 - t, 1.5) * (0.6 + 0.8 * uGust) * smoothstep(120.0, 320.0, distance(p, uEye));`, '', { aFrom: new THREE.BufferAttribute(from, 3) }));

    // Snow streaming low over the ground, around the visitor, once above the snow line.
    group.add(puffs(1500, {}, /* glsl */`if (uEye.y > 325.0) { float B = 64.0; vec2 wind = vec2(0.86, 0.51), at = aSeed.xy * B + wind * uTime * (5.0 + 4.0 * aSeed.z) * 1.0; at = uEye.xz + mod(at - uEye.xz + B * 0.5, B) - B * 0.5; float gusts = smoothstep(0.35, 0.75, sin(dot(at, vec2(0.11, -0.19)) + uTime * 0.7) * 0.5 + 0.5 * sin(dot(at, vec2(-0.05, 0.13)) - uTime * 0.43) + 0.35);
      float inCave = step(-1640.0, at.y) * step(at.y, -1558.0); p = vec3(at.x, groundHeight(at) + 0.05 + 0.55 * aSeed.w * aSeed.w, at.y); float d = distance(p, uEye); size = 0.9 + 1.5 * aSeed.z; vA = (0.055 + 0.10 * uGust) * gusts * smoothstep(2.0, 6.0, d) * smoothstep(B * 0.5, B * 0.3, d) * (1.0 - inCave) * smoothstep(325.0, 345.0, uEye.y); }`));

    // Avalanches: powder that breaks off high on a wall and rolls down it, each in its turn. Start high beside the ridge, the glacier and the camp.
    const starts = [[250, -1420], [-250, -1560], [240, -1700]].map(([sx, sz]) => { let best = null; for (let x = sx - 130; x <= sx + 130; x += 10) for (let z = sz - 130; z <= sz + 130; z += 10) { const h = groundHeight(x, z), s = steepness(x, z, 8), v = h * 0.5 + 170 * Math.min(s, 1.7); if (toPath(x, z) > 95 && (!best || v > best[3])) best = [x, h, z, v]; } return best; });
    starts.filter(Boolean).forEach(([x, , z], n) => {
      const line = []; for (let i = 0; i < 24; i++) { line.push(new THREE.Vector3(x, groundHeight(x, z) + 2, z)); let gx = groundHeight(x + 6, z) - groundHeight(x - 6, z), gz = groundHeight(x, z + 6) - groundHeight(x, z - 6), l = Math.hypot(gx, gz) || 1; if (l < 3) { gx *= 0.6; gz *= 0.6; } x -= gx / l * 11; z -= gz / l * 11; }
      group.add(puffs(420, { uLine: { value: line } }, /* glsl */`float when = mod(uTime + ${(n * 23 + 12).toFixed(1)}, 71.0), born = pow(aSeed.x, 0.8) * 17.0, t = when - born; if (t > 0.0 && t < 17.0) { float at = pow(born / 17.0, 1.25) * 22.99; int i = int(at); p = mix(uLine[i], uLine[i + 1], fract(at)); vec3 way = normalize(uLine[i + 1] - uLine[i] + 1e-3), side = normalize(cross(way, vec3(0.0, 1.0, 0.01)));
        float grown = 0.35 + 0.65 * at / 23.0, late = 1.0 - exp(-t * 0.30); p += side * (aSeed.y - 0.5) * 46.0 * grown * (0.5 + late) + way * late * 26.0 * aSeed.z + vec3(0.0, late * 30.0 * grown * aSeed.w * aSeed.w, 0.0); size = (9.0 + 34.0 * late) * (0.5 + grown); vA = 0.42 * smoothstep(0.0, 0.7, t) * pow(1.0 - t / 17.0, 1.6); }`));
    });
  });
  return group;
}

// ---------- Ibex ----------
function goat() {
  const parts = [], tube = (points, bone, dye, sides = 12) => {      // points: [x, y, z, width, height]
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(p[0], p[1], p[2]))), S = points.length * 5, p = [], ix = [], one = (t, k) => { const u = t * (points.length - 1), i = Math.min(points.length - 2, Math.floor(u)), f = u - i; return lerp(points[i][k], points[i + 1][k], f * f * (3 - 2 * f)); };
    for (let i = 0; i <= S; i++) { const t = i / S, c = curve.getPoint(t), way = curve.getTangent(t), side = new THREE.Vector3(1, 0, 0), up = new THREE.Vector3().crossVectors(way, side).normalize(), end = i === 0 || i === S ? 0.02 : 1; for (let k = 0; k < sides; k++) { const a = k / sides * 6.283, w = Math.cos(a) * one(t, 3) * end, h = Math.sin(a) * one(t, 4) * end; p.push(c.x + side.x * w + up.x * h, c.y + side.y * w + up.y * h, c.z + side.z * w + up.z * h); if (i) { const n = i * sides + k, m = i * sides + (k + 1) % sides; ix.push(n - sides, m - sides, n, m - sides, m, n); } } }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); const n = p.length / 3; g.setAttribute('aBone', new THREE.BufferAttribute(new Float32Array(n).fill(bone), 1)); g.setAttribute('aDye', new THREE.BufferAttribute(new Float32Array(n).fill(dye), 1)); parts.push(g); };
  tube([[0, 0.80, -0.56, 0.06, 0.08], [0, 0.80, -0.44, 0.16, 0.19], [0, 0.76, -0.15, 0.19, 0.21], [0, 0.75, 0.15, 0.19, 0.23], [0, 0.80, 0.36, 0.15, 0.21], [0, 0.87, 0.50, 0.08, 0.12]], 0, 0);
  tube([[0, 0.82, 0.38, 0.11, 0.17], [0, 0.97, 0.53, 0.085, 0.13], [0, 1.12, 0.64, 0.07, 0.095], [0, 1.18, 0.69, 0.065, 0.08]], 1, 0);
  tube([[0, 1.21, 0.62, 0.05, 0.06], [0, 1.20, 0.70, 0.072, 0.082], [0, 1.15, 0.82, 0.05, 0.058], [0, 1.10, 0.92, 0.036, 0.040], [0, 1.09, 0.95, 0.02, 0.02]], 1, 0);
  tube([[0, 1.08, 0.86, 0.012, 0.02], [0, 1.00, 0.85, 0.016, 0.02], [0, 0.94, 0.83, 0.003, 0.003]], 1, 1, 6);
  for (const s of [-1, 1]) { tube([[s * 0.035, 1.26, 0.68, 0.026, 0.036], [s * 0.06, 1.42, 0.62, 0.025, 0.034], [s * 0.10, 1.52, 0.46, 0.021, 0.028], [s * 0.14, 1.52, 0.28, 0.015, 0.020], [s * 0.17, 1.42, 0.14, 0.004, 0.005]], 1, 2, 8); tube([[s * 0.06, 1.22, 0.64, 0.02, 0.012], [s * 0.13, 1.23, 0.61, 0.026, 0.010], [s * 0.18, 1.21, 0.60, 0.003, 0.003]], 1, 0, 6);
    tube([[s * 0.10, 0.74, 0.36, 0.06, 0.09], [s * 0.105, 0.55, 0.37, 0.042, 0.052], [s * 0.105, 0.36, 0.36, 0.030, 0.033], [s * 0.105, 0.12, 0.36, 0.021, 0.023], [s * 0.105, 0.0, 0.38, 0.030, 0.034]], 0, 1, 8); tube([[s * 0.10, 0.80, -0.40, 0.075, 0.13], [s * 0.11, 0.58, -0.36, 0.050, 0.080], [s * 0.11, 0.38, -0.47, 0.029, 0.034], [s * 0.11, 0.13, -0.45, 0.021, 0.024], [s * 0.11, 0.0, -0.43, 0.030, 0.034]], 0, 1, 8); }
  tube([[0, 0.90, -0.54, 0.025, 0.03], [0, 0.86, -0.63, 0.03, 0.02], [0, 0.78, -0.65, 0.004, 0.004]], 0, 1, 6);
  return mergeGeometries(parts);
}
export function makeIbex() {
  const places = withSeed(402, () => { const out = []; for (const [z, side, n, wide] of [[-1118, 17, 5, 9], [-1218, -13, 6, 8], [-1338, 14, 5, 7], [-1408, -15, 3, 6]]) for (let tries = 0, made = 0; made < n && tries < 400; tries++) { const pz = z + between(-wide, wide), px = pathX(pz) + side + between(-wide, wide) * 0.9; if (toPath(px, pz) < 6.5 || steepness(px, pz, 1) > 0.95 || out.some(o => Math.hypot(o[0] - px, o[1] - pz) < 1.7)) continue; out.push([px, pz, random() * 6.283, made ? between(0.62, 0.98) : 1.08, random()]); made++; } return out; });
  const g = goat(), own = new Float32Array(places.length), dummy = new THREE.Object3D(); places.forEach((p, i) => { own[i] = p[4]; }); g.setAttribute('aOwn', new THREE.InstancedBufferAttribute(own, 1));
  const moves = { head: 'attribute float aBone, aDye, aOwn; varying float vDye; varying vec3 vBody;', body: /* glsl */`{ vDye = aDye; vBody = position; float turn = uTime * (0.07 + 0.04 * aOwn) + aOwn * 40.0, graze = smoothstep(-0.15, 0.35, sin(turn)) * (0.92 + 0.08 * sin(uTime * 4.0 + aOwn * 50.0));
      if (aBone > 0.5) { float a = graze * 1.62; vec2 o = transformed.yz - vec2(0.84, 0.42); o = vec2(o.x * cos(a) - o.y * sin(a), o.x * sin(a) + o.y * cos(a)); float reach = smoothstep(0.05, 0.4, length(o)); transformed.yz = vec2(0.84, 0.42) + o; float look = (1.0 - graze) * 0.6 * sin(uTime * 0.37 + aOwn * 60.0) * reach; vec2 h = vec2(transformed.x, transformed.z - 0.42); transformed.xz = vec2(0.0, 0.42) + mat2(cos(look), -sin(look), sin(look), cos(look)) * h; }
      else transformed.y += 0.006 * sin(uTime * 1.7 + aOwn * 30.0) * smoothstep(0.5, 0.8, position.y); }` };
  const mesh = new THREE.InstancedMesh(g, alpine(new THREE.MeshStandardMaterial({ roughness: 0.92, side: THREE.DoubleSide }), { ...moves, top: 'varying float vDye; varying vec3 vBody;', paint: 'vec3 fur = mix(vec3(0.24, 0.155, 0.085), vec3(0.40, 0.31, 0.21), smoothstep(0.72, 0.58, vBody.y)); vec3 c = vDye < 0.5 ? fur : vDye < 1.5 ? vec3(0.070, 0.045, 0.030) : vec3(0.13, 0.105, 0.08) * (0.65 + 0.6 * step(0.5, fract((vBody.z - vBody.y) * 16.0))); diffuseColor.rgb = c * (0.72 + 0.55 * noise3(vWorldP * vec3(26.0, 9.0, 26.0)));' }), places.length);
  places.forEach(([x, z, turn, size], i) => { const sx = groundHeight(x + 0.4, z) - groundHeight(x - 0.4, z), sz = groundHeight(x, z + 0.4) - groundHeight(x, z - 0.4), a = Math.atan2(sx, sz) + (turn > 3.14 ? 1.57 : -1.57) + (turn % 1 - 0.5) * 0.7; dummy.position.set(x, groundHeight(x, z) - 0.05 * size, z); dummy.rotation.y = a; dummy.scale.setScalar(size); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); });
  mesh.customDepthMaterial = shadowTwin(moves); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; return mesh;
}
