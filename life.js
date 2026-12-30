// Things that move by themselves: birds, blowing snow, pollen, butterflies.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { airGLSL, alpine, shared } from './air.js';
import { between, random, withSeed } from './world.js';

// ---------- Birds ----------
// Wings beat in the vertex shader: aWing is how far out along the wing a point is.
function birdShape({ span, chord, fingers, tail }) {
  const body = new THREE.SphereGeometry(1, 12, 9); body.scale(0.085, 0.075, 0.36);
  const p = body.attributes.position; for (let i = 0; i < p.count; i++) { const z = p.getZ(i); if (z > 0.2) { p.setX(i, p.getX(i) * 0.8); p.setY(i, p.getY(i) * 0.8 + 0.012); } }
  const flat = (points) => { const g = new THREE.BufferGeometry(), out = []; for (let i = 1; i + 1 < points.length; i++) out.push(...points[0], ...points[i], ...points[i + 1]); g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); return g; };
  const parts = [body.toNonIndexed()];
  for (const s of [-1, 1]) {
    const front = [], rear = [], STEPS = 7, x = t => 0.05 + t * span * 0.78;
    for (let i = 0; i <= STEPS; i++) { const t = i / STEPS; front.push([s * x(t), 0, 0.16 + Math.sin(t * 2.4) * 0.13 - t * t * 0.13]); rear.push([s * x(t), 0, 0.16 - chord * (1 - 0.25 * t) - 0.05 * Math.sin(t * 9)]); }
    for (let i = 0; i < STEPS; i++) parts.push(flat([front[i], front[i + 1], rear[i + 1], rear[i]]));
    for (let f = 0; f < fingers; f++) { const u = f / Math.max(1, fingers - 1), z = front[STEPS][2] + (rear[STEPS][2] - front[STEPS][2]) * u, a = 0.25 - u * 1.05, l = span * (0.24 - 0.07 * Math.abs(u - 0.3)), x0 = s * x(1); parts.push(flat([[x0, 0, z + 0.03], [x0 + s * Math.cos(a) * l, 0, z + Math.sin(a) * l], [x0, 0, z - 0.035]])); }
  }
  parts.push(flat([[-0.04, 0, -0.26], [0.04, 0, -0.26], [tail, 0, -0.62], [0, 0, -0.67], [-tail, 0, -0.62]]));
  const g = mergeGeometries(parts.map(q => { const o = new THREE.BufferGeometry().setAttribute('position', q.attributes.position); return o; }));
  const at = g.attributes.position, wing = new Float32Array(at.count); for (let i = 0; i < at.count; i++) wing[i] = Math.max(0, Math.abs(at.getX(i)) - 0.07) / span;
  g.setAttribute('aWing', new THREE.BufferAttribute(wing, 1)); g.computeVertexNormals();
  return g;
}
const beating = (uBeat) => ({
  head: `attribute float aWing; attribute float aPhase; uniform vec2 uBeat; varying float vW;`, uniforms: { uBeat }, top: 'varying float vW;',
  body: `vW = aWing; { float glide = smoothstep(0.2, 0.75, sin(uTime * 0.42 + aPhase * 6.28) * 0.5 + 0.5), beat = sin(uTime * uBeat.x + aPhase * 6.28 - aWing * 1.3) * uBeat.y * (1.0 - glide * 0.93); transformed.y += abs(position.x) * (0.16 + beat) - aWing * aWing * 0.10; transformed.x *= 1.0 - abs(beat) * 0.22; }`,
});
export function makeBirds(scene) {
  const eagles = withSeed(41, () => {
    const g = birdShape({ span: 1.1, chord: 0.30, fingers: 6, tail: 0.15 });
    const m = alpine(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 }), { ...beating({ value: new THREE.Vector2(5.2, 0.42) }), through: 0.15,
      paint: 'diffuseColor.rgb = mix(vec3(0.105, 0.062, 0.034), vec3(0.05, 0.034, 0.024), smoothstep(0.45, 0.8, vW)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.11, 0.06), smoothstep(0.35, 0.3, vW) * 0.25);' });
    return Array.from({ length: 4 }, (_, i) => { const own = g.clone(); own.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(random()), 1)); const bird = new THREE.Mesh(own, m); bird.scale.setScalar(i ? 1.5 : 1.9); bird.frustumCulled = false; scene.add(bird); return bird; });
  });
  const COUNT = 64, choughs = withSeed(42, () => {
    const g = birdShape({ span: 0.75, chord: 0.27, fingers: 4, tail: 0.11 }); g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(Float32Array.from({ length: COUNT }, random), 1));
    const mesh = new THREE.InstancedMesh(g, alpine(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.6 }), { ...beating({ value: new THREE.Vector2(11, 0.62) }), paint: 'diffuseColor.rgb = vec3(0.018, 0.018, 0.022);' }), COUNT);
    mesh.frustumCulled = false; scene.add(mesh); mesh.userData.own = Array.from({ length: COUNT }, () => [between(-1, 1), between(-1, 1), between(-1, 1), random()]);
    return mesh;
  });
  const at = new THREE.Vector3(), next = new THREE.Vector3(), dummy = new THREE.Object3D();
  const aim = (object, bank, scale) => { object.position.copy(at); object.up.set(0, 1, 0); object.lookAt(next); object.rotateZ(bank); };
  // circle: [x, y, z, radius, seconds per round]
  const HOMES = [[95, 325, -1370, 44, 26], [70, 352, -1300, 60, 34], [40, 300, -1390, 52, 30], [-30, 196, -860, 80, 44]];
  return { eagles, choughs,
    // pass(u, out): when given, the first eagle leaves its circle for a close pass; amount says how far it has.
    move(time, amount, pass, flock) {
      eagles.forEach((bird, i) => {
        const [x, y, z, r, round] = HOMES[i], way = i % 2 ? -1 : 1, spot = (t, out) => { const a = way * t / round * 6.283 + i; return out.set(x + Math.cos(a) * r, y + Math.sin(t * 0.21 + i) * 7, z + Math.sin(a) * r); };
        spot(time, at); spot(time + 0.2, next); let bank = way * 0.42;
        if (!i && amount > 0) { const p = pass(time, dummy.position); at.lerp(p, amount); next.lerp(pass(time + 0.2, dummy.position), amount); bank *= 1 - amount * 0.5; }
        aim(bird, bank);
      });
      const [fx, fy, fz, r, round] = flock;
      choughs.userData.own.forEach(([a, b, c, d], i) => {
        const spot = (t, out) => { const s = t / round * 6.283 + a * 0.55 + Math.sin(t * 0.3 + d * 6) * 0.14; return out.set(fx + Math.cos(s) * (r + b * r * 0.22), fy + c * r * 0.13 + Math.sin(t * 0.8 + d * 9) * r * 0.04 + Math.sin(s * 2) * r * 0.10, fz + Math.sin(s * 1.0) * (r * 0.8 + b * r * 0.2)); };
        spot(time, at); spot(time + 0.15, next); aim(dummy, 0.4); dummy.scale.setScalar(0.85); dummy.updateMatrix(); choughs.setMatrixAt(i, dummy.matrix);
      });
      choughs.instanceMatrix.needsUpdate = true;
    } };
}

