import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { between, blocksView, clamp, FALLS, groundHeight, groundNormal, inLake, LAKE, pathX, pick, random, riverLine, route, smoothstep, steepness, toPath, toRiver, withSeed } from './world.js';
import { alpine, makeSky, MountainShade, setDay, shared } from './air.js';
import { makeGround } from './ground.js';
import { makeForest, makeUndergrowth } from './plants.js';
import { makeFalls, makeLake, makeRiver } from './water.js';
import { Clouds } from './clouds.js';
import { CAVE, makeIce } from './ice.js';
import { CAMP, makeCamp } from './camp.js';
import { makeClimbers } from './climbers.js';
import { makeIbex, makeWeather } from './weather.js';
import { makeBirds, makeButterflies, makePollen, makeSnow } from './life.js';
import { chooseDetail, chooseShadows, plain, scatter } from './lod.js';
import { makeMoments } from './moments.js';
import { makeGuide, STOPS, tourAt } from './tour.js';

// ---------- Settings ----------
const TRAIL_ROCKS = 190, TRAIL_BOULDERS = 46, FOREST_ROCKS = 620, FOREST_BOULDERS = 110, RIVER_STONES = 900, SCREE = 1500, LOGS = 60, STUMPS = 46, BUTTERFLIES = 36;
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
const files = new GLTFLoader().setPath('assets/').setMeshoptDecoder(MeshoptDecoder);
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
const MODELS = ['spruce', 'fir', 'pine', 'grass-broad', 'grass-seed', 'dandelion', 'celandine', 'ursinia', 'empodium', 'heliophila', 'sorrel', 'nettle', 'dock', 'herb', 'fern', 'willow', 'periwinkle', 'heath',
  'rocks', 'stones', 'boulder2', 'boulder3', 'namaqualand_boulder_04', 'log2', 'stump2', 'roots', 'stool', 'pot', 'thermos', 'lantern', 'bush', 'bush-tall', 'bush-upright', 'bush-bright', 'branches', 'bark'];
const models = {};
// The loading screen in index.html. 'breathe' lets it draw before the next long piece of work.
const loading = window.loading, breathe = () => new Promise(done => { const t = setTimeout(done, 100); requestAnimationFrame(() => setTimeout(() => { clearTimeout(t); done(); }, 0)); });
let arrived = 0;
const counted = list => list.map(p => p.then(got => { loading(0.10 + 0.45 * ++arrived / list.length, 'Unpacking the mountain'); return got; }));
loading(0.10, 'Unpacking the mountain');
const [grass, dirt, rock, bark, scree, snowNormal, needles, screeNormal, prints] = await Promise.all(counted([
  surface('leafy_grass'), surface('forest_ground_04'), surface('cliff'), surface('tree_bark_03'), texture('scree-color.webp', true), texture('snow_02-normal.webp'), texture('needles.webp', true), texture('scree-normal.webp'), texture('snow_prints.webp'),
  ...MODELS.map(n => files.loadAsync(n + '.glb').then(g => { models[n] = g.scene; })),
]));
needles.flipY = false; needles.wrapS = needles.wrapT = THREE.ClampToEdgeWrapping; needles.needsUpdate = true;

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
loading(0.58, 'Shaping the valley'); await breathe();
const ground = makeGround({ grass, dirt, rock, scree, snowNormal, screeNormal, prints }), lake = makeLake(), river = makeRiver(), falls = makeFalls();
const stone = alpine(new THREE.MeshStandardMaterial({ color: 0x8d8a86, roughness: 0.95 }), { snow: 0.8, paint: 'diffuseColor.rgb *= 0.65 + 0.6 * noise3(vWorldP * 7.0);' });
const camp = makeCamp({ stone, models }), ice = makeIce();
scene.add(makeSky(), ground.group, lake.lake, river, falls.group, ice.group, camp.group);
// Two people at the stove and one watching the sunset, besides those out on the mountain.
const climbers = makeClimbers({ iceWall: ice.wall, camp: [{ x: CAMP.x - 0.20, z: CAMP.z + 3.92, turn: 1.32, does: 1, lift: 0.04 }, { x: CAMP.x + 1.37, z: CAMP.z + 3.82, turn: -1.2, does: 1, lift: 0.04 }, { x: CAMP.x - 3.4, z: CAMP.z - 0.6, turn: -1.9, does: 2 }] });
scene.add(climbers.group, makeWeather(), makeIbex());
loading(0.62, 'Growing the forest'); await breathe();
const forest = makeForest({ scene, renderer, bark, needles, models, drawOnce });
const undergrowth = makeUndergrowth({ scene, renderer, models, drawOnce });

