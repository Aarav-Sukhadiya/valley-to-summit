// Conifers, grass and flowers.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { alpine, shadowTwin, shared } from './air.js';
import { between, blocksView, clamp, groundHeight, heightGLSL, inLake, noise, random, slopeGLSL, smoothstep, steepness, toPath, toRiver, withSeed, FALLS } from './world.js';
import { groundKindGLSL } from './ground.js';

// ---------- Settings ----------
const TREE_GAP = 5.4;                  // metres between trees where the forest is thick
const NEAR_TREES = 105;                // metres within which trees are real shapes, further out they are pictures
const GRASS = 62000, GRASS_VIEW = 46;
const FLOWERS = 5200, FLOWER_VIEW = 34;

// ---------- One branch, painted ----------
// Seen from above: a stem with side twigs, all covered in needles.
function branchPicture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 1024;
  const g = c.getContext('2d');
  g.lineCap = 'round';
  const line = (x1, y1, x2, y2, w, style) => { g.strokeStyle = style; g.lineWidth = w; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
  const twig = (x, y, angle, length, w, tip) => {
    const steps = Math.ceil(length / 2.4);
    const at = i => { const t = i / steps, bend = angle + Math.sin(t * 2.5 + x) * 0.07; return [x + Math.sin(bend) * length * t, y - Math.cos(bend) * length * t]; };
    line(x, y, ...at(steps), w, 'rgb(74,54,36)');
    for (let i = 1; i <= steps; i++) {
      const [px, py] = at(i), t = i / steps;
      for (const side of [-1, 1]) for (let k = 0; k < 2; k++) {
        const a = angle + side * between(0.55, 1.15) * (1 - t * 0.35), l = between(13, 21) * (1 - t * 0.25), light = between(0.62, 1.12) * (0.82 + 0.34 * t * tip);
        line(px, py, px + Math.sin(a) * l, py - Math.cos(a) * l, 2.1, `rgb(${58 * light | 0},${88 * light | 0},${(46 + between(-4, 12)) * light | 0})`);
      }
    }
  };
  for (let i = 0; i < 21; i++) {
    const t = i / 21, y = 990 - t * 900, reach = Math.sin(Math.min(1, 0.30 + t * 1.2) * Math.PI * 0.52) * (1 - t) ** 0.62 * 245 + 22;
    for (const side of [-1, 1]) twig(256, y + between(-8, 8), side * between(0.72, 0.98), reach * between(0.82, 1.08), 3.5, 1);
  }
  twig(256, 1010, 0, 960, 7, 1);
  // Spread the colour into the see-through part, so edges don't turn dark when it is drawn small.
  const picture = g.getImageData(0, 0, 512, 1024), d = picture.data;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 20) { d[i] = 50; d[i + 1] = 74; d[i + 2] = 42; }
  const t = new THREE.DataTexture(new Uint8Array(d.buffer.slice(0)), 512, 1024, THREE.RGBAFormat);
  t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true;
  return t;                            // row 0 is the tip of the branch
}

