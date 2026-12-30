// People on the mountain, and what they leave there: rope teams, an ice climber, fixed ropes, ladders, a sledge and skis.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { alpine, shadowTwin, shared } from './air.js';
import { between, clamp, groundHeight, lerp, pathX, smoothstep, withSeed } from './world.js';

// ---------- Where they go ----------
// path: [z, metres to the right of the trail] ... They walk it to the end, turn round and come back. size: people on the rope, gap: metres between them.
const TEAMS = [
  { path: [[-1165, 5], [-1230, 6.5], [-1300, 5], [-1395, 6]], size: 2, gap: 5, speed: 0.75, start: 60, rope: false },
  { path: [[-1452, -9], [-1500, -17], [-1545, -25], [-1600, -40], [-1680, -34]], size: 4, gap: 8, speed: 0.55, start: 34, rope: true },
  { path: [[-1688, 7], [-1725, 7.5], [-1768, 8]], size: 2, gap: 7, speed: 0.32, start: 22, rope: true },
  { path: [[-1838, -6], [-1880, -5.5], [-1925, -5]], size: 3, gap: 7, speed: 0.28, start: 12, rope: true },
];
const FIXED = [[-1684, 6.2, -1776, 7.2], [-1836, -7.0, -1930, -6.0]];        // ropes fixed to the slope: from z, side, to z, side
export const WALL = { x: 17, z: -1532, size: 6.2 };                          // the block of ice someone is climbing: metres right of the trail

const JACKETS = [0xc23a16, 0x1666a8, 0xd9a21b, 0x2f7d4a, 0x8a2466, 0xd2551c, 0x137a86, 0xb8242c];

