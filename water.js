// The lake that mirrors the mountains, the river, and the falls.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { airGLSL, noiseGLSL, shared } from './air.js';
import { clamp, FALLS, groundHeight, heightGLSL, LAKE, random, riverLine, smoothstep, withSeed } from './world.js';

export function makeLake() {
  const uCalm = { value: 0 }, uRing = { value: new THREE.Vector4(0, 0, -1, 0) };
  const lake = new Reflector(new THREE.PlaneGeometry(LAKE.rx * 2.7, LAKE.rz * 2.7, 1, 1), {
    textureWidth: 1024, textureHeight: 1024, clipBias: 0.002, multisample: 0,
    shader: {
      name: 'Lake', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
      vertexShader: 'uniform mat4 textureMatrix; varying vec4 vMirror; varying vec3 vP; void main() { vMirror = textureMatrix * vec4(position, 1.0); vP = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`
        uniform sampler2D tDiffuse; uniform float uCalm; uniform vec4 uRing; varying vec4 vMirror; varying vec3 vP; ${heightGLSL} ${airGLSL}
        vec2 ripple(vec2 p, float s, float speed) { float e = 0.35; vec2 q = p * s + vec2(uTime * speed, uTime * speed * 0.6); float a = noise2(q); return vec2(noise2(q + vec2(e, 0.0)) - a, noise2(q + vec2(0.0, e)) - a) / e; }
        void main() {
          vec2 p = vP.xz; float d = distance(vP, uEye), deep = max(${LAKE.level.toFixed(2)} - groundHeight(p), 0.0);
          float wind = smoothstep(0.42, 0.70, noise2(p * 0.022 + uTime * 0.02)) * (1.0 - uCalm);       // breaths of wind darken patches of the water
          vec2 n = (ripple(p, 0.9, 0.35) + ripple(p.yx, 2.3, -0.5) * 0.6) * (0.012 + 0.055 * wind) * (1.0 - 0.80 * uCalm);
          if (uRing.z >= 0.0) for (int i = 0; i < 3; i++) { float t = uRing.z - float(i) * 2.6; if (t < 0.0) continue; vec2 o = p - uRing.xy - vec2(float(i) * 9.0, float(i * i) * 5.0 - 6.0); float r = length(o); n += o / max(r, 0.2) * sin((r - t * 1.7) * 5.0) * exp(-abs(r - t * 1.7) * 1.1) * exp(-t * 0.22) * 0.075; }
          vec3 dir = normalize(vP - uEye); float face = max(-dir.y, 0.0), mirror = 0.02 + 0.98 * pow(1.0 - face, 5.0); mirror = mix(mirror, 1.0, 0.10 + 0.32 * (1.0 - face) + 0.42 * uCalm * (1.0 - face));
          vec4 at = vMirror; at.xy += n * at.w * min(1.0, 14.0 / d + 0.25) * 1.6;
          vec3 seen = texture2DProj(tDiffuse, at).rgb;
          vec3 body = mix(vec3(0.045, 0.21, 0.20), vec3(0.006, 0.055, 0.085), smoothstep(0.5, 9.0, deep)) * (uSkyLight * 0.9 + uLight * 0.32 * mountainSun(vP));
          vec3 c = mix(body, seen * vec3(0.90, 0.96, 0.97), mirror);
          vec3 h = normalize(vec3(n.x * -3.0, 1.0, n.y * -3.0)); c += uLight * pow(max(dot(reflect(dir, h), uSun), 0.0), 900.0) * 4.0 * mountainSun(vP);
          float edge = smoothstep(0.0, 0.35 + 0.25 * noise2(p * 2.0 + uTime * 0.2), deep);
          gl_FragColor = vec4(hazed(c, vP), max(edge * smoothstep(-0.2, 1.8, deep + mirror * 1.4), 0.0));
        }`,
    },
  });
  Object.assign(lake.material.uniforms, shared, { uCalm, uRing });
  lake.material.transparent = true;
  lake.rotation.x = -Math.PI / 2;
  lake.position.set(LAKE.x, LAKE.level, LAKE.z);
  // Draw the reflection without grass and other small things (layer 1), and only when someone can see it.
  const draw = lake.onBeforeRender, own = lake.getReflectionCamera.bind(lake);
  lake.getReflectionCamera = camera => { const c = own(camera); c.layers.set(0); return c; };
  lake.onBeforeRender = function (renderer, scene, camera) { if (camera.position.distanceTo(lake.position) < 700) draw.call(this, renderer, scene, camera); };
  return { lake, uCalm, uRing };
}

// ---------- The river ----------
// Wide and flat in the valley, where it mirrors the forest; white where it drops.
export function makeRiver() {
  const p = [], uv = [], fall = [], index = [], ACROSS = 14, skipFrom = FALLS.z + FALLS.r - 6, skipTo = FALLS.z - FALLS.r - 1;
  let along = 0, row = 0;
  for (let i = 0; i < riverLine.length; i++) {
    const [x, y, z, half] = riverLine[i], q = riverLine[Math.min(i + 1, riverLine.length - 1)], o = riverLine[Math.max(i - 1, 0)];
    const dx = q[0] - o[0], dz = q[2] - o[2], l = Math.hypot(dx, dz) || 1, steep = Math.max(0, o[1] - q[1]) / l;
    if (i) along += Math.hypot(x - o[0], z - o[2]);
    if (z < skipFrom && z > skipTo) { row = 0; continue; }                  // the falls and their pool take over here
    const wide = half * 1.28 + 2;
    for (let k = 0; k <= ACROSS; k++) {
      const s = (k / ACROSS * 2 - 1) * wide; p.push(x - dz / l * s, y + (z < -700 ? 0.02 : 0), z + dx / l * s); uv.push(s, along); fall.push(z < -590 ? Math.min(steep, 0.12) : steep);
      if (row && k) { const a = p.length / 3 - 1, w = ACROSS + 1; index.push(a - w - 1, a - 1, a - w, a - w, a - 1, a); }
    }
    row++;
  }
  {     // the pool: a round sheet of the same water
    const start = p.length / 3, RINGS = 20, ROUND = 64;
    for (let j = 0; j <= RINGS; j++) for (let k = 0; k <= ROUND; k++) { const r = j / RINGS * (FALLS.r + 4), a = k / ROUND * Math.PI * 2, x = FALLS.x + Math.cos(a) * r, z = FALLS.z + Math.sin(a) * r;
      p.push(x, FALLS.bottom - 0.02, z); uv.push(x - FALLS.x, -z); fall.push(0.26 * Math.max(0, 1 - Math.hypot((x - FALLS.x - 1) / 24, (z - FALLS.z + 27) / 20) ** 2)); if (j && k) { const n = start + j * (ROUND + 1) + k; index.push(n - ROUND - 2, n - 1, n - ROUND - 1, n - ROUND - 1, n - 1, n); } }
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)).setAttribute('aSteep', new THREE.Float32BufferAttribute(fall, 1));
  g.setIndex(index);
  // In the valley it is flat enough for a real mirror, laid at the height of the water near the visitor.
  const river = new Reflector(g, { textureWidth: 1024, textureHeight: 1024, clipBias: 0.003, multisample: 0, shader: {
    name: 'River', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
    vertexShader: 'uniform mat4 textureMatrix; uniform float uLevel; attribute float aSteep; varying vec3 vP; varying vec4 vMirror; varying vec2 vUv; varying float vSteep; void main() { vP = position; vUv = uv; vSteep = aSteep; vMirror = textureMatrix * vec4(position.x, -position.z, 0.0, 1.0); gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      varying vec3 vP; varying vec4 vMirror; varying vec2 vUv; varying float vSteep; uniform sampler2D tDiffuse; uniform float uMirror; ${heightGLSL} ${airGLSL}
      // The surface, in metres across and along the stream: waves drawn out by the current, and threads of foam riding on it.
      float waves(vec2 q, float t) { return noise2(q * vec2(0.62, 0.20)) * 0.75 + noise2(q * vec2(1.5, 0.50) + vec2(0.0, t * 0.35)) * 0.55 + noise2(q * vec2(3.4, 1.25) - vec2(0.3, t * 0.6)) * 0.30 + noise2(q * vec2(7.5, 3.2) + vec2(t * 0.3, -t)) * 0.14; }
      // Foam: flecks and small rafts of bubbles, gathered into loose, broken streaks along the current.
      float threads(vec2 q) {
        q.x += (noise2(q * vec2(0.22, 0.13)) - 0.5) * 3.2; float streak = smoothstep(0.50, 0.80, noise2(vec2(q.x * 0.95, q.y * 0.16)) * 0.62 + noise2(vec2(q.x * 2.3 + 7.0, q.y * 0.42)) * 0.38);
        float bubbles = noise2(q * vec2(5.5, 3.2)) * 0.5 + noise2(q * vec2(13.0, 8.0)) * 0.32 + noise2(q * vec2(29.0, 19.0)) * 0.18; return smoothstep(0.62, 0.30, bubbles + 0.42 * (1.0 - streak)) * smoothstep(0.05, 0.6, streak) + 0.25 * streak * streak * bubbles;
      }
      void main() {
        if (vP.y > 95.0 && uEye.y < vP.y - 0.2) discard;          // the river above the falls is never seen from below, at the lip
        float d = distance(vP, uEye), deep = vP.y - groundHeight(vP.xz), rapid = smoothstep(0.075, 0.30, vSteep), t = uTime;
        // Fast in the middle, slow along the banks. The pattern is carried a few metres, then swapped for a fresh one while it is faded out, so it never gets pulled apart.
        float speed = mix(1.1, 3.4, smoothstep(0.15, 1.9, deep)) * (1.0 + 1.5 * rapid), turn = uTime / 5.0 + noise2(vUv * 0.06) * 2.0, one = fract(turn), two = fract(turn + 0.5), swap = abs(one * 2.0 - 1.0);
        vec2 q = vUv + vec2(noise2(vUv * 0.05) * 5.0, 0.0), q1 = q - vec2(0.0, speed * 5.0 * (one - 0.5)), q2 = q - vec2(0.0, speed * 5.0 * (two - 0.5)) + 37.0;
        float e = 0.14, a = mix(waves(q1, t), waves(q2, t), swap), power = (0.34 + 1.2 * rapid) * (1.0 / (1.0 + d * 0.009));
        vec3 n = normalize(vec3((a - mix(waves(q1 + vec2(e, 0.0), t), waves(q2 + vec2(e, 0.0), t), swap)) / e * power, 1.6, (a - mix(waves(q1 + vec2(0.0, e), t), waves(q2 + vec2(0.0, e), t), swap)) / e * power));
        float drift = mix(threads(q1), threads(q2), swap);
        vec3 dir = normalize(vP - uEye), r = reflect(dir, n); r.y = abs(r.y); float mirror = 0.03 + 0.97 * pow(1.0 - max(dot(-dir, n), 0.0), 4.0), sunny = mountainSun(vP);
        vec3 trees = mix(uTop, uLow, 0.4) * 0.16; vec3 seen = mix(trees, skyColor(r), smoothstep(0.10, 0.42, r.y + (noise2(vP.xz * 0.05) - 0.5) * 0.2));
        if (uMirror > 0.0) { vec4 at = vMirror; at.xy += n.xz * at.w * vec2(0.10, 0.22) * min(1.0, 18.0 / d + 0.2); seen = mix(seen, texture2DProj(tDiffuse, at).rgb, uMirror); mirror = mix(mirror, max(mirror, 0.14 + 0.5 * pow(1.0 - max(-dir.y, 0.0), 6.0)), uMirror); }
        // glacier water: milky green where it is shallow, dark where it is deep, with the bed showing through
        vec3 bed = vec3(0.12, 0.115, 0.095) * (0.55 + 0.75 * noise2(vP.xz * 1.6) * noise2(vP.xz * 4.1 + 3.0) + 0.35 * noise2(vP.xz * 0.7)), body = mix(vec3(0.075, 0.185, 0.165), vec3(0.012, 0.080, 0.092), smoothstep(0.4, 2.2, deep));
        body = mix(bed, body, smoothstep(0.05, 1.1, deep)) * (uSkyLight * 0.8 + uLight * 0.30 * sunny);
        vec3 c = mix(body, seen, clamp(mirror * (1.0 - 0.6 * rapid), 0.0, 1.0)); c += uLight * sunny * pow(max(dot(r, uSun), 0.0), 260.0) * 1.8;
        c *= 0.80 + 0.36 * smoothstep(0.55, 1.15, a); float patchy = noise2(vUv * vec2(0.13, 0.035) - vec2(0.0, uTime * 0.05)), foam = drift * 0.60 * smoothstep(0.2, 0.9, deep) + smoothstep(1.06 - 0.62 * rapid, 1.40 - 0.50 * rapid, a) * (0.10 + 0.9 * rapid) + smoothstep(0.35, 0.04, deep) * smoothstep(0.72, 1.15, a + patchy * 0.2) * 0.55;
        c = mix(c, vec3(0.86, 0.93, 0.95) * (uSkyLight * 0.75 + uLight * 0.28 * sunny), clamp(foam, 0.0, 0.92));
        gl_FragColor = vec4(hazed(c, vP), smoothstep(0.0, 0.22, deep));
      }`,
  } });
  const uMirror = { value: 0 }; Object.assign(river.material.uniforms, shared, { uMirror });
  river.material.transparent = true; river.material.side = THREE.DoubleSide;
  river.rotation.x = -Math.PI / 2; river.renderOrder = 1; river.frustumCulled = false;
  const draw = river.onBeforeRender, own = river.getReflectionCamera.bind(river), flat = riverLine.filter(q => q[2] > -400);
  river.getReflectionCamera = camera => { const c = own(camera); c.layers.set(0); return c; };
  river.onBeforeRender = function (renderer, scene, camera) { if (uMirror.value > 0.01) draw.call(this, renderer, scene, camera); };
  // The water drops a little all the way, so the mirror follows it down the valley. Fades out where the river gets too steep.
  river.follow = z => { const ahead = z - 45, i = Math.max(1, flat.findIndex(q => q[2] > ahead)), a = flat[i - 1], b = flat[i], t = clamp((ahead - a[2]) / (b[2] - a[2]), 0, 1); river.position.y = a[1] + (b[1] - a[1]) * t; river.updateMatrixWorld(); uMirror.value = smoothstep(z, -175, -120); };
  return river;
}