// A tree one unit tall. Its colour attribute darkens the inside.
function conifer({ whorls, wide, first, droop, gaps, taper }) {
  const p = [], n = [], uv = [], shade = [], index = [];
  const v = new THREE.Vector3(), out = new THREE.Vector3(), side = new THREE.Vector3(), normal = new THREE.Vector3();
  for (let w = 0; w < whorls; w++) {
    const t = w / (whorls - 1), h = first + (0.985 - first) * t ** 0.92, count = t > 0.93 ? 4 : t > 0.6 ? 5 : 7;
    const length = wide * ((1 - t) ** taper * 0.94 + 0.05) * (t < 0.12 ? 0.62 + 3.1 * t : 1), turn = w * 2.4 + between(0, 0.6);
    for (let b = 0; b < count; b++) {
      if (random() < gaps) continue;
      const a = turn + b / count * Math.PI * 2 + between(-0.22, 0.22), l = length * between(0.76, 1.14), sag = droop * between(0.7, 1.3) * (1.1 - t * 1.5), wideB = l * 0.40 + 0.012, roll = between(-0.35, 0.35);
      out.set(Math.cos(a), 0, Math.sin(a)); side.set(-Math.sin(a), roll, Math.cos(a)).normalize();
      const start = p.length / 3, PARTS = 3;
      for (let k = 0; k <= PARTS; k++) {
        const s = k / PARTS, y = h + l * (0.10 * (t > 0.6 ? 2.6 : 1) * s - sag * s * s + 0.16 * droop * s ** 4);
        for (const e of [-1, 0, 1]) {      // slightly folded along the stem
          v.copy(out).multiplyScalar(l * s).addScaledVector(side, e * wideB); v.y += y - Math.abs(e) * wideB * 0.34;
          p.push(v.x, v.y, v.z);
          normal.copy(out).multiplyScalar(0.75 * s + 0.15).addScaledVector(side, e * 0.45); normal.y += 0.75; normal.normalize();
          n.push(normal.x, normal.y, normal.z);
          uv.push(0.5 + e * 0.5, 1 - s);
          const dark = clamp(0.24 + 0.86 * s ** 0.8, 0, 1) * (0.72 + 0.28 * t); shade.push(dark, dark, dark);
        }
        if (k) for (const c of [0, 1]) { const a0 = start + (k - 1) * 3 + c, b0 = a0 + 3; index.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1); }
      }
    }
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(n, 3))
    .setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)).setAttribute('color', new THREE.Float32BufferAttribute(shade, 3));
  g.setIndex(index);
  const trunk = new THREE.CylinderGeometry(0.0015, 0.0135, 1.02, 7, 5); trunk.translate(0, 0.47, 0);
  const at = trunk.attributes.position;
  for (let i = 0; i < at.count; i++) if (at.getY(i) < 0.02) { at.setX(i, at.getX(i) * 1.7); at.setZ(i, at.getZ(i) * 1.7); }
  return { leaves: g, trunk };
}