// ---------- One person ----------
// 1.75 m tall, facing +z. aBone: the part of the body that moves together. aDye: what it is made of.
const DYE = { skin: 0, jacket: 1, trousers: 2, pack: 3, black: 4, helmet: 5, metal: 6, rope: 7, wood: 8 };
function person() {
  const parts = [], v = new THREE.Vector3();
  const add = (g, bone, dye) => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k); const n = g.attributes.position.count; g.setAttribute('aBone', new THREE.BufferAttribute(new Float32Array(n).fill(bone), 1)); g.setAttribute('aDye', new THREE.BufferAttribute(new Float32Array(n).fill(DYE[dye]), 1)); parts.push(g); };
  // a limb: round, thicker at one end, from a to b
  const limb = (a, b, r1, r2, bone, dye, puff = 0) => { const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), l = from.distanceTo(to), p = [], R = 10; for (let k = 0; k <= R; k++) { const t = k / R, cap = Math.sqrt(Math.max(0, 1 - Math.max(0, Math.abs(t * 2 - 1) - 0.78) ** 2 / 0.0484)); p.push(new THREE.Vector2(Math.max(0.0005, lerp(r1, r2, t) * cap * (1 + puff * Math.abs(Math.sin(t * Math.PI * 3.5)))), t * l)); }
    const g = new THREE.LatheGeometry(p, 14); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v.set(0, 1, 0), to.clone().sub(from).normalize())); g.translate(...a); add(g, bone, dye); };
  const block = (w, h, d, x, y, z, bone, dye, round = 4) => { const g = new THREE.BoxGeometry(w, h, d, 6, 8, 6), at = g.attributes.position; for (let i = 0; i < at.count; i++) { const a = at.getX(i) / w * 2, b = at.getY(i) / h * 2, c = at.getZ(i) / d * 2, f = Math.max(Math.abs(a), Math.abs(b), Math.abs(c)) / Math.max(0.001, (Math.abs(a) ** round + Math.abs(b) ** round + Math.abs(c) ** round) ** (1 / round)); at.setXYZ(i, a * f * w / 2 + x, b * f * h / 2 + y, c * f * d / 2 + z); } g.computeVertexNormals(); add(g, bone, dye); };
  // body: a quilted jacket, harness, hood
  { const p = [[0.001, 0.84], [0.13, 0.85], [0.165, 0.92], [0.160, 1.00], [0.172, 1.08], [0.176, 1.10], [0.186, 1.18], [0.180, 1.20], [0.196, 1.29], [0.190, 1.31], [0.180, 1.38], [0.135, 1.45], [0.085, 1.49], [0.082, 1.54], [0.001, 1.55]].map(([r, y]) => new THREE.Vector2(r, y)); const g = new THREE.LatheGeometry(p, 20); g.scale(1.08, 1, 0.76); g.computeVertexNormals(); add(g, 0, 'jacket'); }
  { const g = new THREE.TorusGeometry(0.172, 0.018, 6, 22); g.rotateX(Math.PI / 2); g.scale(1.08, 1.6, 0.78); g.translate(0, 0.95, 0); add(g, 0, 'black'); }
  for (let k = 0; k < 5; k++) { const a = 0.9 + k * 0.62, g = new THREE.TorusGeometry(0.030, 0.0055, 4, 10); g.rotateY(a); g.translate(Math.cos(a) * 0.20, 0.90, Math.sin(a) * 0.15); add(g, 0, 'metal'); }
  // head: goggles, a scarf over the mouth, helmet with a lamp
  { const g = new THREE.SphereGeometry(0.102, 16, 12); g.scale(0.92, 1.15, 1); g.translate(0, 1.635, 0.012); add(g, 9, 'skin'); }
  { const g = new THREE.SphereGeometry(0.108, 16, 8, 0, Math.PI * 2, Math.PI * 0.56, Math.PI * 0.40); g.scale(0.95, 1.12, 1); g.translate(0, 1.635, 0.012); add(g, 9, 'black'); }
  { const g = new THREE.SphereGeometry(0.110, 16, 6, 0.55, Math.PI - 1.1, Math.PI * 0.40, Math.PI * 0.15); g.scale(0.95, 1.1, 1.03); g.translate(0, 1.640, 0.016); add(g, 9, 'black'); }
  { const g = new THREE.SphereGeometry(0.128, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.52); g.scale(0.92, 0.98, 1.08); g.translate(0, 1.665, 0.0); add(g, 9, 'helmet'); } block(0.045, 0.034, 0.03, 0, 1.715, 0.135, 9, 'metal');
  // rucksack with a mat, a rope and an axe on it
  block(0.31, 0.54, 0.21, 0, 1.18, -0.245, 0, 'pack'); block(0.32, 0.14, 0.24, 0, 1.49, -0.235, 0, 'pack'); block(0.20, 0.24, 0.09, 0, 1.08, -0.37, 0, 'black'); limb([-0.23, 0.88, -0.25], [0.23, 0.88, -0.25], 0.062, 0.062, 0, 'wood');
  for (let k = 0; k < 3; k++) { const g = new THREE.TorusGeometry(0.115 + 0.008 * k, 0.014, 6, 20); g.scale(1, 1.35, 1); g.rotateX(0.12); g.translate(0.01 * k, 1.36, -0.365 - 0.016 * k); add(g, 0, 'rope'); }
  for (const s of [-1, 1]) limb([s * 0.10, 1.46, -0.12], [s * 0.115, 1.10, 0.145], 0.018, 0.018, 0, 'black');
  // legs (bones 1-4) and arms (5-8)
  for (const [s, b] of [[1, 1], [-1, 3]]) { limb([s * 0.088, 0.93, 0], [s * 0.095, 0.47, 0], 0.094, 0.070, b, 'trousers'); limb([s * 0.095, 0.52, 0], [s * 0.098, 0.10, -0.01], 0.070, 0.056, b + 1, 'trousers', 0.06); limb([s * 0.098, 0.27, -0.005], [s * 0.098, 0.07, -0.005], 0.066, 0.062, b + 1, 'black'); block(0.100, 0.105, 0.30, s * 0.098, 0.052, 0.045, b + 1, 'black'); for (const z of [0.16, 0.05, -0.06]) block(0.10, 0.03, 0.012, s * 0.098, -0.012, z, b + 1, 'metal'); }
  for (const [s, b] of [[1, 5], [-1, 7]]) { limb([s * 0.205, 1.43, 0], [s * 0.255, 1.13, 0], 0.070, 0.056, b, 'jacket', 0.10); limb([s * 0.255, 1.17, 0], [s * 0.262, 0.90, 0.01], 0.056, 0.044, b + 1, 'jacket', 0.10); const g = new THREE.SphereGeometry(0.052, 10, 8); g.scale(0.8, 1.25, 1); g.translate(s * 0.264, 0.855, 0.015); add(g, b + 1, 'black'); }
  // ice axe in the left hand, held at right angles to the arm
  limb([0.268, 0.855, -0.22], [0.268, 0.855, 0.42], 0.011, 0.011, 6, 'metal'); { const g = new THREE.TorusGeometry(0.17, 0.010, 5, 12, 1.25); g.rotateY(Math.PI / 2); g.translate(0.268, 0.695, 0.40); add(g, 6, 'metal'); }
  return mergeGeometries(parts);
}
// The skeleton, in the vertex shader. aPose: what they do (0 walk, 1 sit, 2 stand, 3 climb), stride, own number, shade of the jacket.
const poses = {
  head: 'attribute float aBone, aDye; attribute vec4 aPose; attribute vec3 aJacket; varying float vDye; varying vec3 vJacket;',
  body: /* glsl */`{
    vDye = aDye; vJacket = aJacket; float does = aPose.x, s = aPose.y, own = aPose.z, side = (aBone < 2.5 || (aBone > 4.5 && aBone < 6.5)) ? 1.0 : -1.0, w = sin(s) * side, lift = max(cos(s) * side, 0.0), breath = sin(uTime * 1.5 + own * 20.0);
    float hip, knee, arm, elbow, lean, drop = 0.0, nod = 0.0;      // angles: forward is positive
    if (does < 0.5) { hip = 0.22 + 0.42 * w; knee = 0.24 + 0.80 * lift; arm = 0.35 - 0.40 * w; elbow = 0.75; lean = 0.20; drop = 0.035 + 0.02 * cos(s * 2.0); nod = 0.05; if (side > 0.0) { arm = 0.55 - 0.18 * w; elbow = 0.95; } }
    else if (does < 1.5) { hip = 1.42 + 0.06 * side; knee = 1.38; arm = 0.62 + 0.02 * breath; elbow = 1.25; lean = 0.16 + 0.012 * breath; drop = 0.47; nod = 0.16 + 0.12 * sin(uTime * 0.23 + own * 9.0); }
    else if (does < 2.5) { hip = 0.03 + 0.05 * side; knee = 0.06; arm = side > 0.0 ? 0.12 : 0.35; elbow = side > 0.0 ? 0.25 : 1.9; lean = 0.015 * breath; nod = -0.10; drop = 0.004; }
    else { hip = 1.05 + 0.40 * w; knee = 1.25 + 0.35 * w; arm = 2.45 + 0.40 * w; elbow = 0.55 - 0.35 * w; lean = -0.10; nod = -0.35; drop = 0.0; }
    vec3 q = transformed, m = vec3(0.0); vec2 c;
    #ifdef STANDARD
      m = objectNormal;      // the shadow's shader has no normals
    #endif
    #define TURN(P, Y, Z, A) { c = vec2(cos(A), sin(A)); vec2 o = P.yz - vec2(Y, Z); P.yz = vec2(Y, Z) + vec2(o.x * c.x + o.y * c.y, -o.x * c.y + o.y * c.x); }
    if (aBone > 0.5 && aBone < 4.5) {
      if (aBone == 2.0 || aBone == 4.0) { TURN(q, 0.50, 0.0, knee) TURN(m, 0.0, 0.0, knee) }
      TURN(q, 0.92, 0.0, -hip) TURN(m, 0.0, 0.0, -hip)
    } else {
      if (aBone == 6.0 || aBone == 8.0) { TURN(q, 1.15, 0.0, -elbow) TURN(m, 0.0, 0.0, -elbow) }
      if (aBone > 4.5 && aBone < 8.5) { TURN(q, 1.41, 0.0, -arm) TURN(m, 0.0, 0.0, -arm) }
      if (aBone > 8.5) { TURN(q, 1.53, 0.0, nod) TURN(m, 0.0, 0.0, nod) float look = does > 0.5 && does < 2.5 ? 0.5 * sin(uTime * 0.31 + own * 30.0) : 0.0; q.xz = mat2(cos(look), -sin(look), sin(look), cos(look)) * q.xz; }
      TURN(q, 0.92, 0.0, lean) TURN(m, 0.0, 0.0, lean)
    }
    q.y -= drop; transformed = q;
    #ifdef STANDARD
      vNormal = normalize(normalMatrix * (mat3(instanceMatrix) * m));
    #endif
  }`,
  top: 'varying float vDye; varying vec3 vJacket;',
  paint: /* glsl */`{ vec3 c = vDye < 0.5 ? vec3(0.42, 0.24, 0.16) : vDye < 1.5 ? vJacket : vDye < 2.5 ? mix(vec3(0.030, 0.034, 0.042), vJacket * 0.25, 0.35) : vDye < 3.5 ? mix(vec3(0.05, 0.10, 0.12), vJacket.zxy, 0.45) : vDye < 4.5 ? vec3(0.018) : vDye < 5.5 ? mix(vec3(0.85), vJacket.yzx * 1.4, 0.45) : vDye < 6.5 ? vec3(0.42, 0.45, 0.50) : vDye < 7.5 ? vec3(0.10, 0.30, 0.55) : vec3(0.42, 0.34, 0.10);
    diffuseColor.rgb = c * (0.82 + 0.30 * noise3(vWorldP * 19.0)); }`,
};