// ---------- The falls ----------
// Water leaves the lip, falls free of the rock and pulls apart on the way down. Everything is worked out from the time a drop has been falling.
const G = 5.6;                         // slower than real, which makes it look bigger
export function makeFalls() {
  const group = new THREE.Group(), high = FALLS.top - FALLS.bottom, T = Math.sqrt(2 * high / G);
  // Where the rock ends at this x.
  const lip = x => { let z = FALLS.z - FALLS.r - 20; while (z < FALLS.z - FALLS.r * 0.6 && groundHeight(x, z + 0.4) > FALLS.top - 2.4) z += 0.4; return z; };
  const sheet = ({ x: middle, wide, speed, seed, full = 0.5, bulge = 1.2 }) => {
    const p = [], uv = [], index = [], ACROSS = Math.max(6, Math.round(wide * 2.2)), DOWN = 110;
    for (let i = 0; i <= ACROSS; i++) {
      const s = i / ACROSS - 0.5, x0 = middle + s * wide, z0 = lip(x0), push = speed * (0.85 + 0.3 * Math.sin(i * 1.9 + seed) * Math.sin(i * 0.7 + seed * 2));
      for (let k = 0; k <= DOWN; k++) {
        const t = (k / DOWN - 0.12) * T * 1.14, late = Math.max(t, 0), over = Math.min(FALLS.top + 0.12, groundHeight(x0, z0) + 0.45), y = Math.max(t < 0 ? THREE.MathUtils.lerp(over, FALLS.top + 0.06, Math.min(1, t * t * 7)) : over - G * late * late / 2, FALLS.bottom - 1);
        p.push(x0 + s * wide * 0.05 * late + Math.sin(seed + i * 0.8 + late) * 0.25 * late, y, z0 + t * push + Math.sin(i * 1.3 + seed + late * 0.8) * 0.18 * late); uv.push(s * wide, t);
        if (i && k) { const a = p.length / 3 - 1, b = a - DOWN - 1; index.push(b - 1, b, a - 1, a - 1, b, a); }
      }
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: shared, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      // The sheet swells where a mass of water comes down, so the falls have depth and a moving outline.
      vertexShader: `uniform float uTime; varying vec3 vP; varying vec2 vUv; varying float vSwell; ${noiseGLSL} void main() { vUv = uv; vP = position; float late = max(uv.y, 0.0), when = uv.y - uTime;
        vSwell = 0.65 * noise2(vec2((uv.x + ${(seed * 13.7).toFixed(1)}) * 0.24, when * 1.1)) + 0.35 * noise2(vec2((uv.x + ${(seed * 7.1).toFixed(1)}) * 0.7, when * 2.6));
        vP.z += ${bulge.toFixed(2)} * vSwell * smoothstep(0.1, 1.8, late) * (1.0 + 0.5 * late); gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.0); }`,
      fragmentShader: /* glsl */`
        varying vec3 vP; varying vec2 vUv; varying float vSwell; ${airGLSL}
        const float SEED = ${(seed * 13.7).toFixed(1)}, HALF = ${(wide / 2).toFixed(2)};
        void main() {
          float t = vUv.y, late = max(t, 0.0), when = t - uTime, x = vUv.x + SEED;
          // clumps of water: each keeps its place in 'when' while it falls, so speeding up stretches it into streaks
          float wander = noise2(vec2(x * 0.22, late * 0.5 + SEED)) * 1.6 * late * 0.4, q = x + wander;
          float broad = noise2(vec2(q * 0.42, when * 0.9)), mid = noise2(vec2(q * 1.5, when * 2.2 + 7.0)), fine = noise2(vec2(q * 5.0, when * 4.6 + 3.0)), hair = noise2(vec2(q * 15.0, when * 7.0));
          float body = broad * 0.46 + mid * 0.30 + fine * 0.16 + hair * 0.08, apart = smoothstep(0.0, ${T.toFixed(2)}, late);
          float edge = (HALF - abs(vUv.x)) / (0.5 + HALF * 0.30) + (mid - 0.5) * 1.1, a = smoothstep(${(0.62 - full * 0.5).toFixed(3)} + 0.16 * apart, ${(0.80 - full * 0.42).toFixed(3)} + 0.10 * apart, body + 0.20 * (1.0 - apart)) * smoothstep(0.0, 0.8, edge) * smoothstep(-0.55, -0.15, t);
          float sunny = mountainSun(vP), depth = smoothstep(0.34, 0.66, body + (hair - 0.5) * 0.14); vec3 v = normalize(vP - uEye);
          vec3 white = vec3(0.86, 0.93, 0.98) * (uSkyLight * 0.62 + uLight * 0.25 * sunny), glassy = vec3(0.16, 0.36, 0.38) * (uSkyLight * 0.7 + uLight * 0.18 * sunny);
          vec3 c = mix(glassy, white, smoothstep(0.0, 0.55, late) * 0.55 + 0.45 * depth); c *= mix(vec3(0.24, 0.31, 0.36), vec3(0.90), depth) * (0.50 + 0.86 * smoothstep(0.22, 0.78, vSwell)); c += uLight * sunny * hair * fine * 0.10;
          a *= mix(0.98, 0.90, apart) * smoothstep(${(FALLS.bottom - 0.5).toFixed(1)}, ${(FALLS.bottom + 5).toFixed(1)}, vP.y);
          gl_FragColor = vec4(hazed(c, vP), a);
        }`,
    }));
    m.renderOrder = 2; group.add(m);
  };
  const m = FALLS.x;
  // Back to front: a solid body of water, heavy streams that shoot out over it, then thin side streams.
  for (const s of [{ x: m, wide: 43, speed: 1.7, seed: 1, full: 1.10, bulge: 1.6 }, { x: m - 1, wide: 40, speed: 2.4, seed: 9, full: 0.66, bulge: 2.0 }, { x: m - 8, wide: 22, speed: 3.2, seed: 2, full: 0.64, bulge: 2.4 }, { x: m + 9, wide: 19, speed: 3.4, seed: 3, full: 0.62, bulge: 2.4 }, { x: m - 3, wide: 15, speed: 4.4, seed: 4, full: 0.52, bulge: 2.6 }, { x: m + 11, wide: 9, speed: 4.5, seed: 8, full: 0.46, bulge: 2.2 },
    { x: m - 26, wide: 5, speed: 1.9, seed: 5, full: 0.60 }, { x: m + 27, wide: 5.5, speed: 2.2, seed: 6, full: 0.60 }, { x: m + 33, wide: 2.4, speed: 1.8, seed: 7, full: 0.48 }]) sheet(s);

  // Drops thrown off the curtain, and spray rising from the pool and drifting off.
  const COUNT = 2300, seeds = new Float32Array(COUNT * 4); withSeed(15, () => { for (let i = 0; i < seeds.length; i++) seeds[i] = random(); });
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3)).setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  const land = lip(m) + T * 2.6;
  const spray = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: shared, transparent: true, depthWrite: false,
    vertexShader: `attribute vec4 aSeed; uniform float uTime, uScale, uGust; varying float vA, vSoft; varying vec3 vP; void main() {
      vec3 p; float size;
      if (aSeed.w < 0.45) {        // puffs coming down with the water
        float t = fract(aSeed.x + uTime / ${T.toFixed(2)}) * ${T.toFixed(2)}; p = vec3(${m.toFixed(1)} + (aSeed.y - 0.5) * 43.0 * (1.0 + 0.05 * t), ${(FALLS.top).toFixed(1)} - ${(G / 2).toFixed(2)} * t * t, ${lip(m).toFixed(1)} + t * (2.4 + 3.2 * aSeed.z));
        size = 0.7 + 1.5 * t * aSeed.z; vA = 0.13 * smoothstep(0.3, 1.6, t) * smoothstep(${(FALLS.bottom).toFixed(1)}, ${(FALLS.bottom + 6).toFixed(1)}, p.y); vSoft = 0.0;
      } else {                     // a cloud of spray at the foot
        float t = fract(aSeed.x + uTime * (0.035 + 0.045 * aSeed.y)), a = aSeed.z * 6.283, big = (aSeed.w - 0.45) / 0.55, out1 = 3.0 + 34.0 * t * (0.35 + 0.65 * aSeed.y);
        p = vec3(${(m + 1).toFixed(1)} + (aSeed.y - 0.5) * 42.0 + cos(a) * out1 * 0.75, ${(FALLS.bottom).toFixed(1)} + 1.0 + pow(t, 0.7) * (8.0 + 38.0 * big * big), ${land.toFixed(1)} + abs(sin(a)) * out1 * 0.9 + 7.0 * t); p.xz += vec2(5.0, 7.0) * t * t * (1.0 + 2.0 * uGust);
        size = 5.0 + 15.0 * t; vA = smoothstep(0.0, 0.12, t) * pow(1.0 - t, 1.4) * 0.042; vSoft = 1.0;
      }
      vP = p; vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = min(uScale * size / max(-mv.z, 1.0), 420.0); }`,
    fragmentShader: `varying float vA, vSoft; varying vec3 vP; ${airGLSL} void main() { vec2 o = gl_PointCoord - 0.5; float r = length(o) * 2.0, wisps = mix(1.0, 0.45 + 1.1 * noise2(o * 5.0 + vP.xy * 0.13), 0.8); gl_FragColor = vec4(hazed(vec3(0.92, 0.96, 1.0) * (uSkyLight * 0.62 + uLight * 0.24 * mountainSun(vP)), vP), vA * smoothstep(1.0, 0.0, r) * wisps); }`,
  }));
  spray.frustumCulled = false; spray.renderOrder = 3; group.add(spray);

  // The rainbow, worked out the way a real one is: light bent back by drops at 42 degrees around the point opposite the sun. It belongs to
  // the eye, not to a place, so it moves along with you. It only shows where there is spray to look through.
  const uBow = { value: 0 }, bow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    uniforms: { ...shared, uBow }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec3 vP; uniform vec3 uEye; void main() { vec3 c = vec3(${m.toFixed(1)}, ${(FALLS.bottom + 34).toFixed(1)}, ${(land + 9).toFixed(1)}), to = normalize(vec3(uEye.x - c.x, 0.0, uEye.z - c.z)); vP = c + vec3(to.z, 0.0, -to.x) * position.x * 230.0 + vec3(0.0, position.y * 150.0, 0.0); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`,
    fragmentShader: /* glsl */`
      varying vec3 vP; uniform float uBow; ${airGLSL}
      vec3 band(float x) { return clamp(vec3(1.0 - abs(x - 0.80) * 3.0, 1.0 - abs(x - 0.50) * 3.2, 1.0 - abs(x - 0.20) * 3.0), 0.0, 1.0); }      // red on the outside
      void main() {
        vec3 dir = normalize(vP - uEye); float angle = degrees(acos(clamp(dot(dir, -uSun), -1.0, 1.0)));
        vec3 c = band((angle - 40.2) / 2.6) + band(1.0 - (angle - 50.0) / 3.6) * 0.22; c += vec3(0.07) * smoothstep(41.0, 34.0, angle) * smoothstep(20.0, 40.0, angle);      // a fainter second bow, and brighter sky inside the first
        vec2 o = (vP.xy - vec2(${(m + 2).toFixed(1)}, ${(FALLS.bottom + 16).toFixed(1)})) / vec2(74.0, 52.0); float drops = exp(-dot(o, o) * 1.5) * (0.65 + 0.7 * noise2(vP.xy * 0.045 + vec2(uTime * 0.10, -uTime * 0.05)));
        gl_FragColor = vec4(c * uLight * 0.042 * drops * uBow * step(0.0, uSun.y), 1.0);
      }`,
  }));
  bow.frustumCulled = false; bow.renderOrder = 4; group.add(bow);
  return { group, uBow };
}
