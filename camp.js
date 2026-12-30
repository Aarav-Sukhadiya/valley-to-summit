// The high camp: two tents behind a wall of snow blocks, with a place to cook and sit. Also the cairns that mark the way below it.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { alpine } from './air.js';
import { plain } from './lod.js';
import { between, groundHeight, noise, pathX, pick, random, withSeed } from './world.js';

export const CAMP = { x: 4.4, z: -1807.6 };
const LAMP = [CAMP.x + 0.35, CAMP.z + 3.2];      // the lantern on its box

export function makeCamp({ stone, models }) {
  const group = new THREE.Group(), uLamp = { value: 0 }, floorAt = (x, z) => groundHeight(x, z);
  const add = (geometry, material, cast = true) => { const m = new THREE.Mesh(geometry, material); m.castShadow = cast; m.receiveShadow = true; group.add(m); return m; };
  const cloth = (color, more = {}) => alpine(new THREE.MeshStandardMaterial({ color, roughness: 0.75, side: THREE.DoubleSide }), more);
  const rod = (a, b, r, sides = 6) => { const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), l = from.distanceTo(to), g = new THREE.CylinderGeometry(r, r, l, sides); g.translate(0, l / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize())); g.translate(...a); return g.toNonIndexed(); };

  const snowMaterial = alpine(new THREE.MeshStandardMaterial({ color: 0xd5e1f0, roughness: 0.8, side: THREE.DoubleSide }), { paint: 'diffuseColor.rgb *= 0.90 + 0.14 * noise3(vWorldP * 6.0);' });

  // ---------- A dome tent ----------
  // Four corners, two poles that cross at the top, cloth pulled tight between them, and a porch over the door.
  const HALF = 1.32, TALL = 1.36;
  // Height 0-1 up the pole and direction: a square with rounded corners that shrinks along the bend of the poles.
  const wall = (a, t) => { const corner = Math.abs(((a / (Math.PI / 2)) % 1 + 1) % 1 - 0.5) * 2, lift = Math.sin(t * Math.PI / 2), out = Math.cos(t * Math.PI / 2) ** 0.78, square = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))), sag = 1 - 0.055 * (1 - corner ** 2) * Math.sin(Math.min(1, t * 1.3) * Math.PI);
    return [Math.cos(a) * HALF * square * out * sag, lift * TALL * (1 - 0.05 * corner * (1 - t)), Math.sin(a) * HALF * square * out * sag]; };
  const frameMaterial = alpine(new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.35, metalness: 0.4 })), cordMaterial = alpine(new THREE.MeshStandardMaterial({ color: 0xd8d2b8, roughness: 0.9 }));
  const tent = (x, z, turn, main, base, door) => {
    const own = new THREE.Group(), y = floorAt(x, z) - 0.03; own.position.set(x, y, z); own.rotation.y = turn; group.add(own);
    const put = (geometry, material) => { const m = new THREE.Mesh(geometry, material); m.castShadow = m.receiveShadow = true; own.add(m); return m; };
    const N = 96, M = 28, p = [], uv = [], index = [], DOOR = 0.115;      // the door is in the +x wall, in turns either side of 0
    for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) { const a = i / N * Math.PI * 2 - Math.PI, t = j / M; p.push(...wall(a, t)); uv.push(i / N - 0.5, t); if (i && j) { const n = p.length / 3 - 1, b = n - N - 1, u = Math.abs((i - 0.5) / N - 0.5), v = (j - 0.5) / M; if (u < DOOR * (1 - (v / 0.62) ** 2.2) && v < 0.62) continue; index.push(b - 1, n - 1, b, b, n - 1, n); } }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals();
    const c = new THREE.Color(main), d = new THREE.Color(base), rgb = k => `vec3(${k.r.toFixed(3)}, ${k.g.toFixed(3)}, ${k.b.toFixed(3)})`;
    put(g, alpine(new THREE.MeshStandardMaterial({ roughness: 0.62, side: THREE.DoubleSide }), {
      head: 'varying vec2 vT;', top: 'varying vec2 vT; uniform float uLamp;', uniforms: { uLamp },
      body: 'vT = uv; transformed += normal * 0.012 * sin(uTime * 6.0 + position.x * 5.0 + position.y * 4.0) * (0.3 + uGust) * (1.0 - uv.y);',
      paint: /* glsl */`{ float seam = smoothstep(0.010, 0.004, abs(vT.y - 0.26)), sleeve = smoothstep(0.050, 0.030, abs(fract(vT.x * 4.0) - 0.5) * (1.0 - vT.y * 0.55));
        vec3 dye = mix(${rgb(c)}, ${rgb(d)}, step(vT.y, 0.26)); float folds = noise3(vec3(vT.x * 60.0, vT.y * 7.0, 2.0)); diffuseColor.rgb = dye * (0.82 + 0.30 * folds) * (1.0 - 0.45 * max(seam, sleeve));
        float lit = mix(1.15, 0.30, smoothstep(0.0, 0.95, vT.y)) * (1.0 - 0.65 * max(seam, sleeve)) * (0.8 + 0.4 * folds); glow += ${rgb(c)} * vec3(1.0, 0.66, 0.38) * lit * uLamp * ${door ? '1.05' : '0.42'} * (0.96 + 0.04 * sin(uTime * 7.0) * sin(uTime * 3.1)); }`,
    }));
    // poles, standing just outside the cloth, and lines to pegs in the snow
    const poles = [], cords = [], pegs = [];
    for (const s of [0, 1]) { const line = []; for (let k = -24; k <= 24; k++) { const t = 1 - Math.abs(k) / 24, a = Math.PI / 4 + s * Math.PI / 2 + (k < 0 ? 0 : Math.PI), [px, py, pz] = wall(a, t); line.push(new THREE.Vector3(px * 1.012, py + 0.014 + s * 0.012, pz * 1.012)); } poles.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), 60, 0.011, 6)); }
    for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2, [px, py, pz] = wall(a, 0.42), ex = Math.cos(a) * 2.75, ez = Math.sin(a) * 2.75, wx = x + ex * Math.cos(turn) + ez * Math.sin(turn), wz = z - ex * Math.sin(turn) + ez * Math.cos(turn), ey = floorAt(wx, wz) - y; cords.push(rod([px, py, pz], [ex, ey + 0.10, ez], 0.005, 4)); pegs.push(rod([ex - Math.cos(a) * 0.03, ey + 0.13, ez - Math.sin(a) * 0.03], [ex + Math.cos(a) * 0.05, ey - 0.12, ez + Math.sin(a) * 0.05], 0.011)); }
    put(mergeGeometries(poles), frameMaterial); put(mergeGeometries(pegs), frameMaterial); put(mergeGeometries(cords), cordMaterial);
    // the porch: a hoop in front of the door, cloth from the tent over it
    { const q = [], ix = [], A = 20, B = 8, hoop = []; for (let j = 0; j <= B; j++) for (let i = 0; i <= A; i++) { const v = j / B, s = i / A * 2 - 1, h = Math.sqrt(Math.max(0, 1 - Math.abs(s) ** 2.6)); const inX = wall(0, 0.05 + 0.60 * h)[0] - 0.02; q.push(THREE.MathUtils.lerp(inX, HALF + 0.72 - 0.10 * h, v), h * THREE.MathUtils.lerp(1.10, 0.92, v) - 0.03 * Math.sin(v * Math.PI) * h, s * THREE.MathUtils.lerp(0.92, 0.78, v)); if (j === B) hoop.push(new THREE.Vector3(...q.slice(-3))); if (i && j) { const n = q.length / 3 - 1, b = n - A - 1; if (door && s > -0.02 && v > 0.9) continue; ix.push(b - 1, n - 1, b, b, n - 1, n); } }
      const porch = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(q, 3)); porch.setIndex(ix); porch.computeVertexNormals(); put(porch, cloth(main, { top: 'uniform float uLamp;', uniforms: { uLamp }, paint: `diffuseColor.rgb *= 0.9 + 0.2 * noise3(vWorldP * 5.0); glow += ${rgb(c)} * vec3(1.0, 0.66, 0.38) * uLamp * ${door ? '0.45' : '0.16'};` })); put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hoop), 40, 0.011, 6), frameMaterial); }
    // floor, two mats and a sleeping bag inside
    const floor1 = new THREE.BoxGeometry(HALF * 1.98, 0.03, HALF * 1.98); floor1.translate(0, 0.03, 0); put(floor1, cloth(0x33383d));
    if (door) { const bag = (oz, color) => { const g2 = new THREE.CapsuleGeometry(0.27, 1.45, 6, 18, 14); g2.rotateZ(Math.PI / 2); const at = g2.attributes.position; for (let i = 0; i < at.count; i++) { const bx = at.getX(i); at.setXYZ(i, bx, at.getY(i) * 0.46 * (1 + 0.13 * Math.sin(bx * 21)), at.getZ(i) * (1 + 0.05 * Math.sin(bx * 21)) * (bx < 0 ? 1 + bx * 0.22 : 1)); } g2.translate(-0.05, 0.19, oz); g2.computeVertexNormals(); put(g2, cloth(color)); const mat = new THREE.BoxGeometry(1.95, 0.05, 0.58); mat.translate(-0.05, 0.07, oz); put(mat, cloth(0x4b5a3c)); }; bag(-0.42, 0x1f4a7a); bag(0.40, 0x7a2a1c); }
    // snow heaped along the bottom edge, so wind can't get under it
    { const s = [], ix = [], K = 72; for (let k = 0; k <= K; k++) { const a = k / K * Math.PI * 2, [bx, , bz] = wall(a, 0), l = Math.hypot(bx, bz), gap = Math.abs(Math.atan2(bz, bx)) < 0.62 ? 0.12 : 1, high = (0.15 + 0.07 * noise(bx * 2 + x, bz * 2)) * gap; for (const [o, h] of [[-0.06, high], [0.12, high * 0.85], [0.34, high * 0.3], [0.62, -0.06]]) s.push(bx + bx / l * o, h, bz + bz / l * o); if (k) for (let m = 0; m < 3; m++) { const n = k * 4 + m; ix.push(n - 4, n - 3, n, n, n - 3, n + 1); } }
      const g3 = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(s, 3)); g3.setIndex(ix); g3.computeVertexNormals(); put(g3, snowMaterial); }
  };
  tent(CAMP.x, CAMP.z, -0.72, 0xd9541a, 0x59636b, true);
  tent(CAMP.x + 2.9, CAMP.z - 3.1, -1.15, 0xd99a1e, 0x4c5a55, false);

  // ---------- The wall of snow blocks, on the windy side ----------
  withSeed(62, () => {
    const blocks = [], middle = [CAMP.x + 1.2, CAMP.z - 1.1];
    for (let row = 0; row < 3; row++) for (let k = 0; k < 17 - row; k++) {
      const a = -3.55 + (k + row * 0.5) * 0.150, rx = 4.9, rz = 4.9, x = middle[0] + Math.cos(a) * rx, z = middle[1] + Math.sin(a) * rz; if (row === 2 && (random() < 0.35 || k < 2 || k > 12)) continue;
      const g = mergeVertices(new THREE.BoxGeometry(0.80, 0.36, 0.36, 5, 3, 3).deleteAttribute('uv').deleteAttribute('normal')), at = g.attributes.position, o = random() * 50;
      for (let i = 0; i < at.count; i++) { const vx = at.getX(i), vy = at.getY(i), vz = at.getZ(i), f = 1 - 0.10 * (Math.abs(vx / 0.4) ** 4 * Math.abs(vy / 0.18) ** 4 + Math.abs(vz / 0.18) ** 4 * Math.abs(vy / 0.18) ** 4); at.setXYZ(i, vx * f + noise(vx * 5 + o, vy * 5, vz * 5) * 0.022, vy * f + noise(vx * 5, vy * 5 + o, vz * 5) * 0.022, vz * f + noise(vx * 5, vy * 5, vz * 5 + o) * 0.022); }
      g.rotateZ(between(-0.04, 0.04)); g.rotateY(-Math.atan2(Math.cos(a) * rz, -Math.sin(a) * rx) + between(-0.05, 0.05)); g.translate(x, floorAt(x, z) + 0.13 + row * 0.335, z); g.computeVertexNormals(); blocks.push(g);
    }
    add(mergeGeometries(blocks), snowMaterial);
  });

  // ---------- Where you cook and sit ----------
  const place = (name, x, z, size, turn = 0, lift = 0, options = {}) => { const model = models[name].clone(true), box = new THREE.Box3().setFromObject(model), tall = box.max.y - box.min.y; model.traverse(m => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; if (!m.material.userData.done) { if (m.material.transparent) { m.material.opacity = 0.25; m.material.depthWrite = false; } alpine(m.material, options); m.material.userData.done = true; } } }); const holder = new THREE.Group(); holder.add(model); holder.scale.setScalar(size / tall); holder.position.set(x, floorAt(x, z) + lift - box.min.y * size / tall, z); holder.rotation.y = turn; group.add(holder); return holder; };
  const box1 = (x, z, w, h, d, turn, color, lift = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.rotateY(turn); g.translate(x, floorAt(x, z) + h / 2 + lift, z); return add(g, cloth(color, { paint: 'diffuseColor.rgb *= 0.75 + 0.5 * noise3(vWorldP * vec3(30.0, 4.0, 30.0));' })); };
  const [lx, lz] = LAMP;
  box1(lx, lz, 0.56, 0.30, 0.38, 0.5, 0x6b4a2c, -0.03); place('lantern', lx + 0.02, lz - 0.02, 0.42, 0.7, 0.27);
  place('stool', lx - 0.55, lz + 0.72, 0.44, 0.4, -0.02); place('stool', lx + 1.02, lz + 0.62, 0.44, 2.2, -0.02);
  { // the stove: a gas can with a burner, and a pot on it
    const sx = lx + 0.24, sz = lz + 0.92, y = floorAt(sx, sz), can = new THREE.CylinderGeometry(0.065, 0.068, 0.10, 20); can.translate(sx, y + 0.05, sz); add(can, cloth(0xb03a1a));
    const burner = [rod([sx, y + 0.10, sz], [sx, y + 0.17, sz], 0.014, 8)]; for (let k = 0; k < 3; k++) { const a = k * 2.094; burner.push(rod([sx, y + 0.14, sz], [sx + Math.cos(a) * 0.075, y + 0.185, sz + Math.sin(a) * 0.075], 0.005)); } add(mergeGeometries(burner), frameMaterial);
    place('pot', sx, sz, 0.17, 0.4, 0.185); const flame = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.03, 12, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.6, 2.4), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false })); flame.position.set(sx, y + 0.178, sz); group.add(flame);
  }
  place('thermos', lx + 0.62, lz + 0.98, 0.27, 1.0, -0.02);
  { // two backpacks leaning on the snow wall, a rope, and walking poles stuck in the snow
    const pack = (x, z, turn, color) => { const parts = [], rounded = (w, h, d, dx, dy, dz) => { const g = new THREE.BoxGeometry(w, h, d, 8, 10, 6), at = g.attributes.position; for (let i = 0; i < at.count; i++) { const vx = at.getX(i) / w * 2, vy = at.getY(i) / h * 2, vz = at.getZ(i) / d * 2, l = (Math.abs(vx) ** 5 + Math.abs(vy) ** 5 + Math.abs(vz) ** 5) ** 0.2, m = Math.max(Math.abs(vx), Math.abs(vy), Math.abs(vz)), f = m / Math.max(l, 0.001) * (1 + 0.03 * Math.sin(vy * 9)); at.setXYZ(i, vx * f * w / 2 + dx, vy * f * h / 2 + dy, vz * f * d / 2 + dz); } g.computeVertexNormals(); return g; };
      parts.push(rounded(0.34, 0.60, 0.24, 0, 0.30, 0), rounded(0.36, 0.17, 0.28, 0, 0.64, 0.01), rounded(0.24, 0.28, 0.10, 0, 0.24, 0.15)); const mat = new THREE.CylinderGeometry(0.075, 0.075, 0.46, 16); mat.rotateZ(Math.PI / 2); mat.translate(0, 0.03, 0.10);
      const h = new THREE.Group(); h.position.set(x, floorAt(x, z) - 0.02, z); h.rotation.set(-0.20, turn, 0, 'YXZ'); for (const [g, col] of [[mergeGeometries(parts), color], [mat, 0x9c8a3a]]) { const m = new THREE.Mesh(g, cloth(col, { paint: 'diffuseColor.rgb *= 0.8 + 0.35 * noise3(vWorldP * 14.0);' })); m.castShadow = m.receiveShadow = true; h.add(m); } const straps = mergeGeometries([-0.10, 0.10].map(o => { const g = new THREE.BoxGeometry(0.025, 0.62, 0.012); g.translate(o, 0.36, 0.185); return g; })); h.add(new THREE.Mesh(straps, cloth(0x15181b))); group.add(h); };
    pack(CAMP.x - 1.25, CAMP.z + 1.75, 0.55, 0x1c4f57); pack(CAMP.x + 2.35, CAMP.z + 0.25, 0.9, 0x7d2319);
    const rope = []; for (let k = 0; k < 7; k++) { const g = new THREE.TorusGeometry(0.15 + 0.012 * (k % 3), 0.011, 6, 30); g.rotateX(Math.PI / 2 + 0.06 * Math.sin(k * 2)); g.translate(lx + 1.55 + 0.012 * Math.sin(k * 3), floorAt(lx + 1.55, lz + 0.1) + 0.02 + k * 0.012, lz + 0.1); rope.push(g); } add(mergeGeometries(rope), cloth(0x2f6fae));
    const sticks = []; for (const [dx, dz, t] of [[0, 0, 0.08], [0.16, 0.05, -0.05]]) { const x = CAMP.x - 1.75 + dx, z = CAMP.z + 2.0 + dz, y = floorAt(x, z); sticks.push(rod([x, y - 0.12, z], [x + t, y + 1.08, z + t * 0.4], 0.008), rod([x + t, y + 1.08, z + t * 0.4], [x + t * 1.1, y + 1.22, z + t * 0.45], 0.017)); } add(mergeGeometries(sticks), cloth(0x20242a));
  }
  // Lantern light: on the snow and on everything near it.
  const glowLight = new THREE.PointLight(0xffa040, 0, 9, 1.6); glowLight.position.set(lx, floorAt(lx, lz) + 0.62, lz); group.add(glowLight);
  const wick = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 10), new THREE.MeshBasicMaterial({ color: 0x000000 })); wick.position.set(lx + 0.02, floorAt(lx, lz) + 0.27 + 0.17, lz - 0.02); wick.scale.y = 1.7; group.add(wick);
  { const s = 24, snow = new THREE.PlaneGeometry(s, s, 60, 60); snow.rotateX(-Math.PI / 2); const at = snow.attributes.position;
    for (let i = 0; i < at.count; i++) { const x = at.getX(i) + CAMP.x, z = at.getZ(i) + CAMP.z; at.setXYZ(i, x, groundHeight(x, z) + 0.05, z); }
    const pool = new THREE.Mesh(snow, new THREE.ShaderMaterial({ uniforms: { uLamp }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40,
      vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vP; uniform float uLamp; void main() { float d = distance(vP.xz, vec2(${CAMP.x.toFixed(1)}, ${CAMP.z.toFixed(1)})), e = distance(vP.xz, vec2(${lx.toFixed(2)}, ${lz.toFixed(2)})); gl_FragColor = vec4(vec3(1.0, 0.40, 0.11) * uLamp * (0.26 / (1.0 + d * d * 0.18) + 0.30 / (1.0 + e * e * 1.1)) * smoothstep(11.0, 4.0, d), 1.0); }` }));
    group.add(pool); }

  // ---------- Cairns: flat stones piled up to mark the way above the trees ----------
  const stones = [];
  withSeed(61, () => {
    for (const z of [-1062, -1205, -1345]) {
      const x = pathX(z) + pick([-1, 1]) * between(2.2, 3), size = between(0.7, 1.0); let y = groundHeight(x, z) - 0.05 * size;
      for (let j = 0; j < 7; j++) {
        const t = j / 7, ring = size * (1 - t) * 0.34, count = j < 5 ? Math.max(1, Math.round(5 * (1 - t))) : 1; let high = 0;
        for (let k = 0; k < count; k++) {
          const g = mergeVertices(new THREE.IcosahedronGeometry(0.5, 2).deleteAttribute('normal').deleteAttribute('uv')), at = g.attributes.position, o = random() * 99;
          for (let i = 0; i < at.count; i++) { const f = 1 + noise(at.getX(i) * 1.6 + o, at.getY(i) * 1.6, at.getZ(i) * 1.6) * 0.42; at.setXYZ(i, at.getX(i) * f, at.getY(i) * f, at.getZ(i) * f); }
          const w = size * (count > 1 ? 0.46 : 0.60) * (1 - t * 0.55) * between(0.85, 1.15), h = size * between(0.13, 0.19), a = k / count * 6.283 + j * 1.3; high = Math.max(high, h);
          g.scale(w, h, w * between(0.7, 1)); g.rotateY(random() * 6.28); g.rotateZ(between(-0.1, 0.1)); g.translate(x + (count > 1 ? Math.cos(a) * ring : 0), y + h * 0.4, z + (count > 1 ? Math.sin(a) * ring : 0)); g.computeVertexNormals(); stones.push(g);
        }
        y += high * 0.72;
      }
    }
  });
  add(mergeGeometries(stones), stone);
  return { group, uLamp, light: time => { const on = uLamp.value, flicker = 0.93 + 0.07 * Math.sin(time * 9) * Math.sin(time * 3.7); glowLight.intensity = 5.5 * on * flicker; wick.material.color.setRGB(9 * on * flicker, 4.6 * on * flicker, 1.3 * on * flicker); } };
}
