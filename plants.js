// Conifers, and everything that grows under them: grasses, flowers, herbs, ferns and bushes.
// All of it from scans, drawn finely nearby and as pictures of itself further away.
import * as THREE from 'three';
import { alpine, shadowTwin, shared } from './air.js';
import { between, blocksView, clamp, groundHeight, heightGLSL, inLake, noise, random, slopeGLSL, smoothstep, steepness, toPath, toRiver, withSeed, FALLS } from './world.js';
import { groundKindGLSL } from './ground.js';
import { plain } from './lod.js';

// ---------- Settings ----------
const TREE_GAP = 4.7;                  // metres between trees where the forest is thick
// Metres over which each version of a tree dissolves into the next: full to simpler, simpler to picture. Wide, so the change can't be seen.
// For a tree of USUAL metres; taller ones change further away and small ones closer by, so that all change at the same size on the screen.
const FADE = [[28, 50], [84, 138]], USUAL = 19, LEAST = 0.4, MOST_FAR = 2.1;
const SIDES = 8;                       // each tree is pictured from this many sides
const TREE_LINE = 214;                 // height where trees give up

// ---------- The forest ----------
// Every tree has its own green: warmer or cooler, richer or paler, lighter or darker. Neighbours lean the same way, as in a real stand.
// a, b, c: 0-1, the tree's own chance. Small steps only, so that the forest keeps its palette.
const LEAN = [-0.22, -0.05, 0.30];     // spruces a little blue, pines a little yellow
function shadeOf(x, z, family, a, b, c) {
  const warm = clamp(LEAN[family] + 0.75 * noise(x * 0.021, z * 0.021, 31) + 1.3 * (a - 0.5), -1, 1), rich = clamp(0.6 * noise(x * 0.034, z * 0.034, 47) + 1.3 * (b - 0.5), -1, 1), light = 0.66 + 0.62 * c;
  const hue = warm > 0 ? [1 + 0.62 * warm, 1 + 0.20 * warm, 1 - 0.42 * warm] : [1 + 0.36 * warm, 1 + 0.05 * warm, 1 - 0.42 * warm];
  return [hue[0] * (1 - 0.17 * rich) * light, hue[1] * (1 + 0.08 * rich) * light, hue[2] * (1 - 0.28 * rich) * light];
}
// Nine trees, three of each kind. They were made from Poly Haven scans.
const KINDS = ['spruce_a', 'spruce_b', 'spruce_c', 'fir_a', 'fir_b', 'fir_c', 'pine_a', 'pine_b', 'pine_c'];
export function makeForest({ scene, renderer, bark, needles, models, drawOnce }) {
  // One unit tall, standing on the ground.
  const kinds = KINDS.map(name => {
    const model = models[name.split('_')[0]], levels = [0, 1].map(level => {
      const node = model.getObjectByName(`${name}_${level}`), out = {};
      model.updateMatrixWorld(true);
      node.traverse(m => { if (m.isMesh) out[m.material.name] = plain(m.geometry).clone().applyMatrix4(m.matrixWorld); });
      return out;
    });
    levels[0].needles.computeBoundingBox();
    const tall = levels[0].needles.boundingBox.max.y;
    for (const l of levels) for (const g of Object.values(l)) g.scale(1 / tall, 1 / tall, 1 / tall);
    return { levels, tall };
  });

  // Where trees stand.
  const trees = withSeed(55, () => {
    const list = [];
    for (let z = 330; z > -1110; z -= TREE_GAP) for (let x = -720; x < 720; x += TREE_GAP) {
      const tx = x + between(-0.48, 0.48) * TREE_GAP, tz = z + between(-0.48, 0.48) * TREE_GAP, r1 = random(), r2 = random(), r3 = random(), r4 = random(), r5 = random();
      const y = groundHeight(tx, tz), line = TREE_LINE + noise(tx * 0.008, tz * 0.008) * 26;
      if (y > line + 22) continue;
      const patch = noise(tx * 0.014, tz * 0.014, 3) * 0.6 + noise(tx * 0.05, tz * 0.05, 6) * 0.3;
      const thick = smoothstep(y, 8, 30) * (1 - smoothstep(y, line - 34, line + 22)) * clamp(0.95 + patch * 0.8, 0, 1) + 0.035 * (y < 40);
      if (r1 > thick) continue;
      const path = Math.abs(tx) < 180 ? toPath(tx, tz) : 99, near = path < 70;
      if (path < 2.4 + r2 * 2.2 || inLake(tx, tz, 6) || Math.hypot(tx - FALLS.x, tz - FALLS.z) < FALLS.r + 10 || (Math.abs(tx - 62) < 90 && toRiver(tx, tz) < 3 + r5 * 5) || blocksView(tx, tz) || steepness(tx, tz) > 1.15) continue;
      const high = smoothstep(y, line - 60, line + 16);       // smaller towards the tree line
      const young = near && r5 < 0.30;                        // saplings fill the gaps you walk past
      // pines like the lake and dry slopes, firs the deep forest, spruces everywhere
      const pines = clamp(0.20 + noise(tx * 0.011, tz * 0.011, 12) * 0.5 + 0.18 * smoothstep(y, 130, 160), 0.04, 0.6), firs = 0.24 * (1 - high) * smoothstep(y, 20, 45);
      const family = young ? 0 : r2 < pines * (1 - high) ? 2 : r2 < pines * (1 - high) + firs ? 1 : 0;
      // A wild forest has every age in it: saplings, young trees under the others, a mixed canopy, and a few old giants above it all.
      const tier = (r3 * 7.13) % 1, tall = young ? 0.9 + 4.6 * r3 ** 1.8 : tier < 0.27 ? 3 + 6 * r3 : tier < 0.52 ? 9 + 6 * r3 : tier < 0.90 ? 15 + 11 * r3 : 29 + 13 * r3;
      const size = tall * (young ? 1 : 1 - (tier < 0.9 ? 0.62 : 0.72) * high), kindOf = size < 8 ? 0 : family;
      const wide = (tier >= 0.9 && !young ? 0.72 : 0.84) + 0.36 * ((r1 / thick * 13.7) % 1);        // slender or broad
      list.push({ x: tx, y: y - 0.12, z: tz, size, wide, turn: r4 * 6.283, kind: kindOf * 3 + Math.floor(r5 * 29.99) % 3, tint: shadeOf(tx, tz, kindOf, (r1 / thick * 23.9) % 1, (r4 * 17.7) % 1, (r1 / thick * 7.3) % 1) });
    }
    return list;
  });

  const sway = 0.0045, look = { sway, snow: 0.75, through: 0.5 };
  // During a change both versions are drawn, and share the pixels between them in a fine fixed pattern. vShow: which part of the pattern is ours.
  const fades = d => FADE.map(([a, b]) => `1.0 - smoothstep(${a.toFixed(1)}, ${b.toFixed(1)}, ${d})`);
  const pattern = 'float dots = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))); if (dots < vShow.x || dots >= vShow.y) discard;';
  const scaled = size => `/ clamp(${size} / ${USUAL}.0, ${LEAST}, ${MOST_FAR})`;
  const [full, simple] = fades(`distance(uEye.xz, instanceMatrix[3].xz) ${scaled('length(instanceMatrix[1].xyz)')}`);
  const crown = at => `vCrown = mix(0.66, 1.12, fract(${at}.x * 1.37 + ${at}.z * 0.73));`;      // how thick the needles are, from the tree's place so that every version agrees
  const share = level => ({ head: 'varying vec2 vShow; varying float vCrown;', top: 'varying vec2 vShow; varying float vCrown;', body: `${crown('instanceMatrix[3]')} vShow = vec2(${level ? full : '0.0'}, ${level ? simple : full});` });
  const leafMaterial = level => alpine(new THREE.MeshStandardMaterial({ map: needles, alphaTest: 0.36, side: THREE.DoubleSide, vertexColors: true, roughness: 0.82, alphaToCoverage: true }), {
    ...look, ...share(level), bump: 'normal = normalize(vNormal);', paint: pattern + 'if (dots > smoothstep(0.9, 3.0, distance(vWorldP, uEye))) discard; diffuseColor.rgb *= 1.05; diffuseColor.a = clamp(diffuseColor.a * (1.0 + 0.045 * distance(vWorldP, uEye)), 0.0, 1.0) * vCrown;' });      // lit by the shape of the crown, not the side of each card
  const leafShadow = shadowTwin({ sway }, { map: needles, alphaTest: 0.36, side: THREE.DoubleSide });
  const woodMaterial = level => alpine(new THREE.MeshStandardMaterial({ ...bark, vertexColors: true, roughness: 0.95, color: 0xa89888 }), { sway, ...share(level), paint: pattern + 'diffuseColor.rgb *= 0.8 + 0.4 * noise3(vWorldP * 1.7); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.07, 0.02), 0.6 * smoothstep(0.45, 0.75, noise3(vWorldP * vec3(3.0, 0.8, 3.0))) * step(vWorldP.y, 150.0));' });
  const MOST = [260, 760], materials = [0, 1].map(level => ({ needles: leafMaterial(level), wood: woodMaterial(level) }));
  const near = kinds.map(({ levels }) => levels.map((geometries, level) => ['needles', 'wood'].map(name => {
    const mesh = new THREE.InstancedMesh(geometries[name], materials[level][name], MOST[level]);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MOST[level] * 3), 3);
    mesh.frustumCulled = false; mesh.receiveShadow = mesh.castShadow = true; mesh.count = 0;
    if (name === 'needles') mesh.customDepthMaterial = leafShadow;
    scene.add(mesh);
    return mesh;
  })));

  // Pictures of every kind from all sides, for the forest further away: one of the colours, one of which way the surface faces,
  // so that a picture takes the light just like the real shape it stands for.
  const N = KINDS.length, EDGE = 0.02;
  let HALF = 0; for (const { levels } of kinds) { const p = levels[1].needles.attributes.position; for (let i = 0; i < p.count; i++) HALF = Math.max(HALF, Math.hypot(p.getX(i), p.getZ(i))); }
  HALF = Math.min(HALF, 0.36) + 0.005;
  const atlas = new THREE.WebGLRenderTarget(384 * N, 512 * SIDES, { count: 2, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  atlas.textures[0].colorSpace = THREE.SRGBColorSpace; for (const t of atlas.textures) t.anisotropy = 4;
  {
    const stage = new THREE.Scene(), eye = new THREE.OrthographicCamera(-HALF * N, HALF * N, SIDES * (1 + 2 * EDGE) - EDGE, -EDGE, 0, 4);
    eye.position.set(0, 0, 2);
    const paint = (map, tone, cut) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { map: { value: map }, tone: { value: tone } },
      vertexShader: 'in vec4 color; out vec2 vAt; out vec3 vTone, vFace; void main() { vAt = uv; vTone = color.rgb; vFace = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D map; uniform vec3 tone; in vec2 vAt; in vec3 vTone, vFace; layout(location = 0) out vec4 oColour; layout(location = 1) out vec4 oFace;
        void main() { vec4 c = texture(map, vAt); ${cut ? 'if (c.a < 0.065) discard;' : ''} oColour = vec4(c.rgb * vTone * tone, 1.0); oFace = vec4(normalize(vFace) * 0.5 + 0.5, 1.0); }` });
    const leaf = paint(needles, new THREE.Color(1.05, 1.05, 1.05), true), wood = paint(bark.map, new THREE.Color(0xa89888).multiplyScalar(0.7), false);
    kinds.forEach(({ levels }, k) => { for (let side = 0; side < SIDES; side++) for (const mesh of [new THREE.Mesh(levels[1].needles, leaf), new THREE.Mesh(levels[1].wood, wood)]) {
      mesh.position.set((k * 2 + 1 - N) * HALF, side * (1 + 2 * EDGE), 0); mesh.rotation.y = -side / SIDES * Math.PI * 2; stage.add(mesh); } });
    drawOnce(() => {
      const before = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
      renderer.setRenderTarget(atlas); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(stage, eye);
      renderer.setRenderTarget(null); renderer.setClearColor(before, alpha);
    });
  }
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-HALF, -EDGE, 0, HALF, -EDGE, 0, HALF, 1 + EDGE, 0, -HALF, 1 + EDGE, 0], 3));
  quad.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  quad.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const spots = new Float32Array(trees.length * 4), looks = new Float32Array(trees.length * 4), tones = new Float32Array(trees.length * 3);
  trees.forEach((t, i) => { spots.set([t.x, t.y, t.z, t.size], i * 4); looks.set([t.kind, 0, t.turn, t.wide], i * 4); tones.set(t.tint, i * 3); });
  quad.setAttribute('aSpot', new THREE.InstancedBufferAttribute(spots, 4)); quad.setAttribute('aLook', new THREE.InstancedBufferAttribute(looks, 4)); quad.setAttribute('aTone', new THREE.InstancedBufferAttribute(tones, 3));
  quad.instanceCount = trees.length;
  const pictures = new THREE.Mesh(quad, alpine(new THREE.MeshStandardMaterial({ alphaTest: 0.36, roughness: 0.82, alphaToCoverage: true, side: THREE.DoubleSide }), {
    snow: 0.75, through: 0.5, uniforms: { tTree: { value: atlas.textures[0] }, tFace: { value: atlas.textures[1] } },
    head: 'attribute vec4 aSpot; attribute vec4 aLook; attribute vec3 aTone; varying vec3 vTone; varying float vCrown; varying vec2 vShow; varying vec4 vSides; varying vec4 vLook;',
    // Turned to face the eye, showing the two sides of the tree nearest to the one seen from here. Folded away where the real shape stands.
    body: /* glsl */`{ vec2 to = normalize(cameraPosition.xz - aSpot.xz); vec3 side = vec3(to.y, 0.0, -to.x);
      vShow = vec2(${fades(`distance(uEye.xz, aSpot.xz) ${scaled('aSpot.w')}`)[1]}, 1.0);
      float at = mod((atan(to.x, to.y) - aLook.z) / 6.2831853 * ${SIDES}.0, ${SIDES}.0), first = floor(at);
      vSides = vec4((uv.x + aLook.x) / ${N}.0, (uv.y + first) / ${SIDES}.0, (uv.y + mod(first + 1.0, ${SIDES}.0)) / ${SIDES}.0, smoothstep(0.25, 0.75, at - first)); vLook = vec4(cos(aLook.z), sin(aLook.z), 0.0, 0.0); vTone = aTone; ${crown('aSpot')}
      transformed = aSpot.xyz + (side * position.x * aLook.w + vec3(0.0, position.y, 0.0)) * aSpot.w * step(vShow.x, 0.999); }`,
    top: 'uniform sampler2D tTree, tFace; varying vec3 vTone; varying float vCrown; varying vec2 vShow; varying vec4 vSides; varying vec4 vLook;',
    paint: pattern + `diffuseColor = mix(texture2D(tTree, vSides.xy, -0.8), texture2D(tTree, vSides.xz, -0.8), vSides.w); vec4 face = mix(texture2D(tFace, vSides.xy, -0.8), texture2D(tFace, vSides.xz, -0.8), vSides.w);
      diffuseColor.rgb = diffuseColor.rgb / max(diffuseColor.a, 0.05) * vTone; vec3 facing = face.rgb / max(face.a, 0.05) * 2.0 - 1.0; diffuseColor.a = clamp(diffuseColor.a * (1.0 + 0.0025 * distance(vWorldP, uEye)), 0.0, 1.0) * vCrown;`,
    bump: 'normal = normalize((viewMatrix * vec4(facing.x * vLook.x + facing.z * vLook.y, facing.y, facing.z * vLook.x - facing.x * vLook.y, 0.0)).xyz + vec3(0.0, 0.0, 1e-4));',
  }));
  pictures.frustumCulled = false; pictures.receiveShadow = false;
  scene.add(pictures);

  // Trees by square of land, to find the near ones quickly.
  const SQUARE = 40, land = new Map();
  for (const t of trees) { const key = `${Math.floor(t.x / SQUARE)},${Math.floor(t.z / SQUARE)}`; land.has(key) ? land.get(key).push(t) : land.set(key, [t]); }
  const at = new THREE.Vector4(1e9, 0, 0, 0), dummy = new THREE.Object3D(), tone = new THREE.Color();
  return {
    count: trees.length, trees,
    // x, z: the eye. dx, dz: which way it looks. wide: cosine of half the width of view.
    follow(x, z, dx, dz, wide) {
      if (Math.hypot(x - at.x, z - at.y) < 1.5 && dx * at.z + dz * at.w > 0.996) return;
      at.set(x, z, dx, dz);
      const filled = KINDS.map(() => [0, 0]), far = (FADE[1][1] + 2) * MOST_FAR, reach = Math.ceil(far / SQUARE), cx = Math.floor(x / SQUARE), cz = Math.floor(z / SQUARE);
      for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) for (const t of land.get(`${cx + i},${cz + j}`) ?? []) {
        const ox = t.x - x, oz = t.z - z, d = Math.hypot(ox, oz), seen = d / clamp(t.size / USUAL, LEAST, MOST_FAR); if (seen >= FADE[1][1] + 2) continue;
        if (d > 50 && ox * dx + oz * dz < d * (wide - 0.22)) continue;        // behind the eye, and too far for its shadow to show
        dummy.position.set(t.x, t.y, t.z); dummy.rotation.y = t.turn; dummy.scale.set(t.size * t.wide, t.size, t.size * t.wide); dummy.updateMatrix(); tone.setRGB(...t.tint, THREE.LinearSRGBColorSpace);
        for (let level = 0; level < 2; level++) {          // both, while one dissolves into the other
          if (level ? seen < FADE[0][0] - 4 : seen > FADE[0][1] + 4) continue;
          const count = filled[t.kind]; if (count[level] >= MOST[level]) continue;
          const k = count[level]++;
          for (const mesh of near[t.kind][level]) { mesh.setMatrixAt(k, dummy.matrix); mesh.setColorAt(k, tone); }
        }
      }
      near.forEach((levels, kind) => levels.forEach((pair, level) => pair.forEach(mesh => { const n = filled[kind][level]; mesh.count = n; mesh.visible = n > 0; if (!n) return;
        for (const a of [mesh.instanceMatrix, mesh.instanceColor]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; } })));
    },
  };
}

// ---------- Undergrowth ----------
// Every species is a pattern of spots that repeats over the land and travels with the eye. Close by, a spot shows the scanned
// plant; further off, a picture of the same plant on two crossed cards; and the graphics card skips whatever is out of view.
//   parts: which shapes of the model (default: all)     cell, each: size of the pattern in metres, plants per square metre
//   near: metres with real shapes     reach: cells across for the pictures     keep: GLSL, sets 'grow' (0 = none here)
//   size: GLSL, metres     tint: GLSL, changes diffuseColor.rgb
const patch = (n, scale, from) => `smoothstep(${from.toFixed(2)}, ${(from + 0.10).toFixed(2)}, noise2(root * ${scale.toFixed(3)} + ${(n * 17.3).toFixed(1)}) + 0.18 * noise2(root * 0.7 + ${n}.0) - 0.09)`;
const lower = 'mix(1.0, 0.42, smoothstep(110.0, 235.0, y))';      // plants get smaller with height
const greener = 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))) * vec3(0.80, 1.18, 0.40), 0.55);';
const dryness = 'float dry = smoothstep(0.34, 0.78, fbm2(vRoot.xz * 0.045) * 0.62 + 0.30 * vSpot.w + smoothstep(110.0, 230.0, vRoot.y) * 0.35);';
const SPECIES = [
  // grasses
  { model: 'grass-broad', cell: 12, each: 17, near: 5.4, reach: 7, keep: `grow = step(r.w * 0.9, (kind.x * 1.15 + kind.y * 0.75 * ${patch(1, 0.16, 0.42)}) * trod);`,
    size: `(0.24 + 0.34 * r.z + 0.34 * noise2(root * 0.13)) * ${lower}`, tint: `${dryness} ${greener} diffuseColor.rgb *= mix(vec3(0.72, 0.92, 0.55), vec3(1.30, 1.08, 0.72), dry) * (0.75 + 0.5 * vSpot.z);` },
  { model: 'grass-seed', cell: 14, each: 6.5, near: 6.5, reach: 7, keep: `grow = step(0.35, kind.x * trod) * ${patch(2, 0.075, 0.46)};`,
    size: `(0.46 + 0.62 * r.w) * ${lower}`, tint: `${dryness} diffuseColor.rgb *= mix(vec3(0.95, 1.05, 0.75), vec3(1.7, 1.35, 0.85), dry);` },
  // flowers
  { model: 'dandelion', cell: 16, each: 1.0, near: 8, reach: 4, keep: `grow = step(0.5, kind.x * trod) * ${patch(3, 0.09, 0.42)};`, size: `(0.20 + 0.16 * r.w) * ${lower}`, tint: 'diffuseColor.rgb *= vec3(1.15, 1.1, 0.9);' },
  { model: 'celandine', cell: 16, each: 1.8, near: 7, reach: 4, keep: `grow = step(0.4, (kind.x + kind.y * 0.6) * trod) * ${patch(4, 0.11, 0.46)};`, size: '0.18 + 0.16 * r.w', tint: 'diffuseColor.rgb *= 1.15;' },
  // the same daisy in white, pink and violet
  { model: 'ursinia', cell: 16, each: 3.4, near: 8, reach: 4, keep: `grow = step(0.5, kind.x * trod) * ${patch(5, 0.07, 0.38)};`, size: `(0.24 + 0.22 * r.w) * ${lower}`,
    tint: 'float petal = smoothstep(0.10, 0.28, diffuseColor.r - diffuseColor.b * 1.6 - max(diffuseColor.g - diffuseColor.r * 0.62, 0.0) * 2.0); float pick = fract(vSpot.w * 3.0 + floor(noise2(vRoot.xz * 0.06) * 4.0) * 0.37); float bright = diffuseColor.r; vec3 hue = pick < 0.42 ? vec3(0.95, 0.93, 0.88) : pick < 0.70 ? vec3(0.42, 0.22, 0.85) : pick < 0.88 ? vec3(0.92, 0.34, 0.58) : vec3(1.0, 0.62, 0.10); diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.95, 1.1, 0.7), hue * (0.25 + 1.1 * bright), petal);' },
  { model: 'empodium', cell: 16, each: 0.9, near: 8, reach: 4, keep: `grow = step(0.4, kind.x * trod) * ${patch(6, 0.10, 0.44)};`, size: `(0.26 + 0.20 * r.w) * ${lower}`, tint: 'diffuseColor.rgb *= vec3(1.0, 1.05, 0.95);' },
  { model: 'heliophila', cell: 18, each: 0.9, near: 8, reach: 4, keep: `grow = step(0.4, kind.x * trod) * ${patch(7, 0.08, 0.42)};`, size: `(0.42 + 0.36 * r.w) * ${lower}`, tint: 'float pale = smoothstep(0.25, 0.6, diffuseColor.b); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.36, 0.95) * (0.4 + diffuseColor.b), pale * 0.85);' },
  { model: 'sorrel', parts: /_[bcde]$/, cell: 14, each: 3.0, near: 6, reach: 4, keep: `grow = step(0.4, kind.y * trod) * ${patch(8, 0.13, 0.44)};`, size: '0.16 + 0.12 * r.w' },
  // herbs and ferns
  { model: 'nettle', cell: 18, each: 0.8, near: 8, reach: 4, keep: `grow = step(0.4, (kind.y + kind.x * 0.5) * trod) * ${patch(9, 0.10, 0.52)};`, size: `(0.45 + 0.5 * r.w) * ${lower}`, tint: 'diffuseColor.rgb *= vec3(1.25, 1.4, 1.0);' },
  { model: 'dock', cell: 18, each: 0.7, near: 8, reach: 4, keep: `grow = step(0.4, (kind.y + kind.x) * trod) * ${patch(10, 0.12, 0.50)};`, size: `(0.30 + 0.34 * r.w) * ${lower}`, tint: 'diffuseColor.rgb *= vec3(1.5, 1.7, 1.2);' },
  { model: 'herb', cell: 18, each: 0.8, near: 8, reach: 4, keep: `grow = step(0.4, (kind.y * 0.8 + kind.x) * trod) * ${patch(11, 0.09, 0.50)};`, size: `(0.40 + 0.45 * r.w) * ${lower}`, tint: 'diffuseColor.rgb *= vec3(0.95, 1.05, 0.8);' },
  { model: 'fern', cell: 20, each: 0.85, near: 10, reach: 5, keep: `grow = step(0.35, kind.y * trod) * ${patch(12, 0.055, 0.40)};`, size: '0.55 + 0.85 * r.w', tint: 'diffuseColor.rgb *= vec3(0.85, 1.0, 0.7);' },
  // bushes
  { model: 'willow', cell: 26, each: 0.15, near: 15, reach: 5, keep: `grow = step(0.4, (kind.x + kind.y) * trod) * smoothstep(1.6, 3.2, path) * ${patch(13, 0.05, 0.40)};`, size: `(0.9 + 1.5 * r.w) * ${lower}`, tint: `${greener} diffuseColor.rgb *= vec3(0.85, 1.0, 0.75);` },
  { model: 'periwinkle', cell: 22, each: 0.4, near: 12, reach: 5, keep: `grow = step(0.4, (kind.x * 0.7 + kind.y) * trod) * smoothstep(1.2, 2.4, path) * ${patch(14, 0.06, 0.46)};`, size: `(0.6 + 0.6 * r.w) * ${lower}` },
  { model: 'heath', cell: 20, each: 0.7, near: 10, reach: 5, keep: `grow = step(0.25, (kind.x + kind.y * 0.8 + (1.0 - kind.z) * smoothstep(150.0, 190.0, y) * 0.6) * trod) * ${patch(15, 0.06, 0.45)} * (1.0 - smoothstep(235.0, 262.0, y));`, size: '0.5 + 0.7 * r.w', tint: 'diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.35, 0.72, 0.85), smoothstep(0.55, 0.7, noise2(vRoot.xz * 0.09)));' },
  { model: 'bush', cell: 58, each: 0.040, near: 24, reach: 3, keep: `grow = step(0.4, kind.y * trod) * smoothstep(2.2, 4.0, path) * ${patch(16, 0.045, 0.34)};`, size: `(1.5 + 1.7 * r.w) * ${lower}`, tint: 'diffuseColor.rgb *= vec3(0.66, 0.86, 0.42);' },
  { model: 'bush-tall', cell: 56, each: 0.050, near: 23, reach: 3, keep: `grow = step(0.4, kind.y * trod) * smoothstep(1.8, 3.4, path) * ${patch(17, 0.06, 0.36)};`, size: `(1.1 + 1.5 * r.w) * ${lower}`, tint: 'diffuseColor.rgb *= vec3(0.64, 0.84, 0.44);' },
  { model: 'bush-upright', cell: 44, each: 0.085, near: 21, reach: 3, keep: `grow = step(0.3, (kind.x + kind.y * 0.8 + (1.0 - kind.z) * smoothstep(150.0, 190.0, y) * 0.5) * trod) * smoothstep(1.4, 2.8, path) * ${patch(18, 0.07, 0.40)} * (1.0 - smoothstep(232.0, 258.0, y));`, size: `(0.7 + 0.9 * r.w) * ${lower}`, tint: 'diffuseColor.rgb *= vec3(0.80, 1.02, 0.62);' },
  { model: 'bush-bright', cell: 44, each: 0.060, near: 21, reach: 3, keep: `grow = step(0.4, (kind.x * 0.6 + kind.y) * trod) * smoothstep(1.4, 2.8, path) * ${patch(19, 0.065, 0.42)};`, size: `(0.55 + 0.9 * r.w) * ${lower}`, tint: 'diffuseColor.rgb *= vec3(0.62, 0.86, 0.60);' },
  // fallen branches and pieces of bark
  { model: 'branches', cell: 18, each: 0.42, near: 12, reach: 3, keep: `grow = step(0.4, kind.y * mix(1.0, trod, 0.6)) * ${patch(20, 0.09, 0.30)};`, size: '0.45 + 1.15 * r.w * r.w', tint: 'diffuseColor.rgb *= vec3(1.25, 1.12, 0.95);' },
  { model: 'bark', cell: 12, each: 0.75, near: 6, reach: 3, keep: `grow = step(0.4, kind.y * mix(1.0, trod, 0.4)) * ${patch(21, 0.12, 0.30)};`, size: '0.14 + 0.30 * r.w', tint: 'diffuseColor.rgb *= vec3(1.1, 0.95, 0.80);' },
];

// The vertex work that all species share: find the spot, skip it if it can't be seen, stand the plant there.
const plantHead = /* glsl */`attribute vec4 aSpot; varying vec4 vSpot; varying vec3 vRoot; varying float vMix; ${heightGLSL} ${slopeGLSL}
  uniform sampler2D uPath; uniform vec3 uWalker;
  float hash2(vec2 p) { uvec2 q = uvec2(ivec2(floor(p))); uint h = q.x * 374761393u + q.y * 668265263u; h = (h ^ (h >> 13)) * 1274126177u; h ^= h >> 16; return float(h & 0xffffffu) / 16777216.0; }
  float noise2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y); }
  float fbm2(vec2 p) { float a = 0.5, t = 0.0; for (int i = 0; i < 5; i++) { t += a * noise2(p); a *= 0.5; p = mat2(1.6, 1.2, -1.2, 1.6) * p; } return t; }
  ${groundKindGLSL}`;
const plantBody = ({ keep, size, near, cell, reach }, card) => /* glsl */`{
  const float W = ${(card ? cell * reach : cell).toFixed(1)}; vec2 root = uEye.xz + mod(aSpot.xy * ${cell.toFixed(1)} - uEye.xz + W * 0.5, vec2(W)) - W * 0.5;
  vec4 r = vec4(aSpot.xy - floor(aSpot.xy), aSpot.zw); vec2 from = root - uEye.xz, ahead = -vec2(viewMatrix[0][2], viewMatrix[2][2]); float away = length(from); vMix = 1.0 - smoothstep(${(near * 0.62).toFixed(2)}, ${(near * 0.97).toFixed(2)}, away);      // how much of the real shape is left; the picture gets the other pixels
  bool see = ${card ? `vMix < 0.999 && away < W * 0.5` : 'vMix > 0.001'} && (away < 2.5 || dot(from, normalize(ahead + 1e-5)) > away * 0.42);
  transformed = vec3(root.x, uEye.y - 900.0, root.y); vSpot = r;
  if (see) {
    float y = groundHeight(root); vec2 slope = groundSlope(root), pathUv = vec2(root.x + 160.0, root.y + 2000.0) / vec2(320.0, 2100.0); vec4 mask = groundMask(root), near1 = texture2D(uPath, pathUv);
    float rough = fbm2(root * 0.045) * 0.65 + noise2(root * 0.9) * 0.2 + noise2(root * 0.011) * 0.22, path = near1.r * 8.0; vec4 kind = groundKind(root, y, slope, mask, rough); kind *= vec4(1.0 - kind.w, 1.0 - kind.w, 1.0, 1.0);
    float trod = smoothstep(0.45, 1.25, path + (r.z - 0.5) * 0.5) * step(0.30 + 0.03 * r.z, near1.g), grow = 1.0;       // not on the path, not in the river
    ${keep}
    ${card ? 'grow *= 1.0 - smoothstep(W * 0.36, W * 0.5, away + (r.w - 0.5) * W * 0.12);' : ''}
    if (y < 148.4 && y > 120.0 && distance(root, vec2(15.0, -819.0)) < 135.0) grow = 0.0;
    if (grow > 0.05) {
      float tall = (${size}) * grow, turn = r.z * 6.283; vec3 v = position; v.xz = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * v.xz; vRoot = vec3(root.x, y, root.y);
      float when = uTime * (1.4 + uGust) + root.x * 0.25 + root.y * 0.2, wave = sin(when) + 0.5 * sin(when * 2.3 + r.w * 6.0);
      vec2 lean = vec2(0.55, 0.3) * (wave * (0.16 + uGust * 0.45) + uGust * 0.6) + (vec2(r.w, r.x) - 0.5) * 0.35;
      vec2 step1 = root - uWalker.xz; float close = length(step1); lean += step1 / max(close, 0.1) * smoothstep(1.4, 0.3, close) * 0.8;
      v.xz += lean * v.y * v.y; transformed = vRoot + vec3(0.0, -0.015 - 0.02 * tall, 0.0) + v * tall;
      transformed.y -= dot(v.xz * tall, -slope) * 0.8;       // sits along the slope
    }
  }
}`;
export function makeUndergrowth({ scene, renderer, models, drawOnce }) {
  const COLUMNS = 9, ROWS = 9, SIDE = 256, atlas = new THREE.WebGLRenderTarget(COLUMNS * SIDE, ROWS * SIDE, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 4, type: THREE.HalfFloatType });
  atlas.texture.anisotropy = 4;
  const stage = new THREE.Scene(); let cells = 0;
  // Two crossed cards.
  const cross = new THREE.PlaneGeometry(1, 1); cross.translate(0, 0.5, 0);
  const cardShape = (() => { const p = [], uv = [], n = [], ix = []; for (const turn of [0, Math.PI / 2]) { const at = p.length / 3; for (const [x, y] of [[-0.5, 0], [0.5, 0], [0.5, 0.55], [-0.5, 0.55], [0.5, 1], [-0.5, 1]]) { p.push(x * Math.cos(turn), y, x * Math.sin(turn)); uv.push(x + 0.5, y); n.push(0, 1, 0); } ix.push(...[0, 1, 2, 0, 2, 3, 3, 2, 4, 3, 4, 5].map(i => i + at)); }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); return g; })();
  const mixed = near => `float dots = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))); if (dots ${near ? '>=' : '<'} vMix) discard; `;
  const top = 'varying vec4 vSpot; varying vec3 vRoot; varying float vMix;', upright = 'normal = normalize((viewMatrix * vec4(normalize(vec3(0.0, 1.0, 0.0) + (vec4(normal, 0.0) * viewMatrix).xyz * 0.22), 0.0)).xyz);';
  const shade = 'diffuseColor.rgb *= mix(0.42, 1.08, smoothstep(0.0, 0.30, vWorldP.y - vRoot.y));';       // darker near the ground, between the others
  const nearSets = [];       // the real shapes near the eye; only those in view are sent to the graphics card
  const add = (geometry, spots, extra, material, options) => {
    const g = new THREE.InstancedBufferGeometry(); g.index = geometry.index; Object.assign(g.attributes, geometry.attributes);
    g.setAttribute('aSpot', new THREE.InstancedBufferAttribute(spots, 4)); if (extra) g.setAttribute('aCell', new THREE.InstancedBufferAttribute(extra, 1)); g.instanceCount = spots.length / 4;
    const mesh = new THREE.Mesh(g, alpine(material, options)); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.layers.set(1); scene.add(mesh);      // layer 1: not in the reflections
    return g;
  };
  SPECIES.forEach((s, index) => withSeed(200 + index, () => {
    const shapes = [], model = models[s.model]; model.updateMatrixWorld(true);
    model.traverse(m => {
      if (!m.isMesh || (s.parts && !s.parts.test(m.name))) return;
      const g = plain(m.geometry, ['position', 'normal', 'uv']).clone().applyMatrix4(m.matrixWorld); g.computeBoundingBox(); const b = g.boundingBox, z = b.getSize(new THREE.Vector3()), k = 1 / Math.max(z.x, z.y, z.z);
      g.translate(-(b.min.x + b.max.x) / 2, -Math.max(b.min.y, -0.02), -(b.min.z + b.max.z) / 2); g.scale(k, k, k); shapes.push({ g, map: m.material.map });
    });
    const first = cells; cells += shapes.length;
    shapes.forEach(({ g, map }, i) => { const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, alphaTest: 0.35, side: THREE.DoubleSide })); mesh.position.set((first + i) % COLUMNS + 0.5, Math.floor((first + i) / COLUMNS), 0); stage.add(mesh); });
    const n = Math.max(shapes.length, Math.round(s.cell * s.cell * s.each)), pattern = Array.from({ length: n }, () => [random(), random(), random(), random()]), paint = `${s.tint ?? ''} ${shade}`;
    shapes.forEach(({ g, map }, i) => { const own = new Float32Array(pattern.filter((_, k) => k % shapes.length === i).flat()), made = add(g, own.slice(), null, new THREE.MeshStandardMaterial({ map, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.8, alphaToCoverage: true }), { through: 0.5, head: plantHead, body: plantBody(s, false), top, paint: mixed(true) + paint, bump: upright, uniforms: { uPath: shared.uPath } }); made.attributes.aSpot.setUsage(THREE.DynamicDrawUsage); nearSets.push({ geometry: made, own, cell: s.cell, near: s.near }); });
    const all = new Float32Array(n * s.reach * s.reach * 4), which = new Float32Array(n * s.reach * s.reach); let k = 0;
    for (let a = 0; a < s.reach; a++) for (let b = 0; b < s.reach; b++) pattern.forEach((p, i) => { all.set([p[0] + a, p[1] + b, p[2], p[3]], k * 4); which[k++] = first + i % shapes.length; });
    add(cardShape, all, which, new THREE.MeshStandardMaterial({ map: atlas.texture, alphaTest: 0.30, side: THREE.DoubleSide, roughness: 0.85, alphaToCoverage: true }), {
      through: 0.4, head: `attribute float aCell; ${plantHead}`, top, bump: upright, uniforms: { uPath: shared.uPath },
      body: `${plantBody(s, true)} vMapUv = (vec2(mod(aCell, ${COLUMNS}.0), floor(aCell / ${COLUMNS}.0)) + clamp(uv, 0.01, 0.99)) / vec2(${COLUMNS}.0, ${ROWS}.0);`,
      paint: `${mixed(false)} diffuseColor.rgb /= max(diffuseColor.a, 0.25); diffuseColor.a = clamp(diffuseColor.a * (1.15 + 0.05 * distance(vWorldP, uEye)), 0.0, 1.0); ${paint}` });
  }));
  if (cells > COLUMNS * ROWS) throw new Error(`${cells} plants do not fit in the picture`);
  const eye = new THREE.OrthographicCamera(0, COLUMNS, ROWS, 0, 0, 10); eye.position.z = 5;
  drawOnce(() => {
    const before = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(atlas); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(stage, eye);
    renderer.setRenderTarget(null); renderer.setClearColor(before, alpha);
  });
  return {
    follow(x, z, dx, dz, wide) {
      for (const { geometry, own, cell, near } of nearSets) {
        const spot = geometry.attributes.aSpot, out = spot.array; let n = 0;
        for (let i = 0; i < own.length; i += 4) {
          let ox = (own[i] * cell - x + cell / 2) % cell, oz = (own[i + 1] * cell - z + cell / 2) % cell; if (ox < 0) ox += cell; if (oz < 0) oz += cell; ox -= cell / 2; oz -= cell / 2;
          const d = Math.hypot(ox, oz); if (d > near || (d > 2 && ox * dx + oz * dz < d * (wide - 0.15))) continue;
          out[n++] = own[i]; out[n++] = own[i + 1]; out[n++] = own[i + 2]; out[n++] = own[i + 3];
        }
        geometry.instanceCount = n / 4; spot.clearUpdateRanges(); if (n) { spot.addUpdateRange(0, n); spot.needsUpdate = true; }
      }
    },
  };
}
