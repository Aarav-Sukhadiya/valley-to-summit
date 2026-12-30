import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { between, blocksView, clamp, FALLS, groundHeight, groundNormal, inLake, LAKE, pathX, random, riverLine, route, smoothstep, steepness, toPath, toRiver, withSeed } from './world.js';
import { alpine, makeSky, MountainShade, setDay, shared } from './air.js';
import { makeGround } from './ground.js';
import { makeForest, makeMeadow } from './plants.js';
import { makeFalls, makeLake, makeRiver } from './water.js';
import { Clouds } from './clouds.js';
import { CAVE, makeIce } from './ice.js';
import { makeCamp } from './camp.js';
import { makeBirds, makeButterflies, makePollen, makeSnow } from './life.js';
import { chooseDetail, chooseShadows, plain, scatter } from './lod.js';
import { makeMoments } from './moments.js';
import { makeGuide, STOPS, tourAt } from './tour.js';

// ---------- Settings ----------
const FERNS = 3000, SHRUBS = 480, FOREST_ROCKS = 420, RIVER_STONES = 520, SCREE = 1500, LOGS = 34, STUMPS = 40, BUTTERFLIES = 36;
const FIELD_OF_VIEW = 58;

// ---------- Renderer ----------
const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;             // redrawn from frame() only when needed
document.body.append(renderer.domElement);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.25, 14000);
camera.layers.enable(1);                            // layer 1: everything too small to show in the lake's reflection

// ---------- Files ----------
const textures = new THREE.TextureLoader().setPath('assets/');
const models = new GLTFLoader().setPath('assets/').setMeshoptDecoder(MeshoptDecoder);
async function texture(name, color) {
  const t = await textures.loadAsync(name);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 12;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
async function surface(name) {
  const [map, normalMap] = await Promise.all([texture(`${name}-color.webp`, true), texture(`${name}-normal.webp`)]);
  return { map, normalMap };
}
const [grass, dirt, rock, bark, snowNormal, ...loaded] = await Promise.all([
  surface('leafy_grass'), surface('forest_ground_04'), surface('rock_face_03'), surface('tree_bark_03'), texture('snow_02-normal.webp'),
  ...['rocks', 'boulder', 'namaqualand_boulder_04', 'log', 'stump', 'fern', 'shrub'].map(n => models.loadAsync(n + '.glb').then(g => g.scene)),
]);

// ---------- Light ----------
const sun = new THREE.DirectionalLight(0xffffff, 1), soft = new THREE.HemisphereLight(0xffffff, 0x888888, 1), shade = new MountainShade();
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -46, right: 46, top: 46, bottom: -46, near: 1, far: 260 });
sun.shadow.normalBias = 0.06; sun.shadow.bias = -0.0006;
scene.add(sun, sun.target, soft);
// Pictures drawn at startup are lost if the browser resets the graphics card, so they can be drawn again.
const drawn = [], drawOnce = draw => { drawn.push(draw); draw(); };
renderer.domElement.addEventListener('webglcontextrestored', () => { drawn.forEach(draw => draw()); shade.update(renderer, shared.uSun.value, true); renderer.shadowMap.needsUpdate = true; });

// ---------- Land, water, ice ----------
const ground = makeGround({ grass, dirt, rock, snowNormal }), lake = makeLake(), falls = makeFalls();
const stone = alpine(new THREE.MeshStandardMaterial({ color: 0x8d8a86, roughness: 0.95 }), { snow: 0.8, paint: 'diffuseColor.rgb *= 0.65 + 0.6 * noise3(vWorldP * 7.0);' });
const camp = makeCamp(stone);
scene.add(makeSky(), ground.group, lake.lake, makeRiver(), falls.group, makeIce(), camp.group);
const forest = makeForest({ scene, renderer, bark, drawOnce });
makeMeadow(scene);

