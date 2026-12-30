// The glacier's ice cave and the blocks of ice around it.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { alpine } from './air.js';
import { between, clamp, groundHeight, noise, pathX, random, smoothstep, steepness, toPath, withSeed } from './world.js';

export const CAVE = { from: -1566, to: -1632 };
const iceLook = (inside) => ({
  top: 'varying float vInner;', head: 'attribute float aInner; varying float vInner;', body: 'vInner = aInner;',
  paint: /* glsl */`{
    float bands = noise3(vec3(vWorldP.x * 0.10, vWorldP.y * 0.75 + noise3(vWorldP * 0.16) * 3.0, vWorldP.z * 0.10)), veins = smoothstep(0.045, 0.0, abs(noise3(vWorldP * 0.55 + noise3(vWorldP * 1.9) * 0.7) - 0.5)) , dust = smoothstep(0.62, 0.8, noise3(vWorldP * vec3(0.3, 1.6, 0.3) + 9.0));
    vec3 deep = mix(vec3(0.02, 0.20, 0.42), vec3(0.22, 0.62, 0.80), bands); vec3 rime = vec3(0.72, 0.85, 0.93);
    diffuseColor.rgb = mix(mix(rime, deep, 0.30 + 0.45 * bands), deep * 0.55, vInner); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.12, 0.13), dust * 0.35);
    // daylight that has come through the ice: strongest where it is thin, near the crown and the mouths
    float through = 0.35 + 0.65 * noise3(vWorldP * 0.23 + 4.0); through *= through;
    vec3 inner = vec3(0.015, 0.30, 0.62) * through + vec3(0.20, 0.60, 0.80) * veins * 0.07 * through + vec3(0.02, 0.16, 0.26) * bands;
    glow += inner * mix(0.10, 0.72, vInner) * (0.25 + dot(uLight, vec3(0.16))) * (0.75 + 0.25 * sin(uTime * 0.4 + vWorldP.z * 0.2)) * (1.0 + 0.7 * uPulse * (0.5 + 0.5 * sin(vWorldP.z * 0.35 + uTime * 1.6))); }`,
  bump: /* glsl */`{ vec3 q = vWorldP * 1.1; float e = 0.12, a = noise3(q) + 0.4 * noise3(q * 3.1); vec3 g = vec3(noise3(q + vec3(e, 0.0, 0.0)) + 0.4 * noise3(q * 3.1 + vec3(e, 0.0, 0.0)), noise3(q + vec3(0.0, e, 0.0)) + 0.4 * noise3(q * 3.1 + vec3(0.0, e, 0.0)), noise3(q + vec3(0.0, 0.0, e)) + 0.4 * noise3(q * 3.1 + vec3(0.0, 0.0, e))) - a;
    normal = normalize(normal - (viewMatrix * vec4(g / e, 0.0)).xyz * 0.16); roughnessFactor = mix(0.42, 0.16, vInner); }`,
});

export function makeIce() {
  const group = new THREE.Group(), material = alpine(new THREE.MeshStandardMaterial({ roughness: 0.3, side: THREE.DoubleSide }), { ...iceLook(), snow: 0.9 });
  // The cave: one skin that runs in through the tunnel and back over the top.
  {
    const LONG = 300, ROUND = 150, p = [], inner = [], index = [];
    for (let i = 0; i <= LONG; i++) {
      const s = i / LONG * 2, inside = s <= 1, t = inside ? s : 2 - s;       // 0 to 1 inside, then back outside
      const mouth = Math.min(t, 1 - t), z0 = CAVE.from + (CAVE.to - CAVE.from) * t;
      for (let k = 0; k <= ROUND; k++) {
        const a = (k / ROUND) * Math.PI * 1.24 - Math.PI * 0.12, c = Math.cos(a), up = Math.sin(a), z = z0 + (mouth < 0.12 ? (0.12 - mouth) * 22 * (up - 0.35) * (t < 0.5 ? -1 : 1) * (inside ? 1 : 0.8) : 0);
        const x0 = pathX(z0), y0 = groundHeight(x0, z0);
        const scoops = noise(c * 2.6 + z0 * 0.10, up * 2.6, z0 * 0.24) * 0.75 + Math.abs(noise(c * 5, up * 5, z0 * 0.55)) * 0.55;
        const r = inside ? 4.3 + 1.7 * Math.sin(t * Math.PI) + scoops : 4.3 + 1.4 + 7.5 * smoothstep(mouth, 0, 0.22) + noise(c * 1.5 + 4, up * 1.5, z0 * 0.06) * 2.6 + noise(c * 4, up * 4, z0 * 0.2) * 0.9;
        const x = x0 + c * r * (inside ? 1.12 : 1.75), y = y0 + up * r * (inside ? 1.08 : 1.0);
        p.push(x, inside ? y : Math.max(y, groundHeight(x, z) - 1), z); inner.push(inside ? 1 : 0);
        if (i && k) { const n = p.length / 3 - 1, b = n - ROUND - 1; index.push(b - 1, n - 1, b, b, n - 1, n); }
      }
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('aInner', new THREE.Float32BufferAttribute(inner, 1)); g.setIndex(index); g.computeVertexNormals();
    const cave = new THREE.Mesh(g, material); cave.castShadow = cave.receiveShadow = true; group.add(cave);
  }
  // Towers and blocks of broken ice.
  const blocks = [];
  withSeed(77, () => {
    for (let tries = 0; blocks.length < 95 && tries < 4000; tries++) {
      const z = between(-1705, -1435), side = random() < 0.5 ? -1 : 1, x = pathX(z) + side * (9 + random() ** 1.5 * 85), y = groundHeight(x, z), size = between(1.4, 4.2) + 4.5 * random() ** 5;
      if (toPath(x, z) < size * 1.1 + 5 || (z < CAVE.from + 14 && z > CAVE.to - 14 && Math.abs(x - pathX(z)) < 24)) continue;
      const g = mergeVertices(new THREE.BoxGeometry(1, 1, 1, 9, 13, 9).deleteAttribute('uv').deleteAttribute('normal')), at = g.attributes.position, tall = between(0.9, 2.3), o = random() * 100, v = new THREE.Vector3();
      for (let i = 0; i < at.count; i++) {
        v.fromBufferAttribute(at, i); const round = v.clone().normalize().multiplyScalar(0.62); v.lerp(round, 0.38);
        const cut = Math.round((noise(v.x * 1.4 + o, v.y * 1.4, v.z * 1.4)) * 3.2) / 3.2; v.multiplyScalar(1 + cut * 0.26 + noise(v.x * 4 + o, v.y * 4, v.z * 4) * 0.08); v.x *= 1 - v.y * 0.28;
        at.setXYZ(i, v.x, v.y * tall, v.z);
      }
      g.rotateY(random() * 6.28); g.rotateX(between(-0.24, 0.24)); g.scale(size, size, size); g.translate(x, y + size * tall * 0.24, z); g.computeVertexNormals();
      g.setAttribute('aInner', new THREE.BufferAttribute(new Float32Array(at.count).fill(0.12), 1)); blocks.push(g);
    }
  });
  const towers = new THREE.Mesh(mergeGeometries(blocks), material); towers.castShadow = towers.receiveShadow = true; group.add(towers);
  return group;
}
