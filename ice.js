// The glacier's ice cave and the blocks of ice around it.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { airGLSL, alpine, shared } from './air.js';
import { between, clamp, groundHeight, noise, pathX, random, smoothstep, steepness, toPath, withSeed } from './world.js';

export const CAVE = { from: -1566, to: -1632 };
const THIN = -1611;                    // where the roof is thin and daylight comes through

// Old glacier ice: clear, dense and blue. The eye looks a metre or two into it and finds bubbles, cracks and layers of grit there.
// aInner: 1 on the cave's walls, 0 outside. aThin: how much daylight gets through the ice there.
const iceLook = {
  snow: 0.9,
  top: `varying float vInner, vThin;
    float cracks(vec3 p) { vec3 w = p + 1.3 * vec3(noise3(p * 0.55), noise3(p * 0.55 + 9.0), noise3(p * 0.55 + 21.0)); float a = abs(noise3(w * 0.75) - 0.5), b = abs(noise3(w * 1.7 + 5.0) - 0.5); return smoothstep(0.030, 0.0, a) + 0.55 * smoothstep(0.022, 0.0, b); }`,
  head: 'attribute float aInner, aThin; varying float vInner, vThin;', body: 'vInner = aInner; vThin = aThin;',
  paint: /* glsl */`
    diffuseColor.rgb = mix(vec3(0.62, 0.78, 0.88), vec3(0.30, 0.56, 0.72), smoothstep(0.35, 0.7, noise3(vWorldP * vec3(0.12, 0.7, 0.12)))) * (0.9 + 0.2 * noise3(vWorldP * 2.0));
    float grit = 0.0;`,
  bump: /* glsl */`{
    vec3 look = normalize(vWorldP - uEye), wn = normalize((vec4(normal, 0.0) * viewMatrix).xyz); if (dot(wn, look) > 0.0) wn = -wn;
    // a little unevenness left by melting
    wn = normalize(wn + 0.10 * (vec3(noise3(vWorldP * 3.1), noise3(vWorldP * 3.1 + 7.0), noise3(vWorldP * 3.1 + 13.0)) - 0.5) + 0.05 * (vec3(noise3(vWorldP * 11.0), noise3(vWorldP * 11.0 + 7.0), noise3(vWorldP * 11.0 + 13.0)) - 0.5)); normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
    vec3 into = refract(look, wn, 0.763), seen = vec3(0.0), left = vec3(1.0); float jitter = hash3(vec3(gl_FragCoord.xy, 3.0)), layers = smoothstep(0.60, 0.74, noise3(vec3(vWorldP.x * 0.10, vWorldP.y * 1.5 + noise3(vWorldP * 0.22) * 4.0 + vWorldP.z * 0.10, vWorldP.z * 0.05)));
    float daylight = dot(uLight, vec3(0.10)) + uSkyLight.b * 0.75, thin = vThin * (0.75 + 0.5 * noise3(vWorldP * 0.35 + 3.0));
    vec3 lamp = vec3(0.62, 0.92, 1.0) * daylight * (0.055 + 0.80 * thin * thin + 0.16 * thin) * (1.0 + 0.5 * uPulse * (0.5 + 0.5 * sin(vWorldP.z * 0.30 + uTime * 1.3)));
    const int STEPS = 6;
    for (int i = 0; i < STEPS; i++) {
      float at = (float(i) + jitter) * 0.34 + 0.03; vec3 p = vWorldP + into * at;
      float haze = smoothstep(0.52, 0.80, noise3(p * vec3(0.9, 1.7, 0.9))) * 0.55 + smoothstep(0.74, 0.84, noise3(p * 7.0)) * 0.50, crack = cracks(p) * (0.5 + 0.8 * noise3(p * 0.7));
      vec3 gone = exp(-(at + 0.45) * vec3(1.75, 0.50, 0.20)); seen += left * gone * lamp * (0.085 + haze * 0.40 + crack * 0.34); left *= 1.0 - 0.18 * haze - 0.25 * min(crack, 1.0);
    }
    seen += lamp * vec3(0.010, 0.110, 0.260) * left;                      // what comes from deeper still
    grit = layers * smoothstep(0.25, 0.7, noise3(vWorldP * 2.6) * 0.6 + noise3(vWorldP * 9.0) * 0.4); seen *= 1.0 - 0.72 * grit;
    // the wet surface mirrors the cave: bright towards the openings, dark elsewhere
    vec3 r = reflect(look, wn); float open = pow(abs(r.z), 7.0) * smoothstep(-0.35, 0.25, r.y), face = 0.03 + 0.97 * pow(1.0 - max(dot(-look, wn), 0.0), 5.0), nearMouth = 0.35 + 0.65 * smoothstep(34.0, 6.0, min(abs(vWorldP.z - (${CAVE.from}.0)), abs(vWorldP.z - (${CAVE.to}.0))));
    vec3 shine = mix(vec3(0.02, 0.10, 0.16) * daylight, skyColor(vec3(r.x, abs(r.y) * 0.4 + 0.05, r.z)) * 1.1, open * nearMouth);
    vec3 inner = mix(seen, shine, face * 0.85) + vec3(0.9, 0.97, 1.0) * daylight * pow(max(dot(r, normalize(vec3(0.05, 0.75, -0.65))), 0.0), 60.0) * (0.10 + 0.8 * thin) * 0.5;
    glow += inner * vInner * 1.25; glow += seen * (1.0 - vInner) * 0.10; diffuseColor.rgb *= mix(vec3(1.0), vec3(0.10, 0.16, 0.20) * (1.0 - 0.6 * grit), vInner); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.07, 0.065, 0.06), grit * 0.6 * vInner);
    roughnessFactor = mix(0.45, 0.22, vInner); }`,
};
const withLight = (g, inner, thin) => { const n = g.attributes.position.count; g.setAttribute('aInner', new THREE.BufferAttribute(new Float32Array(n).fill(inner), 1)); g.setAttribute('aThin', new THREE.BufferAttribute(new Float32Array(n).fill(thin), 1)); return g; };