// ---------- Small things in the air ----------
// Points in a box that travels with the camera. kind 0: snow, 1: pollen catching the sun.
function drift(count, box, size, kind) {
  const spots = new Float32Array(count * 3), more = new Float32Array(count);
  for (let i = 0; i < count; i++) { spots.set([random(), random(), random()], i * 3); more[i] = random(); }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(spots, 3)).setAttribute('aMore', new THREE.BufferAttribute(more, 1)), uAmount = { value: 0 }, uWind = { value: new THREE.Vector3() };
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { ...shared, uAmount, uWind }, transparent: true, depthWrite: false,
    vertexShader: `attribute float aMore; uniform float uTime, uScale, uAmount; uniform vec3 uEye, uWind; varying float vA; varying vec3 vP; varying float vM; void main() {
      vec3 b = vec3(${box.toFixed(1)}), p = position * b + uWind * (0.7 + 0.6 * aMore) + vec3(sin(uTime * 0.7 + aMore * 40.0), 0.6 * sin(uTime * 0.5 + aMore * 70.0), cos(uTime * 0.6 + aMore * 55.0)) * ${kind ? '0.5' : '0.35'};
      p = uEye + mod(p - uEye + b * 0.5, b) - b * 0.5; vec4 mv = viewMatrix * vec4(p, 1.0); float d = -mv.z; vP = p; vM = aMore;
      vA = step(aMore, uAmount) * smoothstep(0.4, 1.6, d) * smoothstep(${(box * 0.5).toFixed(1)}, ${(box * 0.3).toFixed(1)}, d); gl_Position = projectionMatrix * mv; gl_PointSize = vA > 0.0 ? max(uScale * ${size} * (0.5 + aMore) / d, 1.2) : 0.0; }`,
    fragmentShader: `varying float vA, vM; varying vec3 vP; ${airGLSL} void main() { float r = length(gl_PointCoord - 0.5) * 2.0, a = smoothstep(1.0, ${kind ? '0.0' : '0.35'}, r) * vA; if (a < 0.01) discard;
      vec3 look = normalize(vP - uEye); float sunny = mountainSun(vP);
      vec3 c = ${kind ? 'uLight * vec3(1.0, 0.92, 0.62) * (0.06 + 1.1 * pow(max(dot(look, uSun), 0.0), 3.0)) * sunny' : 'uSkyLight * 0.85 + uLight * 0.26 * sunny'};
      gl_FragColor = vec4(c, a * ${kind ? '0.65' : '0.8'}); }`,
  }));
  points.frustumCulled = false;
  return { points, uAmount, uWind };
}
export const makeSnow = () => withSeed(51, () => drift(9000, 34, '0.011', 0));
export const makePollen = () => withSeed(52, () => drift(2600, 30, '0.0085', 1));

