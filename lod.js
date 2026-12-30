// Draws only what can be seen, and only as finely as it can be seen, the way games do:
//   - each scattered shape gets up to four versions, from full detail to a few triangles (LOD)
//   - copies outside the view, too far off or too small to notice are skipped
//   - shadows use a coarse version, and are only redrawn when something could have changed
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

// ---------- Settings ----------
const LEVELS = [1, 0.3, 0.1, 0.03];              // share of the triangles to aim for in each version
const STRAY = [0, 0.003, 0.009, 0.03];           // how far a version may stray from the true shape, as a share of its size
const SIZES = [0, 0.4, 0.14, 0.05];              // use the next version when smaller than this share of the screen height
const MOST = 14000;                              // triangles in the finest version; scans come with far more
const TOO_SMALL = 0.0045;                        // skip anything smaller than this
const SHADOW_REACH = 48;                         // metres around the shadow centre that cast shadows

await MeshoptSimplifier.ready;

// ---------- Making the simpler versions ----------
// Plain float copies of the attributes (compressed models store them in other ways).
export function plain(geometry, keep = Object.keys(geometry.attributes)) {
  const g = new THREE.BufferGeometry();
  for (const name of keep) {
    const a = geometry.attributes[name];
    if (!a) continue;
    if (!a.isInterleavedBufferAttribute && a.array instanceof Float32Array) { g.setAttribute(name, a); continue; }
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  if (geometry.index) g.setIndex(geometry.index);
  return g;
}
// Triangles that share corners again. Shapes merged from loose triangles have to be joined up before they can be simplified.
function joined(g) {
  const p = g.attributes.position, count = g.index ? g.index.count : p.count, out = new Uint32Array(count);
  if (g.index && g.attributes.uv) { for (let i = 0; i < count; i++) out[i] = g.index.getX(i); return out; }
  const seen = new Map(), same = new Uint32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const key = `${Math.round(p.getX(i) * 5000)},${Math.round(p.getY(i) * 5000)},${Math.round(p.getZ(i) * 5000)}`;
    if (!seen.has(key)) seen.set(key, i);
    same[i] = seen.get(key);
  }
  for (let i = 0; i < count; i++) out[i] = same[g.index ? g.index.getX(i) : i];
  return out;
}
// Leaves out whole loose pieces (blades, twigs) when a shape made of many can't be simplified any further.
// The biggest pieces always stay, so nothing loses its stem.
function thinned(index, vertices, share) {
  const parent = new Uint32Array(vertices).map((_, i) => i);
  const root = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let i = 0; i < index.length; i += 3) { const a = root(index[i]); parent[root(index[i + 1])] = a; parent[root(index[i + 2])] = a; }
  const order = new Map(), out = [], sizes = new Map();
  for (let i = 0; i < index.length; i += 3) sizes.set(root(index[i]), (sizes.get(root(index[i])) ?? 0) + 1);
  const average = index.length / 3 / sizes.size;
  for (let i = 0; i < index.length; i += 3) {
    const r = root(index[i]);
    if (!order.has(r)) order.set(r, order.size);
    if (sizes.get(r) > average * 2.5 || (order.get(r) * 0.618034) % 1 < share) out.push(index[i], index[i + 1], index[i + 2]);
  }
  return order.size > 8 ? new Uint32Array(out) : index;
}
const made = new WeakMap();
export function levelsOf(geometry) {
  if (made.has(geometry)) return made.get(geometry);
  const full = plain(geometry), list = [full], start = joined(full), positions = full.attributes.position.array;
  full.boundingSphere = (geometry.computeBoundingSphere(), geometry.boundingSphere);
  let index = start;
  const most = Math.min(start.length / 3, MOST);
  // Some scans are cut into so many pieces that careful simplifying gets nowhere; then a rougher way takes over.
  const fewer = (from, count, stray) => { const next = MeshoptSimplifier.simplify(from, positions, 3, count, stray)[0]; return rough && next.length > count * 1.6 ? MeshoptSimplifier.simplifySloppy(from, positions, 3, null, count, 1)[0] : next; };
  const rough = start.length / 3 > MOST * 1.3;
  if (rough) full.setIndex(new THREE.BufferAttribute(index = fewer(start, MOST * 3, 0.02), 1));
  full.userData.below = Infinity;
  for (let k = 1; k < LEVELS.length; k++) {
    const target = Math.max(8, Math.floor(most * LEVELS[k])) * 3;
    if (index.length <= target || index.length < 90) break;
    let next = fewer(index, target, STRAY[k]);
    if (k === LEVELS.length - 1 && next.length > target * 2) next = thinned(next, positions.length / 3, 0.6);
    if (next.length > index.length * 0.85 || !next.length) continue;
    const g = new THREE.BufferGeometry();
    for (const name in full.attributes) g.setAttribute(name, full.attributes[name]);      // shared, so it costs no extra memory
    g.setIndex(new THREE.BufferAttribute(index = next, 1));
    g.boundingSphere = full.boundingSphere;
    g.userData.below = SIZES[k];                 // used when smaller than this
    list.push(g);
  }
  made.set(geometry, list);
  return list;
}