// ---------- The forest ----------
export function makeForest({ scene, renderer, bark, drawOnce }) {
  const branch = withSeed(21, branchPicture);
  const kinds = withSeed(33, () => [
    conifer({ whorls: 27, wide: 0.175, first: 0.10, droop: 0.50, gaps: 0.06, taper: 0.82 }),      // spruce
    conifer({ whorls: 24, wide: 0.215, first: 0.06, droop: 0.34, gaps: 0.05, taper: 0.90 }),      // fir
    conifer({ whorls: 21, wide: 0.165, first: 0.26, droop: 0.42, gaps: 0.24, taper: 0.66 }),      // old and thin
  ]);

  // Where trees stand.
  const trees = withSeed(55, () => {
    const list = [];
    for (let z = 330; z > -1090; z -= TREE_GAP) for (let x = -720; x < 720; x += TREE_GAP) {
      const tx = x + between(-0.48, 0.48) * TREE_GAP, tz = z + between(-0.48, 0.48) * TREE_GAP, r1 = random(), r2 = random(), r3 = random(), r4 = random();
      const y = groundHeight(tx, tz), line = 178 + noise(tx * 0.008, tz * 0.008) * 34;
      if (y > line + 26) continue;
      const patch = noise(tx * 0.014, tz * 0.014, 3) * 0.6 + noise(tx * 0.05, tz * 0.05, 6) * 0.3;
      const thick = smoothstep(y, 8, 30) * (1 - smoothstep(y, line - 40, line + 26)) * clamp(0.92 + patch * 0.9, 0, 1) + 0.03 * (y < 40);
      if (r1 > thick) continue;
      const path = Math.abs(tx) < 180 ? toPath(tx, tz) : 99;
      if (path < 2.6 + r2 * 2.2 || inLake(tx, tz, 7) || Math.hypot(tx - FALLS.x, tz - FALLS.z) < FALLS.r + 9 || (Math.abs(tx - 45) < 60 && toRiver(tx, tz) < 8) || blocksView(tx, tz) || steepness(tx, tz) > 1.05) continue;
      const high = smoothstep(y, line - 70, line + 20);       // smaller towards the tree line
      list.push({ x: tx, y: y - 0.15, z: tz, size: (8 + 15 * r3 ** 1.4) * (1 - 0.66 * high), turn: r4 * 6.283, kind: r2 < 0.5 ? 0 : r2 < 0.84 ? 1 : 2, tint: 0.72 + 0.5 * ((r1 / thick * 7.3) % 1) });
    }
    return list;
  });

  // Real shapes for the nearest trees, picked again as you walk.
  const look = { sway: 0.0045, snow: 0.75, through: 0.55, paint: 'diffuseColor.rgb *= vec3(0.86, 0.95, 0.72);' };
  const leafMaterial = alpine(new THREE.MeshStandardMaterial({ map: branch, alphaTest: 0.38, side: THREE.DoubleSide, vertexColors: true, roughness: 0.86, alphaToCoverage: true }), {
    ...look, bump: 'normal = normalize(normal * (gl_FrontFacing ? 1.0 : -1.0));' });      // lit by the shape of the crown, not the side of each leaf
  const leafShadow = shadowTwin({ sway: look.sway }, { map: branch, alphaTest: 0.38, side: THREE.DoubleSide });
  const trunkMaterial = alpine(new THREE.MeshStandardMaterial({ ...bark, roughness: 0.95, color: 0x9a8878 }), { sway: look.sway });
  const MOST = 900;
  const near = kinds.map(({ leaves, trunk }) => [[leaves, leafMaterial], [trunk, trunkMaterial]].map(([geometry, material]) => {
    const mesh = new THREE.InstancedMesh(geometry, material, MOST);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 3), 3);
    mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; mesh.count = 0;
    if (material === leafMaterial) mesh.customDepthMaterial = leafShadow;
    scene.add(mesh);
    return mesh;
  }));

  // Pictures of the three kinds, side by side, for all the others.
  const W = 384, HIGH = 1024, atlas = new THREE.WebGLRenderTarget(W * 3, HIGH, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 4, type: THREE.HalfFloatType });
  atlas.texture.anisotropy = 4;
  {
    const stage = new THREE.Scene(), eye = new THREE.OrthographicCamera(-0.7, 0.7, 1.0, 0, 0, 4);
    eye.position.set(0, 0, 2); eye.left = -0.24 * 3; eye.right = 0.24 * 3; eye.updateProjectionMatrix();
    const flat = new THREE.MeshBasicMaterial({ map: branch, alphaTest: 0.3, side: THREE.DoubleSide, vertexColors: true }), wood = new THREE.MeshBasicMaterial({ color: 0x3a2c20 });
    kinds.forEach(({ leaves, trunk }, k) => { for (const mesh of [new THREE.Mesh(leaves, flat), new THREE.Mesh(trunk, wood)]) { mesh.position.x = (k - 1) * 0.48; stage.add(mesh); } });
    drawOnce(() => {
      const before = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
      renderer.setRenderTarget(atlas); renderer.setClearColor(0x141d0c, 0); renderer.clear(); renderer.render(stage, eye);
      renderer.setRenderTarget(null); renderer.setClearColor(before, alpha);
    });
  }
  const quad = new THREE.InstancedBufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-0.24, 0, 0, 0.24, 0, 0, 0.24, 1, 0, -0.24, 1, 0], 3));
  quad.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  quad.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const spots = new Float32Array(trees.length * 4), looks = new Float32Array(trees.length * 2);
  trees.forEach((t, i) => { spots.set([t.x, t.y, t.z, t.size], i * 4); looks.set([t.kind, t.tint], i * 2); });
  quad.setAttribute('aSpot', new THREE.InstancedBufferAttribute(spots, 4)); quad.setAttribute('aLook', new THREE.InstancedBufferAttribute(looks, 2));
  quad.instanceCount = trees.length;
  const pictures = new THREE.Mesh(quad, alpine(new THREE.MeshStandardMaterial({ map: atlas.texture, alphaTest: 0.36, roughness: 0.9, alphaToCoverage: true, side: THREE.DoubleSide }), {
    snow: 0.6, through: 0.35,
    head: 'attribute vec4 aSpot; attribute vec2 aLook; varying vec3 vSide; varying vec2 vCard; varying float vTint;',
    // Turned to face the eye; folded away where the real shape stands.
    body: /* glsl */`{ vec2 to = normalize(cameraPosition.xz - aSpot.xz); vec3 side = vec3(to.y, 0.0, -to.x); vSide = side; vTint = aLook.y; float flip = mod(floor(aLook.y * 91.0), 2.0) * 2.0 - 1.0; vCard = vec2((uv.x * 2.0 - 1.0) * flip, uv.y);
      float away = distance(uEye.xz, aSpot.xz), show = step(${NEAR_TREES.toFixed(1)}, away);
      transformed = aSpot.xyz + (side * position.x * flip + vec3(0.0, position.y, 0.0)) * aSpot.w * show; vMapUv = vec2((uv.x + aLook.x) / 3.0, uv.y); }`,
    top: 'varying vec3 vSide; varying vec2 vCard; varying float vTint;',
    paint: 'diffuseColor.rgb = diffuseColor.rgb / max(diffuseColor.a, 0.3) * vec3(0.86, 0.95, 0.72) * vTint; vec3 cardUp = vec3(0.0, 1.0, 0.0);',
    bump: 'normal = normalize((viewMatrix * vec4(normalize(vSide * vCard.x * 1.1 + cross(vSide, cardUp) * 0.75 * sqrt(max(0.0, 1.0 - vCard.x * vCard.x)) + cardUp * 0.62), 0.0)).xyz);',
  }));
  pictures.frustumCulled = false; pictures.receiveShadow = false;
  scene.add(pictures);

  // Trees by square of land, to find the near ones quickly.
  const SQUARE = 40, land = new Map();
  for (const t of trees) { const key = `${Math.floor(t.x / SQUARE)},${Math.floor(t.z / SQUARE)}`; land.has(key) ? land.get(key).push(t) : land.set(key, [t]); }
  const at = new THREE.Vector2(1e9, 0), dummy = new THREE.Object3D(), tone = new THREE.Color();
  return {
    count: trees.length, trees,
    follow(x, z) {
      if (Math.hypot(x - at.x, z - at.y) < 0.01) return;
      at.set(x, z);
      const filled = [0, 0, 0], reach = Math.ceil(NEAR_TREES / SQUARE), cx = Math.floor(x / SQUARE), cz = Math.floor(z / SQUARE);
      for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) for (const t of land.get(`${cx + i},${cz + j}`) ?? []) {
        if (Math.hypot(t.x - x, t.z - z) >= NEAR_TREES || filled[t.kind] >= MOST) continue;
        const k = filled[t.kind]++;
        dummy.position.set(t.x, t.y, t.z); dummy.rotation.y = t.turn; dummy.scale.set(t.size, t.size, t.size); dummy.updateMatrix();
        for (const mesh of near[t.kind]) { mesh.setMatrixAt(k, dummy.matrix); mesh.setColorAt(k, tone.setScalar(t.tint)); }
      }
      near.forEach((pair, k) => pair.forEach(mesh => { mesh.count = filled[k]; mesh.visible = filled[k] > 0; mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true; }));
    },
  };
}