// ---------- Butterflies ----------
export function makeButterflies(scene, places) {
  const COUNT = places.length, shape = new THREE.BufferGeometry(), p = [], side = [];
  for (const s of [-1, 1]) for (const [a, b, c] of [[[0, 0.05], [0.9, 0.85], [1.0, 0.1]], [[0, 0.05], [1.0, 0.1], [0.55, -0.05]], [[0, 0], [0.75, -0.1], [0.55, -0.8]], [[0, 0], [0.55, -0.8], [0.1, -0.5]]]) for (const q of [a, b, c]) { p.push(q[0] * s, 0, q[1]); side.push(s); }
  shape.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); shape.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
  shape.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => i % 3 === 1 ? 1 : 0), 3));
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', shape.attributes.position); g.setAttribute('normal', shape.attributes.normal); g.setAttribute('aSide', shape.attributes.aSide); g.instanceCount = COUNT;
  g.setAttribute('aHome', new THREE.InstancedBufferAttribute(new Float32Array(places.flat()), 3)); g.setAttribute('aOwn', new THREE.InstancedBufferAttribute(withSeed(71, () => Float32Array.from({ length: COUNT }, random)), 1));
  const mesh = new THREE.Mesh(g, alpine(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 }), {
    through: 0.6, head: 'attribute vec3 aHome; attribute float aOwn, aSide; varying float vOwn; varying vec3 vShape;', top: 'varying float vOwn; varying vec3 vShape;',
    body: `{ vOwn = aOwn; vShape = position; float t = uTime * (0.35 + 0.2 * aOwn) + aOwn * 50.0, flap = abs(sin(uTime * (9.0 + 5.0 * aOwn) + aOwn * 30.0)) * 1.25 - 0.1; vec3 v = position * 0.055; v = vec3(v.x * cos(flap), abs(v.x) * sin(flap), v.z);
      float a = sin(t * 0.9) * 3.0 + t; v.xz = mat2(cos(a), sin(a), -sin(a), cos(a)) * v.xz; transformed = aHome + v + vec3(sin(t * 1.3) * 1.6 + sin(t * 3.1) * 0.35, 0.45 + 0.4 * sin(t * 1.9) + 0.12 * sin(t * 7.0), cos(t * 1.1) * 1.6 + cos(t * 2.7) * 0.35); }`,
    paint: 'vec3 wing = vOwn < 0.4 ? vec3(0.16, 0.30, 0.85) : vOwn < 0.75 ? vec3(0.90, 0.42, 0.04) : vec3(0.90, 0.86, 0.68); diffuseColor.rgb = mix(wing, vec3(0.03), smoothstep(0.72, 0.95, length(vShape.xz)));',
  }));
  mesh.frustumCulled = false; mesh.layers.set(1); scene.add(mesh);
  return mesh;
}