// ---------- Choosing what to draw ----------
const frustum = new THREE.Frustum(), projection = new THREE.Matrix4(), ball = new THREE.Sphere(), step = new THREE.Vector3();
const sets = [];
const view = { position: new THREE.Vector3(1e9, 0, 0), direction: new THREE.Vector3(), height: 1 };

function put(mesh, slot, source, i) {
  mesh.instanceMatrix.array.set(source.instanceMatrix.array.subarray(i * 16, i * 16 + 16), slot * 16);
  if (source.instanceColor) mesh.instanceColor.array.set(source.instanceColor.array.subarray(i * 3, i * 3 + 3), slot * 3);
}
function send(mesh, count) {
  mesh.count = count;
  for (const a of [mesh.instanceMatrix, mesh.instanceColor]) {
    if (!a || !count) continue;
    a.clearUpdateRanges();
    a.addUpdateRange(0, count * a.itemSize);
    a.needsUpdate = true;
  }
}
// source: an InstancedMesh holding every copy. It is never drawn itself.
export function scatter(scene, source, shadows) {
  const levels = levelsOf(source.geometry), count = source.count, spheres = new Float32Array(count * 4), m = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    source.getMatrixAt(i, m);
    ball.copy(levels[0].boundingSphere).applyMatrix4(m);
    spheres.set([ball.center.x, ball.center.y, ball.center.z, ball.radius], i * 4);
  }
  const copy = geometry => {
    const mesh = new THREE.InstancedMesh(geometry, source.material, count);
    if (source.instanceColor) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3);
    for (const a of [mesh.instanceMatrix, mesh.instanceColor]) a?.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;                  // already done per copy
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    scene.add(mesh);
    return mesh;
  };
  const set = { source, spheres, meshes: levels.map(copy), below: levels.map(g => g.userData.below), last: new Uint8Array(count), shadow: null };
  for (const mesh of set.meshes) mesh.receiveShadow = shadows;
  if (shadows) {
    // Exists only for the shadow pass: it counts as empty when the picture itself is drawn.
    const mesh = set.shadow = copy(levels[Math.min(2, levels.length - 1)]);
    mesh.castShadow = true;
    let casting = 0;
    mesh.userData.cast = n => { casting = n; };
    mesh.onBeforeShadow = () => { mesh.count = casting; };
    mesh.onAfterShadow = mesh.onBeforeRender = () => { mesh.count = 0; };
  }
  sets.push(set);
  return set;
}
export function chooseDetail(camera) {
  const p = camera.position, look = camera.getWorldDirection(step);
  if (p.distanceToSquared(view.position) < 0.09 && look.dot(view.direction) > 0.9997 && view.height === camera.fov) return;
  view.position.copy(p); view.direction.copy(look); view.height = camera.fov;
  frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const zoom = 1 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  for (const { source, spheres, meshes, below, last } of sets) {
    const filled = [0, 0, 0, 0];
    for (let i = 0; i < source.count; i++) {
      const x = spheres[i * 4], y = spheres[i * 4 + 1], z = spheres[i * 4 + 2], r = spheres[i * 4 + 3];
      const d = Math.hypot(x - p.x, y - p.y, z - p.z), size = r * zoom / Math.max(d - r * 0.5, 0.01);
      if (size < TOO_SMALL) continue;
      ball.center.set(x, y, z);
      ball.radius = r + 0.4 + d * 0.03;          // a little extra, because this isn't redone for tiny camera moves
      if (!frustum.intersectsSphere(ball)) continue;
      let level = 0;
      while (level < meshes.length - 1 && size < below[level + 1] * (last[i] > level ? 1.12 : 1)) level++;      // the 1.12 stops flickering between two versions
      last[i] = level;
      put(meshes[level], filled[level]++, source, i);
    }
    meshes.forEach((mesh, k) => { send(mesh, filled[k]); mesh.visible = filled[k] > 0; });
  }
}
// Call when the shadow area moves.
export function chooseShadows(centre) {
  for (const { source, spheres, shadow } of sets) {
    if (!shadow) continue;
    let n = 0;
    for (let i = 0; i < source.count; i++) {
      const r = spheres[i * 4 + 3];
      if (r > 0.09 && Math.hypot(spheres[i * 4] - centre.x, spheres[i * 4 + 1] - centre.y, spheres[i * 4 + 2] - centre.z) < SHADOW_REACH + r) put(shadow, n++, source, i);
    }
    send(shadow, n);
    shadow.userData.cast(n);
    shadow.visible = n > 0;
  }
}