export function makeClimbers({ camp, iceWall }) {
  const group = new THREE.Group(), people = [], ropes = [], dummy = new THREE.Object3D();
  // Lines over the land, as points every metre. Crevasses narrow enough are crossed level; the wider ones get a ladder.
  const ladders = [];
  const teams = TEAMS.map(t => {
    const line = []; for (let i = 0; i + 1 < t.path.length; i++) { const [z1, s1] = t.path[i], [z2, s2] = t.path[i + 1], n = Math.ceil(Math.abs(z2 - z1)); for (let k = 0; k < n; k++) { const u = k / n, z = lerp(z1, z2, u), x = pathX(z) + lerp(s1, s2, smoothstep(u, 0, 1)); line.push([x, groundHeight(x, z), z]); } }
    const ground = line.map(p => p[1]), W = 6, high = ground.map((_, i) => Math.max(...ground.slice(Math.max(0, i - W), i + W + 1))), closed = high.map((_, i) => Math.min(...high.slice(Math.max(0, i - W), i + W + 1)));
    let from = -1; closed.forEach((h, i) => { const over = h - ground[i] > 0.7 && i > W && i < line.length - W; if (over) line[i][1] = h; if (over && from < 0) from = i - 1; if (!over && from >= 0) { if (i - from < 14 && i - from > 1) ladders.push([line[from], line[i]]); from = -1; } });
    const along = [0]; for (let i = 1; i < line.length; i++) along.push(along[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1], line[i][2] - line[i - 1][2]));
    const own = { ...t, line, along, long: along.at(-1), members: [] };
    for (let k = 0; k < t.size; k++) { own.members.push(people.length); people.push({ does: 0 }); if (k && t.rope) ropes.push([people.length - 2, people.length - 1]); }
    return own;
  });
  const still = (p) => { people.push(p); return people.length - 1; };
  for (const { x, z, turn, does, lift = 0 } of camp) still({ does, at: [x, groundHeight(x, z) + lift, z], turn });
  // The ice climber follows the face of the block; feel for it with rays.
  const face = []; { iceWall.updateMatrixWorld(true); const ray = new THREE.Raycaster(), box = new THREE.Box3().setFromObject(iceWall), z = (box.min.z + box.max.z) / 2; for (let y = box.min.y + 1.0; y < box.max.y - 1.6; y += 0.3) { ray.set(new THREE.Vector3(box.min.x - 5, y + 0.9, z), new THREE.Vector3(1, 0, 0)); const hit = ray.intersectObject(iceWall)[0]; if (hit) face.push([hit.point.x, y, z]); } }
  const climber = still({ does: 3, climb: true }), foot = face[0] ?? [0, 0, 0], belayer = still({ does: 2, at: [foot[0] - 2.6, groundHeight(foot[0] - 2.6, foot[2] + 0.7), foot[2] + 0.7], turn: Math.PI / 2 }); ropes.push([belayer, climber]);

  const COUNT = people.length, body = person(), mesh = new THREE.InstancedMesh(body, alpine(new THREE.MeshStandardMaterial({ roughness: 0.78 }), poses), COUNT);
  const pose = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 4), 4), jacket = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 3), 3);
  people.forEach((p, i) => { const c = new THREE.Color(JACKETS[(i * 3) % JACKETS.length]); jacket.setXYZ(i, c.r, c.g, c.b); pose.setXYZW(i, p.does, i * 1.7, (i * 0.618) % 1, 0); p.feet = [0, 0, 0]; });
  pose.setUsage(THREE.DynamicDrawUsage); body.setAttribute('aPose', pose); body.setAttribute('aJacket', jacket); mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; mesh.customDepthMaterial = shadowTwin({ head: poses.head, body: poses.body }); group.add(mesh);

  // Ropes: a tube that hangs between two points. aA, aB: the ends, with how much it hangs in aA.w.
  const cable = (pairs, color, radius) => {
    const S = 14, R = 5, p = [], ix = []; for (let i = 0; i <= S; i++) for (let k = 0; k < R; k++) { const a = k / R * 6.283; p.push(Math.cos(a), i / S, Math.sin(a)); if (i) { const n = i * R + k, m = i * R + (k + 1) % R; ix.push(n - R, n, m - R, m - R, n, m); } }
    const g = new THREE.InstancedBufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(p.map((v, i) => i % 3 === 1 ? 0 : v), 3)); g.setIndex(ix); g.instanceCount = pairs;
    const A = new THREE.InstancedBufferAttribute(new Float32Array(pairs * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(pairs * 3), 3); g.setAttribute('aA', A); g.setAttribute('aB', B);
    const m = new THREE.Mesh(g, alpine(new THREE.MeshStandardMaterial({ color, roughness: 0.8 }), { head: 'attribute vec4 aA; attribute vec3 aB;', body: `{ float t = position.y; vec3 way = normalize(aB - aA.xyz), side = normalize(cross(way, vec3(0.0, 1.0, 0.02))), above = cross(side, way); transformed = mix(aA.xyz, aB, t) + (side * position.x + above * position.z) * max(${radius.toFixed(4)}, 0.0007 * distance(uEye, aA.xyz)); transformed.y -= aA.w * 4.0 * t * (1.0 - t); }` })); m.frustumCulled = false; group.add(m);
    return { set: (i, a, b, hang) => { A.setXYZW(i, a[0], a[1], a[2], hang); B.setXYZ(i, b[0], b[1], b[2]); }, send: () => { A.needsUpdate = B.needsUpdate = true; } };
  };
  const live = cable(ropes.length, 0xd8741c, 0.007);

  // ---------- What stays put ----------
  const metal = [], wood = [], bright = [], dark = [], rod = (a, b, r, sides = 6) => { const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), l = from.distanceTo(to), g = new THREE.CylinderGeometry(r, r, l, sides); g.translate(0, l / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize())); g.translate(...a); return g; };
  const stand = (x, z, up = 0) => [x, groundHeight(x, z) + up, z];
  // fixed ropes: snow stakes every few metres, with the rope sagging between them
  const spans = []; for (const [z1, s1, z2, s2] of FIXED) { const n = Math.round(Math.abs(z2 - z1) / 7); let last = null; for (let i = 0; i <= n; i++) { const z = lerp(z1, z2, i / n), x = pathX(z) + lerp(s1, s2, i / n) + 0.4 * Math.sin(i * 2.1), low = stand(x, z, -0.2), top = stand(x + 0.05, z + 0.06, 0.62); metal.push(rod(low, top, 0.017)); const tie = [top[0], top[1] - 0.14, top[2]]; if (last) spans.push([last, tie]); last = tie; } }
  const fixed = cable(spans.length, 0x2a6fd0, 0.009); spans.forEach(([a, b], i) => fixed.set(i, a, b, 0.24)); fixed.send();
  // ladders over the crevasses, two side rails and rungs
  for (const [a, b] of ladders) { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), way = B.clone().sub(A).normalize(); A.addScaledVector(way, -0.9); B.addScaledVector(way, 0.9); const side = new THREE.Vector3().crossVectors(way, new THREE.Vector3(0, 1, 0)).normalize().multiplyScalar(0.22), up1 = new THREE.Vector3(0, 0.03, 0), l = A.distanceTo(B); for (const s of [-1, 1]) metal.push(rod(A.clone().addScaledVector(side, s).add(up1).toArray(), B.clone().addScaledVector(side, s).add(up1).toArray(), 0.026)); for (let d = 0.15; d < l; d += 0.30) { const c = A.clone().addScaledVector(way, d).add(up1); metal.push(rod(c.clone().add(side).toArray(), c.clone().sub(side).toArray(), 0.014)); } }
  // bamboo canes that mark the way over the glacier
  withSeed(301, () => { for (let z = -1448, i = 0; z > -1800; z -= 19, i++) { if (z < -1555 && z > -1645) continue; const x = pathX(z) + (i % 2 ? 1 : -1) * between(1.7, 2.3), [bx, by, bz] = stand(x, z), t = between(-0.08, 0.08); wood.push(rod([bx, by - 0.3, bz], [bx + t, by + 1.25, bz + t * 0.6], 0.010)); bright.push(rod([bx + t * 0.86, by + 1.06, bz + t * 0.5], [bx + t * 0.97, by + 1.20, bz + t * 0.58], 0.0135)); } });
  // the depot at the edge of the ice: sledge with bags, skis and axes stuck in the snow
  { const z0 = -1462, x0 = pathX(z0) + 5.2, y0 = groundHeight(x0, z0), lie = (g, x, y, z, turn = 0) => { g.rotateY(turn); g.translate(x0 + x, y0 + y, z0 + z); return g; };
    const hull = new THREE.BoxGeometry(0.62, 0.16, 1.7, 6, 2, 16), at = hull.attributes.position; for (let i = 0; i < at.count; i++) { const z = at.getZ(i), y = at.getY(i), nose = Math.max(0, z - 0.45); at.setXYZ(i, at.getX(i) * (1 - nose * 0.55) * (1 + y * 0.9), y + nose * nose * 0.55, z); } hull.computeVertexNormals(); bright.push(lie(hull, 0, 0.10, 0, 0.5).toNonIndexed());
    for (const [x, z, r, l, turn, y] of [[-0.10, -0.32, 0.17, 0.62, 0.5, 0.34], [0.14, 0.18, 0.15, 0.60, 0.62, 0.32], [0.02, -0.05, 0.14, 0.55, 2.0, 0.56]]) { const g = new THREE.CapsuleGeometry(r, l, 6, 14, 10); g.rotateX(Math.PI / 2); const q = g.attributes.position; for (let i = 0; i < q.count; i++) q.setY(i, q.getY(i) * (0.86 + 0.08 * Math.sin(q.getZ(i) * 18))); g.computeVertexNormals(); dark.push(lie(g, x, y, z, turn).toNonIndexed()); }
    for (const [x, z, lean] of [[1.35, 0.1, 0.10], [1.47, 0.16, -0.09], [1.85, -0.25, 0.07], [1.97, -0.20, -0.08]]) { const L = 1.72, g = new THREE.BoxGeometry(0.085, L, 0.014, 1, 24, 1), q = g.attributes.position; for (let i = 0; i < q.count; i++) { const v = q.getY(i) / L + 0.5, tip = Math.max(0, v - 0.86) / 0.14; q.setXYZ(i, q.getX(i) * (1 - tip * tip * 0.8), q.getY(i) + L / 2 - 0.28, q.getZ(i) + tip * tip * 0.09); } g.computeVertexNormals(); g.rotateZ(lean); bright.push(lie(g, x, groundHeight(x0 + x, z0 + z) - y0, z, 0.4).toNonIndexed()); }
    for (const [x, z] of [[0.95, 0.75], [2.35, 0.25]]) { const b = groundHeight(x0 + x, z0 + z); metal.push(rod([x0 + x, b - 0.15, z0 + z], [x0 + x + 0.05, b + 0.55, z0 + z], 0.013)); const g = new THREE.TorusGeometry(0.2, 0.012, 5, 14, 1.3); g.rotateZ(0.95); g.translate(x0 + x + 0.03, b + 0.36, z0 + z); metal.push(g); }
    for (let k = 0; k < 6; k++) { const g = new THREE.TorusGeometry(0.17 + 0.014 * (k % 3), 0.012, 6, 28); g.rotateX(Math.PI / 2 + 0.05 * Math.sin(k * 2)); bright.push(lie(g, -1.0, 0.03 + k * 0.013 + groundHeight(x0 - 1, z0 + 0.6) - y0, 0.6)); } }
  const solid = (list, material) => { if (!list.length) return; const m = new THREE.Mesh(mergeGeometries(list.map(g => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); return g; })), alpine(new THREE.MeshStandardMaterial(material), { paint: 'diffuseColor.rgb *= 0.8 + 0.35 * noise3(vWorldP * 9.0);' })); m.castShadow = m.receiveShadow = true; group.add(m); };
  solid(metal, { color: 0xaab2bb, roughness: 0.4, metalness: 0.3 }); solid(wood, { color: 0xb99a5a, roughness: 0.8 }); solid(bright, { color: 0xd8481a, roughness: 0.55 }); solid(dark, { color: 0x24485e, roughness: 0.8 });

  // ---------- Lamps ----------
  // One on every helmet: a bright point, and its light on the snow in front.
  const uLamps = { value: 0 }, spots = new THREE.BufferAttribute(new Float32Array(COUNT * 2 * 3), 3), kind = new Float32Array(COUNT * 2).map((_, i) => i < COUNT ? 0 : 1), lg = new THREE.BufferGeometry().setAttribute('position', spots).setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
  const lamps = new THREE.Points(lg, new THREE.ShaderMaterial({ uniforms: { ...shared, uLamps }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'attribute float aKind; uniform float uScale; varying float vK, vD; void main() { vK = aKind; vec4 mv = viewMatrix * vec4(position, 1.0); mv.xyz *= 0.985; vD = -mv.z; gl_Position = projectionMatrix * mv; gl_PointSize = clamp(uScale * (aKind < 0.5 ? 0.55 : 3.4) / max(vD, 0.5), aKind < 0.5 ? 5.0 : 2.0, 300.0); }',
    fragmentShader: 'uniform float uLamps; varying float vK, vD; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard; float a = vK < 0.5 ? exp(-r * r * 26.0) * 3.2 + exp(-r * 5.0) * 0.30 : pow(1.0 - r, 1.6) * 0.13; gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * a * (1.0 - r) * uLamps * smoothstep(0.8, 4.0, vD), 1.0); }' }));
  lamps.frustumCulled = false; lamps.renderOrder = 6; group.add(lamps);

  const place = (t, s) => { s = clamp(s, 0, t.long - 0.01); let a = 0, b = t.along.length - 1; while (b - a > 1) { const m = (a + b) >> 1; t.along[m] <= s ? a = m : b = m; } const u = (s - t.along[a]) / (t.along[b] - t.along[a] || 1); return [0, 1, 2].map(k => lerp(t.line[a][k], t.line[b][k], u)); };
  return { group, uLamps, ladders: ladders.length,
    move(time) {
      for (const t of teams) {
        const room = t.long - t.gap * (t.size - 1), pause = 16, round = room / t.speed + pause;
        t.members.forEach((who, k) => {
          const p = people[who], at = (time + t.start / t.speed) % (round * 2), back = at >= round, u = Math.min((back ? at - round : at) * t.speed, room), s = back ? t.long - u - t.gap * k : u + t.gap * (t.size - 1 - k);
          // on the way back the last one leads
          const spot = place(t, s), next = place(t, s + (back ? -0.7 : 0.7)), rest = room - u < 0.01; p.feet = spot; if (Math.hypot(next[0] - spot[0], next[2] - spot[2]) > 0.05) { const want = Math.atan2(next[0] - spot[0], next[2] - spot[2]); p.turn ??= want; p.turn += Math.atan2(Math.sin(want - p.turn), Math.cos(want - p.turn)) * 0.04; }
          pose.setX(who, rest ? 2 : 0); pose.setY(who, u / 0.40 * 1.9 + k * 2.2);
        });
      }
      people.forEach((p, i) => {
        if (p.climb && face.length) { const h = (0.5 - 0.5 * Math.cos(time * 0.035)) * (face.length - 1), a = Math.floor(h), b = Math.min(a + 1, face.length - 1), at = [0, 1, 2].map(k => lerp(face[a][k], face[b][k], h - a)); p.feet = [at[0] - 0.44, at[1], at[2]]; p.turn = Math.PI / 2; pose.setY(i, h * 2.6); }
        else if (p.at) p.feet = p.at;
        dummy.position.set(...p.feet); dummy.rotation.set(0, p.turn ?? 0, 0); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
        const sit = p.does === 1 ? 0.47 : 0, fx = Math.sin(p.turn ?? 0), fz = Math.cos(p.turn ?? 0), hx = p.feet[0] + fx * 0.3, hz = p.feet[2] + fz * 0.3, gx = p.feet[0] + fx * 2.4, gz = p.feet[2] + fz * 2.4;
        spots.setXYZ(i, hx, p.feet[1] + 1.70 - sit, hz); spots.setXYZ(COUNT + i, gx, p.climb || p.does ? -999 : Math.max(groundHeight(gx, gz), p.feet[1] - 1) + 0.35, gz);
      });
      ropes.forEach(([a, b], i) => { const A = people[a].feet, B = people[b].feet, up1 = people[b].climb; live.set(i, [A[0], A[1] + 0.95, A[2]], [B[0], B[1] + 0.95, B[2]], up1 ? 0.05 : Math.min(0.62, 0.35 + 0.02 * Math.hypot(A[0] - B[0], A[2] - B[2]))); });
      mesh.instanceMatrix.needsUpdate = pose.needsUpdate = spots.needsUpdate = true; live.send();
    } };
}