// ---------- Rocks, logs and undergrowth ----------
loading(0.68, 'Scattering rocks'); await breathe();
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
    const material = mesh.material.clone();         // one rock can have several looks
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
// Rock colours pulled towards the grey of these mountains, so scans from different places belong together. moss: green on top, in the valley.
const greyed = (keep, bright, moss = 0) => ({ snow: 0.85, paint: `diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.33))) * vec3(1.03, 1.0, 0.95), diffuseColor.rgb, ${keep.toFixed(2)}) * ${bright.toFixed(2)};`,
  bump: moss ? `{ vec3 wn = normalize((vec4(normal, 0.0) * viewMatrix).xyz); float m = smoothstep(0.45, 0.85, wn.y + 0.5 * (noise3(vWorldP * 1.6) - 0.5) + 0.3 * (noise3(vWorldP * 7.0) - 0.5)) * (1.0 - smoothstep(140.0, 200.0, vWorldP.y)) * ${moss.toFixed(2)}; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.105, 0.022) * (0.55 + 0.9 * noise3(vWorldP * 23.0)), m); }` : '' });
withSeed(101, () => {
  const of = (options, ...names) => names.flatMap(n => parts(models[n], options));
  const mossy = of(greyed(0.45, 1.0, 0.85), 'rocks', 'stones'), boulders = of(greyed(0.35, 1.05, 0.8), 'boulder2', 'namaqualand_boulder_04', 'rocks'), grey = of(greyed(0.2, 1.05), 'stones', 'boulder2', 'namaqualand_boulder_04'), pebbles = of(greyed(0.35, 0.95), 'stones', 'rocks');
  // Half of everything goes near a viewpoint, where people stop and look.
  const alongPath = (from, to) => { const stops = STOPS.filter(s => s.z < from && s.z > to); return stops.length && random() < 0.5 ? clamp(pick(stops).z - 14 + between(-30, 30), to, from) : between(to, from); };
  const beside = (from, to, near, far, power = 1.7) => { const z = alongPath(from, to), x = pathX(z) + (random() < 0.5 ? -1 : 1) * (near + random() ** power * (far - near)); return [x, z]; };
  const dry = (x, z, extra = 0) => !inLake(x, z, 2 + extra) && toRiver(x, z) > 1 + extra && Math.hypot(x - FALLS.x, z - FALLS.z) > FALLS.r;
  const path = (x, z, size) => toPath(x, z) > size * 0.6 + 1.1;

  // Rocks in groups: a big one with smaller ones around it.
  const groups = (count, find, sizes) => { const list = []; for (let tries = 0; list.length < count && tries < count * 30; tries++) { const spot = find(); if (!spot) continue; const [x, z] = spot, big = sizes(); for (let k = 0; k < 5; k++) { const a = random() * 6.283, r = k ? big * between(0.5, 1.5) : 0, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, size = k ? big * between(0.16, 0.5) : big; if (path(px, pz, size) && (k === 0 || dry(px, pz))) list.push(standing(px, pz, size, { sink: 0.2 })); else if (!k) break; } } return list; };
  spread(mossy, groups(FOREST_ROCKS, () => { const [x, z] = beside(40, -985, 2.4, 48); return dry(x, z) && steepness(x, z, 3) < 1 && [x, z]; }, () => between(0.5, 1.4) + 1.6 * random() ** 4));
  spread(mossy, groups(260, () => { const a = random() * 6.283, r = between(1.04, 1.5), x = LAKE.x + Math.cos(a) * LAKE.rx * r, z = LAKE.z + Math.sin(a) * LAKE.rz * r; return dry(x, z) && steepness(x, z, 3) < 0.9 && [x, z]; }, () => between(0.6, 1.6) + 2.4 * random() ** 4));      // around the lake
  // close to the trail, where they are seen best
  spread(mossy, groups(TRAIL_ROCKS, () => { const [x, z] = beside(-120, -985, 2.2, 13); return dry(x, z) && steepness(x, z, 3) < 1 && [x, z]; }, () => between(0.9, 2.0) + 1.4 * random() ** 3));
  spread(boulders, spots(TRAIL_BOULDERS, () => { const [x, z] = beside(-150, -985, 5, 17); return dry(x, z, 2) && steepness(x, z, 3) < 1 && path(x, z, 4) && !blocksView(x, z) && [x, z]; }, (x, z) => standing(x, z, between(2.0, 4.2), { sink: 0.2 })));
  spread(boulders, spots(FOREST_BOULDERS, () => { const [x, z] = beside(-150, -985, 6, 60); return dry(x, z, 2) && steepness(x, z, 3) < 1 && path(x, z, 5) && !blocksView(x, z) && [x, z]; }, (x, z) => standing(x, z, between(2.2, 5.5), { sink: 0.2 })));
  // stones in and along the river, around the lake and the pool
  spread(pebbles, spots(RIVER_STONES, () => {
    const where = random();
    if (where < 0.26) { const a = random() * 6.283, r = between(1.02, 1.17); return [LAKE.x + Math.cos(a) * LAKE.rx * r, LAKE.z + Math.sin(a) * LAKE.rz * r]; }
    if (where < 0.42) { const a = random() * 6.283, r = FALLS.r * between(0.62, 1.02); return [FALLS.x + Math.cos(a) * r, FALLS.z + Math.sin(a) * r]; }
    const p = riverLine[Math.floor(between(0, riverLine.length - 14))], x = p[0] + (random() < 0.5 ? -1 : 1) * p[3] * (0.72 + 0.42 * random()), z = p[2] + between(-9, 9); return steepness(x, z, 3) < 0.6 && [x, z];
  }, (x, z) => { const size = between(0.3, 1.3) + 3.2 * random() ** 7; return standing(x, z, path(x, z, size) ? size : 0.3, { sink: 0.3 }); }));
  // rocks standing in the river's current
  spread(boulders, spots(42, () => { const p = riverLine[Math.floor(between(0, riverLine.length - 20))]; if (Math.hypot(p[0] - FALLS.x, p[2] - FALLS.z) < FALLS.r + 4) return null; return [p[0] + between(-0.6, 0.6) * p[3], p[2] + between(-6, 6)]; }, (x, z) => standing(x, z, between(2.2, 4.6), { sink: 0.18, lean: 0.2 })));
  // broken rock above the trees
  spread(grey, spots(SCREE, () => { const [x, z] = beside(-960, -1445, 1.8, 95, 2.1); return dry(x, z, 1) && !blocksView(x, z) && steepness(x, z) < 1.5 && [x, z]; }, (x, z) => { let size = between(0.18, 0.8) + 4.2 * random() ** 9; if (toPath(x, z) < size * 3.2 + 1.1) size = Math.min(size, 0.5); if (!path(x, z, size)) size = 0.22; return standing(x, z, size, { sink: 0.2 }); }));
  spread(grey, spots(120, () => { const [x, z] = beside(-1690, -1925, 6, 42); return steepness(x, z, 3) < 1.2 && Math.hypot(x - 5, z + 1808) > 13 && [x, z]; }, (x, z) => { const size = between(0.5, 1.6) + 2 * random() ** 4; return standing(x, z, path(x, z, size + 1) ? size : 0.25, { sink: 0.34 }); }));

  // the ridge: many small stones, thickest around larger blocks that the frost has split off
  spread(grey, groups(420, () => { const [x, z] = beside(-1130, -1440, 6.0, 46, 1.4); return !blocksView(x, z) && steepness(x, z) < 1.1 && [x, z]; }, () => between(0.35, 1.1) + 2.2 * random() ** 5));
  // rocks that stick out of the glacier's edges, and small ones the ice has carried down
  spread(grey, spots(150, () => { const [x, z] = beside(-1440, -1700, 5, 60, 1.3); return (z > CAVE.from + 14 || z < CAVE.to - 14) && steepness(x, z, 3) < 1.2 && !blocksView(x, z) && [x, z]; }, (x, z) => { const size = between(0.25, 1.1) + 3.4 * random() ** 5; return standing(x, z, path(x, z, size + 1) ? size : 0.25, { sink: 0.34 }); }));

  // fallen trees and roots
  spread(of(greyed(0.8, 0.8, 0.8), 'log2'), spots(LOGS, () => { const [x, z] = beside(-170, -960, 4.5, 34, 1); return dry(x, z, 3) && steepness(x, z) < 0.7 && !blocksView(x, z) && [x, z]; }, (x, z) => standing(x, z, between(3.5, 7), { sink: 0.03, lean: 0.95 })));
  spread(of(greyed(0.8, 0.85, 0.9), 'stump2'), spots(STUMPS, () => { const [x, z] = beside(-190, -960, 3.2, 26, 1); return dry(x, z, 2) && !blocksView(x, z) && [x, z]; }, (x, z) => standing(x, z, between(1.4, 2.4), { sink: 0.10, lean: 0.6 })));

  // The summit's own rock: weathered blocks breaking through the snow on its shoulders, crusted with rime on the windy side. All lower than the top itself.
  const rime = { snow: 1, paint: 'diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.33))), diffuseColor.rgb, 0.15) * 0.85;', bump: '{ vec3 wn = normalize((vec4(normal, 0.0) * viewMatrix).xyz); float ice = smoothstep(0.05, 0.55, dot(wn, normalize(vec3(-0.55, 0.62, 0.55))) + 0.7 * (noise3(vWorldP * vec3(3.0, 9.0, 3.0)) - 0.5) + 0.4 * (noise3(vWorldP * 14.0) - 0.5)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.90, 0.97), ice * 0.92); }' };
  const [, , sz] = [...route.getPoint(1)], top = [[9.0, -6.0, 2.4, 0.2], [11.5, -9.0, 3.0, 1.6], [7.5, -11.0, 1.7, 2.9], [-9.5, -8.0, 2.2, 4.2], [-11.5, -4.0, 1.5, 0.9], [8.8, 3.5, 1.8, 2.2], [-8.0, 5.0, 1.3, 5.1]];
  spread(of(rime, 'boulder2', 'namaqualand_boulder_04', 'stones'), top.map(([dx, dz, size, turn]) => { const x = pathX(sz) + dx, z = sz + dz; dummy.position.set(x, groundHeight(x, z) - size * 0.17, z); dummy.rotation.set(0.15 * Math.sin(turn), turn, 0.25 * Math.cos(turn * 2)); dummy.scale.set(size, size * 1.15, size); dummy.updateMatrix(); return dummy.matrix.clone(); }));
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
  for (const mirror of [lake.lake, river]) mirror.getRenderTarget().setSize(Math.ceil(innerWidth * sharpness * 0.6), Math.ceil(innerHeight * sharpness * 0.6));
  shared.uScale.value = innerHeight * sharpness;
}
addEventListener('resize', resize);
resize();

// Lowers the resolution a step at a time when the computer can't keep up, and tries raising it again
// after a good spell. Each failed try makes it wait longer, so it settles instead of flickering.
let slowTime = 0, frames = 0, goodSpell = 0, patience = 8, raised = false;
function keepSmooth(ms) {
  if (ms > 250 || fixed || ahead1 !== null) return;       // tab was in the background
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
let ahead1 = null;                                  // while loading: the part of the walk being prepared
const scrollAmount = () => ahead1 ?? clamp(scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight), 0, 1);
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
  soft.intensity *= 1 - 0.70 * inCave;
  renderer.toneMappingExposure *= 1 + 0.35 * inCave;
  bloom.strength = y > 480 ? 0.32 : 0.16;
  bloom.threshold = y > 480 ? 0.9 : 1.6;

  ground.follow(x, z);
  camera.getWorldDirection(ahead).setY(0).normalize();
  const wide = Math.cos(Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect));
  forest.follow(x, z, ahead.x, ahead.z, wide); undergrowth.follow(x, z, ahead.x, ahead.z, wide);
  river.follow(z);
  climbers.uLamps.value = Math.max(shared.uStars.value, camp.uLamp.value * 0.7); climbers.move(time);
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
  loading(0.76, 'Preparing the light'); await breathe();
  setDay(60, { sun, soft, renderer, shade });
  const hidden = [];
  scene.traverse(o => { if (!o.visible) { hidden.push(o); o.visible = true; } });
  await renderer.compileAsync(scene, camera);
  await renderer.compileAsync(nearby, camera);
  scene.traverse(o => { for (const m of [o.material].flat()) for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (m?.[key]?.image) renderer.initTexture(m[key]); });
  for (const o of hidden) o.visible = false;
}
// Walk the whole way once behind the loading screen. The graphics card then has everything ready, and nothing has to be prepared while scrolling.
for (let i = 0, STEPS = 30; i <= STEPS; i++) {
  ahead1 = progress = i / STEPS;
  frame(0);
  loading(0.80 + 0.19 * i / STEPS, 'Walking ahead'); await breathe();
}
ahead1 = null; progress = scrollAmount(); last = performance.now();
if (query.has('stats')) {                           // open the page with ?stats to measure it from the console: stats.renderer.info
  renderer.info.autoReset = false;
  window.stats = { renderer, scene, camera, forest, get sharpness() { return sharpness; } };
}
renderer.setAnimationLoop(frame);
// The first picture takes a moment, because everything in view is sent to the graphics card. Wait until it is really there.
loading(1, 'Ready');
requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => document.getElementById('loading').classList.add('done'), still ? 50 : 450)));
