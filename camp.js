// What people left on the mountain: a lit tent at the high camp, cairns, and prayer flags on the summit.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { alpine, shadowTwin, shared } from './air.js';
import { between, groundHeight, noise, pathX, pick, random, SUMMIT, withSeed } from './world.js';

export const CAMP = { x: 1.5, z: -1809 };
export const TOP = { x: SUMMIT[0] + 1.5, z: SUMMIT[2] - 6.5 };

export function makeCamp(rockMaterial) {
  const group = new THREE.Group(), uLamp = { value: 0 };
  // The tent: two crossing poles under tight cloth.
  {
    const N = 48, M = 20, p = [], uv = [], index = [], R = 1.75, y0 = groundHeight(CAMP.x, CAMP.z) - 0.12;
    for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) {
      const a = i / N * Math.PI * 2, t = j / M, corner = 0.5 + 0.5 * Math.cos(a * 4), r = R * Math.cos(t * Math.PI / 2) ** 0.72 * (0.86 + 0.20 * corner * (1 - t * 0.7));
      p.push(Math.cos(a) * r * 1.18, Math.sin(t * Math.PI / 2) * 1.38 * (0.93 + 0.07 * corner), Math.sin(a) * r); uv.push(i / N, t);
      if (i && j) { const n = p.length / 3 - 1, b = n - N - 1; index.push(b - 1, n - 1, b, b, n - 1, n); }
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals();
    const tent = new THREE.Mesh(g, alpine(new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide }), {
      head: 'varying vec2 vT; ', body: 'vT = uv; transformed += normal * 0.02 * sin(uTime * 5.0 + position.x * 4.0 + position.y * 3.0) * (0.4 + uGust);', top: 'varying vec2 vT; uniform float uLamp;', uniforms: { uLamp },
      paint: /* glsl */`{ float q = vT.x * 8.0, pole = smoothstep(0.035, 0.018, abs(fract(q * 0.5 + 0.5) - 0.5) / 1.0 * 0.6), seam = smoothstep(0.012, 0.006, abs(vT.y - 0.34)), door = smoothstep(0.012, 0.005, abs(abs(vT.x - 0.40) - 0.052 * (1.0 - vT.y * 0.9))) * step(vT.y, 0.72);
        vec3 cloth = mix(vec3(0.82, 0.20, 0.025), vec3(0.88, 0.50, 0.06), step(vT.y, 0.34)); diffuseColor.rgb = cloth * (1.0 - 0.6 * max(max(pole, seam), door));
        float warm = mix(1.25, 0.35, vT.y) * (1.0 - 0.75 * max(max(pole, seam * 0.6), door)); glow += cloth * vec3(1.0, 0.62, 0.35) * warm * 1.15 * uLamp * (0.93 + 0.07 * sin(uTime * 7.0) * sin(uTime * 3.1)); }`,
    }));
    tent.position.set(CAMP.x, y0, CAMP.z); tent.rotation.y = 0.35; tent.castShadow = tent.receiveShadow = true; group.add(tent);
    // Its light on the snow around it.
    const s = 26, snow = new THREE.PlaneGeometry(s, s, 40, 40); snow.rotateX(-Math.PI / 2); const at = snow.attributes.position;
    for (let i = 0; i < at.count; i++) at.setXYZ(i, at.getX(i) + CAMP.x, groundHeight(at.getX(i) + CAMP.x, at.getZ(i) + CAMP.z) + 0.10, at.getZ(i) + CAMP.z);
    const pool = new THREE.Mesh(snow, new THREE.ShaderMaterial({ uniforms: { uLamp }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40,
      vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vP; uniform float uLamp; void main() { float d = distance(vP.xz, vec2(${CAMP.x.toFixed(1)}, ${CAMP.z.toFixed(1)})); gl_FragColor = vec4(vec3(1.0, 0.36, 0.09) * uLamp * 0.5 / (1.0 + d * d * 0.16) * smoothstep(13.0, 5.0, d), 1.0); }` }));
    group.add(pool);
  }
  // Cairns: flat stones piled by those who came before. They mark the way above the trees.
  const stones = [];
  const cairn = (x, z, size, layers) => {
    let y = groundHeight(x, z) - 0.05 * size;
    for (let j = 0; j < layers; j++) {
      const t = j / layers, ring = size * (1 - t) * 0.34, count = j < layers - 2 ? Math.max(1, Math.round(5 * (1 - t))) : 1; let high = 0;
      for (let k = 0; k < count; k++) {
        const g = mergeVertices(new THREE.IcosahedronGeometry(0.5, 2).deleteAttribute('normal').deleteAttribute('uv')), at = g.attributes.position, o = random() * 99;
        for (let i = 0; i < at.count; i++) { const f = 1 + noise(at.getX(i) * 1.6 + o, at.getY(i) * 1.6, at.getZ(i) * 1.6) * 0.42; at.setXYZ(i, at.getX(i) * f, at.getY(i) * f, at.getZ(i) * f); }
        const w = size * (count > 1 ? 0.46 : 0.60) * (1 - t * 0.55) * between(0.85, 1.15), h = size * between(0.13, 0.19), a = k / count * 6.283 + j * 1.3; high = Math.max(high, h);
        g.scale(w, h, w * between(0.7, 1)); g.rotateY(random() * 6.28); g.rotateZ(between(-0.1, 0.1)); g.translate(x + (count > 1 ? Math.cos(a) * ring : 0), y + h * 0.4, z + (count > 1 ? Math.sin(a) * ring : 0)); g.computeVertexNormals(); stones.push(g);
      }
      y += high * 0.72;
    }
    return y;
  };
  const poleFoot = withSeed(61, () => {
    for (const z of [-985, -1062, -1135, -1205, -1262, -1345]) cairn(pathX(z) + pick([-1, 1]) * between(2.2, 3), z, between(0.8, 1.25), 7);
    return cairn(TOP.x, TOP.z, 2.3, 9);
  });
  const pile = new THREE.Mesh(mergeGeometries(stones), rockMaterial); pile.castShadow = pile.receiveShadow = true; group.add(pile);
  // Prayer flags from the pole on the summit's cairn.
  {
    const base = groundHeight(TOP.x, TOP.z), top = base + 4.3, pole = new THREE.CylinderGeometry(0.03, 0.045, 4.6, 8); pole.translate(TOP.x, base + 2.1, TOP.z);
    const wood = new THREE.Mesh(pole, alpine(new THREE.MeshStandardMaterial({ color: 0x6a5138, roughness: 0.9 }))); wood.castShadow = true; group.add(wood);
    const p = [], n = [], uv = [], hue = [], index = [], cord = [], COLORS = [[0.03, 0.12, 0.62], [0.88, 0.88, 0.84], [0.72, 0.03, 0.03], [0.03, 0.36, 0.09], [0.86, 0.56, 0.03]];
    for (const [dx, dz] of [[-9, 4], [8.5, 5], [-7, -7], [8, -6]]) {
      const ex = TOP.x + dx, ez = TOP.z + dz, ey = groundHeight(ex, ez) + 0.35, L = Math.hypot(dx, dz), FLAGS = 21;
      const at = t => [TOP.x + dx * t, top + (ey - top) * t - Math.sin(t * Math.PI) * 0.95, TOP.z + dz * t];
      for (let i = 0; i < 24; i++) cord.push(...at(i / 24), ...at((i + 1) / 24));
      for (let f = 0; f < FLAGS; f++) {
        const start = p.length / 3, c = COLORS[f % 5], a = at((f + 0.12) / FLAGS), b = at((f + 0.88) / FLAGS);
        for (let j = 0; j <= 5; j++) for (let i = 0; i <= 5; i++) { const s = i / 5, t = j / 5; p.push(a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s - t * 0.36, a[2] + (b[2] - a[2]) * s); n.push(-dz / L, 0, dx / L); uv.push(s, t); hue.push(...c);
          if (i && j) { const m = start + j * 6 + i; index.push(m - 7, m - 1, m - 6, m - 6, m - 1, m); } }
      }
    }
    const g = new THREE.BufferGeometry(); for (const [name, list, size] of [['position', p, 3], ['normal', n, 3], ['uv', uv, 2], ['color', hue, 3]]) g.setAttribute(name, new THREE.Float32BufferAttribute(list, size)); g.setIndex(index);
    const flags = new THREE.Mesh(g, alpine(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 }), {
      through: 0.5, head: 'varying vec2 vT;', top: 'varying vec2 vT;',
      body: `vT = uv; { float w = uTime * (5.0 + 3.0 * uGust) + position.x * 2.2 + position.z * 1.7; float loose = uv.y; transformed += normal * (sin(w) * 0.12 + 0.16 + sin(w * 1.9 + uv.x * 5.0) * 0.06) * loose * (0.7 + uGust); transformed.y += loose * loose * 0.12 * (0.6 + uGust + 0.4 * sin(w * 0.7)); }`,
      paint: 'diffuseColor.rgb *= 1.0 - 0.45 * step(0.55, noise2(vT * vec2(18.0, 11.0))) * step(0.12, vT.x) * step(vT.x, 0.88) * step(0.12, vT.y) * step(vT.y, 0.86); glow += diffuseColor.rgb * uPulse * 0.06;',
    }));
    group.add(flags);
    group.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(cord, 3)), new THREE.LineBasicMaterial({ color: 0x0b0b0d })));
  }
  return { group, uLamp };
}