// ---------- Grass and flowers ----------
// One patch travels with the camera: plants that fall off the back come in at the front, always at the same spots on the land.
function carpet(geometry, count, view, material, { keep, size, look, sway }) {
  const g = new THREE.InstancedBufferGeometry(); g.index = geometry.index; Object.assign(g.attributes, geometry.attributes);
  const spots = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) spots.set([random(), random(), random(), random()], i * 4);
  g.setAttribute('aSpot', new THREE.InstancedBufferAttribute(spots, 4)); g.instanceCount = count;
  const mesh = new THREE.Mesh(g, alpine(material, {
    through: 0.5,
    head: `attribute vec4 aSpot; varying vec4 vSpot; varying float vUp; varying vec3 vRoot; ${heightGLSL} ${slopeGLSL}
      uniform sampler2D uPath; uniform vec3 uWalker;
      float hash2(vec2 p) { uvec2 q = uvec2(ivec2(floor(p))); uint h = q.x * 374761393u + q.y * 668265263u; h = (h ^ (h >> 13)) * 1274126177u; h ^= h >> 16; return float(h & 0xffffffu) / 16777216.0; }
      float noise2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y); }
      float fbm2(vec2 p) { float a = 0.5, t = 0.0; for (int i = 0; i < 5; i++) { t += a * noise2(p); a *= 0.5; p = mat2(1.6, 1.2, -1.2, 1.6) * p; } return t; }
      ${groundKindGLSL}`,
    body: /* glsl */`{
      const float V = ${view.toFixed(1)}; vec2 root = uEye.xz + mod(aSpot.xy * V * 2.0 - uEye.xz + V, vec2(V * 2.0)) - V;
      float y = groundHeight(root); vec2 slope = groundSlope(root); vec4 mask = groundMask(root);
      float rough = fbm2(root * 0.045) * 0.65 + noise2(root * 0.9) * 0.2 + noise2(root * 0.011) * 0.22; vec4 kind = groundKind(root, y, slope, mask, rough);
      vec2 pathUv = vec2(root.x + 160.0, root.y + 2000.0) / vec2(320.0, 2100.0); float path = texture2D(uPath, pathUv).r * 8.0;
      vec4 r = aSpot; float grow = 1.0; ${keep}
      float away = distance(root, uEye.xz); grow *= 1.0 - smoothstep(V * 0.62, V * 0.97, away);
      if (y < 148.3 && y > 120.0 && distance(root, vec2(15.0, -819.0)) < 135.0) grow = 0.0;
      float tall = (${size}) * grow, turn = r.z * 6.283; vUp = position.y; vSpot = r; vRoot = vec3(root.x, y, root.y);
      vec3 v = position * vec3(1.0, 1.0, 1.0); v.xz = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * v.xz;
      float when = uTime * (1.4 + uGust) + root.x * 0.25 + root.y * 0.2, wave = sin(when) + 0.5 * sin(when * 2.3 + r.w * 6.0);
      vec2 lean = vec2(0.55, 0.3) * (wave * (0.35 + uGust * 0.9) + uGust) * ${sway} + (vec2(r.w, r.z) - 0.5) * 0.5;
      vec2 from = root - uWalker.xz; float near1 = length(from); lean += from / max(near1, 0.1) * smoothstep(1.7, 0.4, near1) * 0.9;
      v.xz += lean * v.y * v.y; v *= tall; transformed = vec3(root.x, y - 0.02, root.y) + v; if (grow < 0.05) transformed = vec3(root.x, y - 5.0, root.y); }`,
    top: 'varying vec4 vSpot; varying float vUp; varying vec3 vRoot;',
    paint: look,
    bump: 'normal = normalize((viewMatrix * vec4(normalize(vec3(0.0, 1.0, 0.0) + (vec4(normal, 0.0) * viewMatrix).xyz * 0.25), 0.0)).xyz);',
    uniforms: { uPath: shared.uPath },
  }));
  mesh.frustumCulled = false; mesh.receiveShadow = true;
  mesh.layers.set(1);                  // not in the lake's reflection
  return mesh;
}
export function makeMeadow(scene) {
  // A tuft: a few bent blades.
  const blades = [];
  withSeed(8, () => { for (let i = 0; i < 6; i++) {
    const h = between(0.6, 1.05), w = between(0.022, 0.036), lean = between(0.05, 0.42), b = new THREE.PlaneGeometry(1, 1, 1, 3); b.translate(0, 0.5, 0);
    const p = b.attributes.position;
    for (let k = 0; k < p.count; k++) { const y = p.getY(k); p.setXYZ(k, p.getX(k) * w * (1 - y * 0.92), y * h, lean * y * y); }
    b.rotateY(between(0, 6.28)); b.translate(between(-0.13, 0.13), 0, between(-0.13, 0.13)); b.computeVertexNormals(); blades.push(b);
  } });
  const grass = withSeed(9, () => carpet(mergeGeometries(blades), GRASS, GRASS_VIEW, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.75 }), {
    keep: `float lush = kind.x + kind.y * 0.55 * smoothstep(0.35, 0.6, noise2(root * 0.21)); grow = step(r.w * 0.85 + 0.1, lush * (1.0 - kind.w)) * smoothstep(0.55, 1.5, path + (r.z - 0.5) * 0.5);`,
    size: '(0.20 + 0.36 * r.z + 0.30 * noise2(root * 0.12)) * mix(1.0, 0.45, smoothstep(60.0, 220.0, y))', sway: '1.0',
    look: `float dry = smoothstep(0.30, 0.80, fbm2(vRoot.xz * 0.045) * 0.65 + 0.3 * vSpot.w + smoothstep(90.0, 220.0, vRoot.y) * 0.4);
      diffuseColor.rgb = mix(vec3(0.10, 0.165, 0.028), vec3(0.30, 0.26, 0.085), dry) * (0.35 + 1.15 * vUp) * (0.75 + 0.5 * vSpot.w);`,
  }));
  // A flower: a stem and a ring of petals.
  const parts = [], stem = new THREE.PlaneGeometry(0.03, 0.92, 1, 3); stem.translate(0, 0.46, 0); parts.push(stem);
  for (let i = 0; i < 6; i++) { const petal = new THREE.CircleGeometry(0.095, 5); petal.scale(0.62, 1, 1); petal.translate(0, 0.10, 0); petal.rotateX(-1.15); petal.rotateY(i / 6 * Math.PI * 2); petal.translate(0, 0.93, 0); parts.push(petal); }
  const flowers = withSeed(10, () => carpet(mergeGeometries(parts.map(p => { const g = p.toNonIndexed(); g.setAttribute('aPetal', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(p === stem ? 0 : 1), 1)); return g; })), FLOWERS, FLOWER_VIEW,
    new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7 }), {
      keep: 'grow = step(0.5, kind.x * (1.0 - kind.w)) * step(0.52 + 0.25 * r.w, noise2(root * 0.10 + 3.0) + 0.22 * noise2(root * 0.6)) * smoothstep(0.7, 1.4, path);',
      size: '(0.30 + 0.34 * r.w) * mix(1.0, 0.5, smoothstep(60.0, 220.0, y))', sway: '0.8',
      look: `float which = fract(noise2(vRoot.xz * 0.07) * 3.7 + vSpot.w * 0.35);
        vec3 petal = which < 0.30 ? vec3(0.86, 0.84, 0.78) : which < 0.55 ? vec3(0.26, 0.17, 0.72) : which < 0.78 ? vec3(0.88, 0.58, 0.05) : vec3(0.74, 0.10, 0.30);
        diffuseColor.rgb = vUp < 0.915 ? vec3(0.10, 0.17, 0.04) : mix(vec3(0.80, 0.56, 0.05), petal, smoothstep(0.935, 0.95, vUp));`,
    }));
  scene.add(grass, flowers);
  return { grass, flowers };
}