// ---------- Rocks, logs and undergrowth ----------
const dummy = new THREE.Object3D(), up = new THREE.Vector3(0, 1, 0), tilt = new THREE.Quaternion(), n = new THREE.Vector3();
// A place on the ground, leaning with the slope as much as 'lean'.
function standing(x, z, size, { sink = 0.1, lean = 0.6 } = {}) {
  dummy.position.set(x, groundHeight(x, z) - size * sink, z);
  dummy.quaternion.setFromAxisAngle(up, random() * 6.283);
  dummy.quaternion.premultiply(tilt.setFromUnitVectors(up, groundNormal(x, z, n).lerp(up, 1 - lean).normalize()));
  dummy.scale.setScalar(size); dummy.updateMatrix();
  return dummy.matrix.clone();
}
// Splits a model into its separate meshes, each centred on the ground, longest side = 1.
function parts(model, options) {
  const list = [];
  model.updateMatrixWorld(true);
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const geometry = plain(mesh.geometry, ['position', 'normal', 'uv']).clone(); geometry.applyMatrix4(mesh.matrixWorld); geometry.computeBoundingBox();
    const box = geometry.boundingBox, size = box.getSize(new THREE.Vector3()), s = 1 / Math.max(size.x, size.y, size.z);
    geometry.translate(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2); geometry.scale(s, s, s);
    const material = mesh.material;
    if (material.alphaTest || material.transparent) { material.side = THREE.DoubleSide; material.transparent = false; material.depthWrite = true; material.alphaTest = 0.4; material.alphaToCoverage = true; }
    material.metalness = 0; list.push({ geometry, material: alpine(material, options) });
  });
  return list;
}
function spread(kinds, places) {
  kinds.forEach(({ geometry, material }, k) => {
    const mine = places.filter((_, i) => i % kinds.length === k); if (!mine.length) return;
    const mesh = new THREE.InstancedMesh(geometry, material, mine.length); mine.forEach((m, i) => mesh.setMatrixAt(i, m));
    scatter(scene, mesh, true);
  });
}
// Tries spots until 'count' of them pass.
function spots(count, find, make) {
  const list = [];
  for (let tries = 0; list.length < count && tries < count * 40; tries++) { const spot = find(); if (spot) list.push(make(...spot)); }
  return list;
}
withSeed(101, () => {
  const [rocksModel, boulderModel, boulder2, logModel, stumpModel, fernModel, shrubModel] = loaded;
  const mossy = parts(rocksModel, { snow: 0.8, paint: 'diffuseColor.rgb *= 0.95;' });
  const grey = [...parts(boulderModel, { snow: 0.85, paint: 'diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.33))), diffuseColor.rgb, 0.3) * 1.15;' }), ...parts(boulder2, { snow: 0.85, paint: 'diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.33))), diffuseColor.rgb, 0.22) * 0.95;' })];
  const beside = (from, to, near, far, power = 1.7) => { const z = between(to, from), x = pathX(z) + (random() < 0.5 ? -1 : 1) * (near + random() ** power * (far - near)); return [x, z]; };
  const dry = (x, z, extra = 0) => !inLake(x, z, 2 + extra) && toRiver(x, z) > 5.5 + extra && Math.hypot(x - FALLS.x, z - FALLS.z) > 26;
  const path = (x, z, size) => toPath(x, z) > size * 0.6 + 1.1;

  spread(parts(fernModel, { sway: 0.05, snow: 0, through: 0.4 }), spots(FERNS, () => { const [x, z] = beside(-215, -690, 1.5, 36); return dry(x, z) && steepness(x, z) < 1 && path(x, z, 0.6) && !(blocksView(x, z) && random() < 0.6) && [x, z]; }, (x, z) => standing(x, z, between(0.6, 1.9), { sink: 0.03 })));
  spread(parts(shrubModel, { sway: 0.03, snow: 0, through: 0.35, paint: 'diffuseColor.rgb *= vec3(0.85, 0.95, 0.7);' }), spots(SHRUBS, () => { const [x, z] = beside(20, -960, 5, 60); return dry(x, z) && steepness(x, z) < 1 && !blocksView(x, z) && [x, z]; }, (x, z) => standing(x, z, between(0.8, 2.3), { sink: 0.04, lean: 0.2 })));
  spread(mossy, spots(FOREST_ROCKS, () => { const [x, z] = beside(40, -720, 2.4, 45); return dry(x, z) && steepness(x, z, 3) < 1 && [x, z]; }, (x, z) => { let size = between(0.35, 1.1) + 2.6 * random() ** 6; if (!path(x, z, size)) size = 0.3; return standing(x, z, size, { sink: 0.22 }); }));
  // stones in and along the river, and around the lake and the pool
  spread(mossy, spots(RIVER_STONES, () => {
    if (random() < 0.32) { const a = random() * 6.283, r = between(1.02, 1.17); return [LAKE.x + Math.cos(a) * LAKE.rx * r, LAKE.z + Math.sin(a) * LAKE.rz * r]; }
    if (random() < 0.22) { const a = random() * 6.283, r = FALLS.r * between(0.55, 1.05); return [FALLS.x + Math.cos(a) * r, FALLS.z + Math.sin(a) * r]; }
    const p = riverLine[Math.floor(between(0, riverLine.length - 12))], x = p[0] + between(-1, 1) * 8, z = p[2] + between(-4, 4); return steepness(x, z, 3) < 0.6 && [x, z];
  }, (x, z) => { const size = between(0.4, 1.5) + 2.4 * random() ** 7; return standing(x, z, path(x, z, size) ? size : 0.3, { sink: 0.3 }); }));
  // broken rock above the trees
  spread(grey, spots(SCREE, () => { const [x, z] = beside(-900, -1445, 1.8, 95, 2.1); return dry(x, z, 1) && !blocksView(x, z) && steepness(x, z) < 1.5 && [x, z]; }, (x, z) => { let size = between(0.18, 0.8) + 4.2 * random() ** 9; if (!path(x, z, size)) size = 0.22; return standing(x, z, size, { sink: 0.2 }); }));
  spread(grey, spots(150, () => { const [x, z] = beside(-1690, -1990, 3, 40); return steepness(x, z, 3) < 1.2 && Math.hypot(x - 1.5, z + 1809) > 6 && [x, z]; }, (x, z) => { const size = between(0.5, 1.6) + 2 * random() ** 4; return standing(x, z, path(x, z, size + 1) ? size : 0.25, { sink: 0.3 }); }));
  spread(parts(logModel, {}), spots(LOGS, () => { const [x, z] = beside(-230, -680, 4.5, 30, 1); return dry(x, z, 3) && steepness(x, z) < 0.7 && !blocksView(x, z) && [x, z]; }, (x, z) => standing(x, z, between(3.5, 6.5), { sink: 0.03, lean: 0.95 })));
  spread(parts(stumpModel, {}), spots(STUMPS, () => { const [x, z] = beside(-220, -700, 3.2, 26, 1); return dry(x, z, 2) && !blocksView(x, z) && [x, z]; }, (x, z) => standing(x, z, between(0.9, 1.7), { sink: 0.06, lean: 0.3 })));
});