// Distance to the nearest and second nearest of some scattered points: makes the scoops that running air melts into cave ice.
const seedAt = (x, y, z, k) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + k * 53.3) * 43758.5453; return s - Math.floor(s); };
function scoop(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let a = 9, b = 9;
  for (let p = -1; p < 2; p++) for (let q = -1; q < 2; q++) for (let r = -1; r < 2; r++) { const d = Math.hypot(i + p + seedAt(i + p, j + q, k + r, 0) - x, j + q + seedAt(i + p, j + q, k + r, 1) - y, k + r + seedAt(i + p, j + q, k + r, 2) - z); if (d < a) { b = a; a = d; } else if (d < b) b = d; }
  return Math.min(1, (b - a) * 1.6);   // 0 on the sharp ridge between two scoops, 1 in the middle of one
}

import { WALL } from './climbers.js';
export function makeIce() {
  const group = new THREE.Group(), material = alpine(new THREE.MeshStandardMaterial({ roughness: 0.4, side: THREE.DoubleSide }), iceLook);
  // The cave: one skin that runs in through the tunnel and back over the top.
  {
    const LONG = 420, ROUND = 200, p = [], inner = [], thinness = [], index = [];
    for (let i = 0; i <= LONG; i++) {
      const s = i / LONG * 1.5, inside = s <= 1, t = inside ? s : 1 - (s - 1) * 2;       // 0 to 1 inside, then back outside
      const mouth = Math.min(t, 1 - t), z0 = CAVE.from + (CAVE.to - CAVE.from) * t, x0 = pathX(z0), y0 = groundHeight(x0, z0);
      const room = 5.0 + 2.6 * Math.sin(t * Math.PI) ** 0.8 + 1.1 * Math.sin(t * 9.0 + 1), lean = 0.9 * Math.sin(t * 6.5), window1 = Math.exp(-(((z0 - THIN) / 6.5) ** 2));
      for (let k = 0; k <= ROUND; k++) {
        const a = (k / ROUND) * Math.PI * 1.20 - Math.PI * 0.10, c = Math.cos(a), up = Math.sin(a), ragged = noise(c * 2.2, up * 2.2, t < 0.5 ? 3 : 8);
        const z = z0 + (mouth < 0.10 ? (0.10 - mouth) * (26 * (up - 0.45) + 14 * ragged) * (t < 0.5 ? -1 : 1) : 0);
        let r, x, y;
        if (inside) {
          const px = c * room, py = up * room;
          const cups = scoop(px * 0.42 + z0 * 0.03, py * 0.42, z0 * 0.30) * 0.62 + scoop(px * 1.05 + 3, py * 1.05, z0 * 0.80) * 0.20;
          r = room + cups + noise(c * 1.3, up * 1.3, z0 * 0.06) * 1.0 + 1.6 * window1 * Math.max(up, 0) ** 3;
          x = x0 + lean * up + c * r * 1.18; y = y0 + (up > 0 ? up ** 0.92 : up) * r * 0.86;
        } else {
          r = room + 2.4 + 8.5 * smoothstep(mouth, 0, 0.26) + noise(c * 1.2 + 4, up * 1.2, z0 * 0.05) * 3.2 + noise(c * 3, up * 3, z0 * 0.14) * 1.1;
          x = x0 + c * r * (1.35 + 0.9 * smoothstep(mouth, 0, 0.3)); y = Math.max(y0 + up * r * 0.80, groundHeight(x, z) - 1.2);
        }
        p.push(x, y, z); inner.push(inside ? 1 : 0);
        const roof = clamp(up, 0, 1); thinness.push(inside ? clamp(0.10 + 0.95 * Math.exp(-mouth * 13) * (0.35 + 0.65 * roof) + 0.95 * window1 * roof ** 2 + 0.16 * roof + 0.12 * noise(c * 2, up * 2, z0 * 0.09), 0, 1) : 0.45);
        if (i && k) { const n = p.length / 3 - 1, b = n - ROUND - 1; index.push(b - 1, n - 1, b, b, n - 1, n); }
      }
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('aInner', new THREE.Float32BufferAttribute(inner, 1)).setAttribute('aThin', new THREE.Float32BufferAttribute(thinness, 1)); g.setIndex(index); g.computeVertexNormals();
    const cave = new THREE.Mesh(g, material); cave.castShadow = cave.receiveShadow = true; group.add(cave);
  }
  const extras = [];
  // Icicles under both mouths and the thin roof.
  withSeed(78, () => {
    for (let n = 0; n < 190; n++) {
      const spot = random(), z = spot < 0.4 ? CAVE.from + between(-0.5, 3.0) - 2 * random() : spot < 0.8 ? CAVE.to + between(-1.5, 4) : THIN + between(-6, 6), t = clamp((z - CAVE.from) / (CAVE.to - CAVE.from), 0, 1), room = 5.0 + 2.6 * Math.sin(t * Math.PI) ** 0.8 + 1.1 * Math.sin(t * 9 + 1);
      const c = between(-0.8, 0.8), up = Math.sqrt(1 - c * c), x0 = pathX(z), y = groundHeight(x0, z) + up ** 0.92 * (room + 0.45) * 0.86, long = between(0.25, 1.0) + 1.3 * random() ** 4, thick = 0.030 + long * 0.045;
      if (Math.abs(c) < 0.22 && long > 1.2) continue;
      const g = new THREE.ConeGeometry(thick, long, 7, 6), at = g.attributes.position; g.deleteAttribute('uv');
      for (let i = 0; i < at.count; i++) { const h = 0.5 - at.getY(i) / long, f = 1 + 0.16 * Math.sin(h * 17 + n) ; at.setXYZ(i, at.getX(i) * f, -at.getY(i), at.getZ(i) * f); }
      g.index.array.reverse(); g.translate(x0 + 0.9 * Math.sin(t * 6.5) * up + c * (room + 0.4) * 1.18, y - long / 2 + 0.25, z); g.computeVertexNormals(); extras.push(withLight(g, 0.75, 0.75));
    }
  });
  // Towers and blocks of broken ice outside.
  withSeed(77, () => {
    for (let tries = 0, made = 0; made < 95 && tries < 4000; tries++) {
      const z = between(-1705, -1435), side = random() < 0.5 ? -1 : 1, x = pathX(z) + side * (9 + random() ** 1.5 * 85), y = groundHeight(x, z), size = between(1.4, 4.2) + 4.5 * random() ** 5;
      if (toPath(x, z) < size * 1.1 + 5 || (z < CAVE.from + 18 && z > CAVE.to - 18 && Math.abs(x - pathX(z)) < 30) || Math.hypot(x - pathX(z) - WALL.x, z - WALL.z) < 13) continue;
      const g = mergeVertices(new THREE.BoxGeometry(1, 1, 1, 9, 13, 9).deleteAttribute('uv').deleteAttribute('normal')), at = g.attributes.position, tall = between(0.9, 2.3), o = random() * 100, v = new THREE.Vector3();
      for (let i = 0; i < at.count; i++) {
        v.fromBufferAttribute(at, i); const round = v.clone().normalize().multiplyScalar(0.62); v.lerp(round, 0.38);
        const cut = Math.round((noise(v.x * 1.4 + o, v.y * 1.4, v.z * 1.4)) * 3.2) / 3.2; v.multiplyScalar(1 + cut * 0.26 + noise(v.x * 4 + o, v.y * 4, v.z * 4) * 0.08); v.x *= 1 - v.y * 0.28;
        at.setXYZ(i, v.x, v.y * tall, v.z);
      }
      g.rotateY(random() * 6.28); g.rotateX(between(-0.24, 0.24)); g.scale(size, size, size); g.translate(x, y + size * tall * 0.24, z); g.computeVertexNormals(); extras.push(withLight(g, 0.0, 0.5)); made++;
    }
  });
  // One tall block with a steep face towards the trail, for the ice climber.
  const wallShape = mergeVertices(new THREE.BoxGeometry(1, 1, 1, 20, 30, 20).deleteAttribute('uv').deleteAttribute('normal')); { const at = wallShape.attributes.position, x = pathX(WALL.z) + WALL.x, y = groundHeight(x, WALL.z), S = WALL.size; for (let i = 0; i < at.count; i++) { let vx = at.getX(i), vy = at.getY(i), vz = at.getZ(i); const l = Math.hypot(vx, vy, vz), f = 1 - 0.30 * smoothstep(l, 0.5, 0.86), n1 = noise(vx * 2.2 + 5, vy * 2.2, vz * 2.2), n2 = noise(vx * 7, vy * 3 + 8, vz * 7); vx = vx * f * (1 - vy * 0.22) + n1 * 0.05 + n2 * 0.022; vz = vz * f * 1.5 * (1 - vy * 0.25) + n1 * 0.08; at.setXYZ(i, x + vx * S, y + (vy * f + 0.42) * S * 1.9, WALL.z + vz * S); } wallShape.computeVertexNormals(); }
  const wall = new THREE.Mesh(withLight(wallShape, 0.0, 0.5), material); wall.castShadow = wall.receiveShadow = true; group.add(wall);
  const rest = new THREE.Mesh(mergeGeometries(extras), material); rest.castShadow = rest.receiveShadow = true; group.add(rest);
  // Daylight falling through the thin roof.
  const foot = groundHeight(pathX(THIN), THIN), beam = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 3.0, 8.5, 32, 1, true).translate(pathX(THIN) + 0.4, foot + 4, THIN), new THREE.ShaderMaterial({ uniforms: shared, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec3 vP, vN; varying float vH; void main() { vP = position; vN = normal; vH = uv.y; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vP, vN; varying float vH; ${airGLSL} void main() { float soft = pow(abs(dot(normalize(vP - uEye), normalize(vN))), 2.0); gl_FragColor = vec4(vec3(0.35, 0.75, 0.95) * soft * vH * (0.6 + 0.6 * noise3(vP * vec3(1.2, 0.3, 1.2) + uTime * 0.12)) * 0.13 * (uSkyLight.b + 0.3) * smoothstep(2.0, 9.0, distance(vP, uEye)), 1.0); }` }));
  beam.renderOrder = 5; group.add(beam);
  return { group, wall };
}