// ---------- Life ----------
const birds = makeBirds(scene), snow = makeSnow(), pollen = makePollen();
makeButterflies(scene, withSeed(102, () => Array.from({ length: BUTTERFLIES }, () => { const z = between(-190, 40), x = pathX(z) + (random() < 0.5 ? -1 : 1) * between(1.5, 14); return [x, groundHeight(x, z) + 0.3, z]; })));
const moments = makeMoments({ lake, falls, camp, pollen, snow });
const nearby = new THREE.Scene();                   // drawn after the clouds, so cloud doesn't cover the flakes in front of it
nearby.add(snow.points, pollen.points);

// ---------- Picture effects ----------
const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(1, 1) });
const composer = new EffectComposer(renderer, target);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new Clouds(camera));
const over = new RenderPass(nearby, camera); over.clear = false; composer.addPass(over);
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.2, 0.7, 1.6);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const SHARPEST = Math.min(devicePixelRatio, 1.75);
let sharpness = SHARPEST;
function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 1 ? 72 : FIELD_OF_VIEW;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(sharpness); renderer.setSize(innerWidth, innerHeight);
  composer.setPixelRatio(sharpness); composer.setSize(innerWidth, innerHeight);
  lake.lake.getRenderTarget().setSize(Math.ceil(innerWidth * sharpness * 0.6), Math.ceil(innerHeight * sharpness * 0.6));
  shared.uScale.value = innerHeight * sharpness;
}
addEventListener('resize', resize);
resize();

// Lowers the resolution a step at a time when the computer can't keep up, and tries raising it again
// after a good spell. Each failed try makes it wait longer, so it settles instead of flickering.
let slowTime = 0, frames = 0, goodSpell = 0, patience = 8, raised = false;
function keepSmooth(ms) {
  if (ms > 250 || fixed) return;       // tab was in the background
  slowTime += ms;
  if (++frames < 45) return;
  const slow = slowTime / frames > 24;
  goodSpell = slowTime / frames < 18 ? goodSpell + 1 : 0;
  if (slow && sharpness > 0.6) {
    sharpness = Math.max(0.6, sharpness * 0.82);
    if (raised) patience *= 3;
    raised = false;
    resize();
  } else if (goodSpell > patience && sharpness < SHARPEST) {
    sharpness = Math.min(SHARPEST, sharpness / 0.82);
    raised = true; goodSpell = 0;
    resize();
  }
  slowTime = frames = 0;
}

// ---------- Scroll and animation ----------
const query = new URLSearchParams(location.search), fixed = query.has('sharp');      // ?sharp keeps full resolution, for taking pictures
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const scrollAmount = () => clamp(scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight), 0, 1);
const mouse = new THREE.Vector2(), glance = new THREE.Vector2(), LENGTH = route.getLength(), updateGuide = makeGuide(still);
addEventListener('pointermove', e => mouse.set(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1));
let progress = scrollAmount(), last = 0, shadowAge = 0;
const ahead = new THREE.Vector3(), sight = new THREE.Vector3(), lookAt = new THREE.Matrix4(), turned = new THREE.Quaternion(), shadowsAt = new THREE.Vector3(1e9, 0, 0);

function frame(ms) {
  if (window.stats) renderer.info.reset();
  const step = Math.min(ms - last, 100);
  keepSmooth(ms - last);
  last = ms;
  const time = still ? 0 : ms / 1000;
  progress += (scrollAmount() - progress) * (still ? 1 : 1 - Math.exp(-step / 260));

  const tour = tourAt(progress), along = tour.distance / LENGTH;
  route.getPointAt(along, camera.position);
  route.getPointAt(Math.min(1, along + 14 / LENGTH), ahead);        // look where the path is going, not at every bend
  if (along > 1 - 14 / LENGTH) ahead.lerp(sight.set(...STOPS.at(-1).look), smoothstep(along, 1 - 14 / LENGTH, 1));
  const rise = ahead.y - camera.position.y; ahead.y = camera.position.y + rise * 0.85 + 0.3;
  lookAt.lookAt(camera.position, ahead, up); camera.quaternion.setFromRotationMatrix(lookAt);
  const { look } = STOPS[tour.index];
  if (tour.hold) {
    camera.position.addScaledVector(ahead.set(1, 0, 0).applyQuaternion(camera.quaternion), (tour.through - 0.5) * 0.9 * tour.hold);     // drift sideways while pausing
    camera.position.y = Math.max(camera.position.y, groundHeight(camera.position.x, camera.position.z) + 1.4);
    lookAt.lookAt(camera.position, sight.set(...look), up); camera.quaternion.slerp(turned.setFromRotationMatrix(lookAt), tour.hold);
  }
  updateGuide(tour);
  if (!still) glance.lerp(mouse, 1 - Math.exp(-step / 400));
  camera.rotateY(-glance.x * (0.16 + tour.hold * 0.34));
  camera.rotateX(-glance.y * (0.09 + tour.hold * 0.16));
  camera.updateMatrixWorld();

  const { x, y, z } = camera.position;
  shared.uTime.value = time;
  shared.uEye.value.copy(camera.position); shared.uWalker.value.copy(camera.position);
  moments.update(tour, z, time, step / 1000, still);
  setDay(z, { sun, soft, renderer, shade }, moments.now);
  // Inside the ice hardly any light comes from the sky; the ice itself glows.
  const inCave = smoothstep(z, CAVE.to - 4, CAVE.to + 14) * (1 - smoothstep(z, CAVE.from - 14, CAVE.from + 4));
  soft.intensity *= 1 - 0.78 * inCave;
  renderer.toneMappingExposure *= 1 + 0.35 * inCave;
  bloom.strength = y > 480 ? 0.32 : 0.16;
  bloom.threshold = y > 480 ? 0.9 : 1.6;

  ground.follow(x, z);
  forest.follow(Math.round(x / 3) * 3, Math.round(z / 3) * 3);
  birds.move(time, moments.now.eagle, moments.pass, moments.flock);

  // The shadow area travels with the camera, in whole steps so shadows don't shimmer.
  camera.getWorldDirection(ahead).setY(0).normalize();
  sun.target.position.set(Math.round((x + ahead.x * 26) / 4) * 4, Math.round(y / 4) * 4, Math.round((z + ahead.z * 26) / 4) * 4);
  sun.position.copy(shared.uSun.value).multiplyScalar(130).add(sun.target.position);
  if (!shadowsAt.equals(sun.target.position)) { shadowsAt.copy(sun.target.position); chooseShadows(shadowsAt); renderer.shadowMap.needsUpdate = true; }
  else if (++shadowAge % 3 === 0) renderer.shadowMap.needsUpdate = true;      // for swaying trees

  chooseDetail(camera);
  composer.render();
}
// Prepare every shader and texture now, so nothing stutters when it first comes into view.
{
  setDay(60, { sun, soft, renderer, shade });
  const hidden = [];
  scene.traverse(o => { if (!o.visible) { hidden.push(o); o.visible = true; } });
  await renderer.compileAsync(scene, camera);
  await renderer.compileAsync(nearby, camera);
  scene.traverse(o => { for (const m of [o.material].flat()) for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (m?.[key]?.image) renderer.initTexture(m[key]); });
  for (const o of hidden) o.visible = false;
}
if (query.has('stats')) {                           // open the page with ?stats to measure it from the console: stats.renderer.info
  renderer.info.autoReset = false;
  window.stats = { renderer, scene, camera, forest, get sharpness() { return sharpness; } };
}
renderer.setAnimationLoop(frame);
// The first picture takes a moment, because everything in view is sent to the graphics card. Wait until it is really there.
requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => document.getElementById('loading').classList.add('done'), 50)));
