// The lake that mirrors the mountains, the river, and the falls.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { airGLSL, shared } from './air.js';
import { between, clamp, FALLS, groundHeight, heightGLSL, LAKE, random, riverLine, withSeed } from './world.js';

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
export function makeRiver() {
  const p = [], uv = [], fall = [], index = [];
  let along = 0, row = 0;
  for (let i = 0; i < riverLine.length; i++) {
    const [x, y, z] = riverLine[i], q = riverLine[Math.min(i + 1, riverLine.length - 1)], o = riverLine[Math.max(i - 1, 0)];
    const dx = q[0] - o[0], dz = q[2] - o[2], l = Math.hypot(dx, dz) || 1, steep = Math.max(0, o[1] - q[1]) / l;
    if (i) along += Math.hypot(x - o[0], z - o[2]);
    if (z < FALLS.z + 20 && z > FALLS.z - 38) { row = 0; continue; }        // the falls and their pool take over here
    const pool = Math.hypot(x - FALLS.x, z - FALLS.z) < FALLS.r, wide = z < FALLS.z ? 6 : 9.5;
    for (let k = 0; k <= 8; k++) {
      const s = (k / 8 * 2 - 1) * wide; p.push(x - dz / l * s, y + (z < -700 ? 0.02 : 0), z + dx / l * s); uv.push(k / 8, along); fall.push(pool ? 0 : steep);
      if (row && k) { const a = p.length / 3 - 1; index.push(a - 10, a - 1, a - 9, a - 9, a - 1, a); }
    }
    row++;
  }
  {     // the pool: a round sheet of the same water
    const start = p.length / 3, RINGS = 16, ROUND = 48;
    for (let j = 0; j <= RINGS; j++) for (let k = 0; k <= ROUND; k++) { const r = j / RINGS * (FALLS.r + 6), a = k / ROUND * Math.PI * 2, x = FALLS.x + Math.cos(a) * r, z = FALLS.z + Math.sin(a) * r;
      p.push(x, FALLS.bottom - 0.02, z); uv.push(x / 14, -z); fall.push(0.16 * Math.max(0, 1 - Math.hypot(x - FALLS.x - 1, z - FALLS.z + 24) / 13)); if (j && k) { const n = start + j * (ROUND + 1) + k; index.push(n - ROUND - 2, n - 1, n - ROUND - 1, n - ROUND - 1, n - 1, n); } }
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)).setAttribute('aSteep', new THREE.Float32BufferAttribute(fall, 1));
  g.setIndex(index);
  const river = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: shared, transparent: true, side: THREE.DoubleSide,
    vertexShader: 'attribute float aSteep; varying vec3 vP; varying vec2 vUv; varying float vSteep; void main() { vP = position; vUv = uv; vSteep = aSteep; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      varying vec3 vP; varying vec2 vUv; varying float vSteep; ${heightGLSL} ${airGLSL}
      float waves(vec2 q, float t) { return noise2(q * vec2(1.0, 0.45) - vec2(0.0, t)) * 0.6 + noise2(q * vec2(2.7, 1.1) - vec2(0.3, t * 1.7)) * 0.3 + noise2(q * vec2(6.0, 2.6) - vec2(0.0, t * 3.0)) * 0.16; }
      void main() {
        float d = distance(vP, uEye), deep = vP.y - groundHeight(vP.xz), rapid = smoothstep(0.03, 0.22, vSteep), t = uTime * (1.1 + 2.6 * rapid);
        vec2 q = vec2(vUv.x * 14.0, vUv.y); float e = 0.12, a = waves(q, t), power = (0.30 + 1.3 * rapid) * (1.0 / (1.0 + d * 0.02));
        vec3 n = normalize(vec3((a - waves(q + vec2(e, 0.0), t)) / e * power, 1.6, (a - waves(q + vec2(0.0, e), t)) / e * power));
        vec3 dir = normalize(vP - uEye), r = reflect(dir, n); r.y = abs(r.y); float mirror = 0.03 + 0.97 * pow(1.0 - max(dot(-dir, n), 0.0), 5.0), sunny = mountainSun(vP);
        vec3 trees = mix(uTop, uLow, 0.4) * 0.16; vec3 seen = mix(trees, skyColor(r), smoothstep(0.10, 0.42, r.y + (noise2(vP.xz * 0.05) - 0.5) * 0.2));
        vec3 body = mix(vec3(0.07, 0.17, 0.13), vec3(0.012, 0.075, 0.08), smoothstep(0.1, 1.3, deep)) * (uSkyLight * 0.8 + uLight * 0.30 * sunny);
        vec3 c = mix(body, seen, mirror); c += uLight * sunny * pow(max(dot(r, uSun), 0.0), 220.0) * 1.6;
        float foam = smoothstep(0.62 - 0.30 * rapid, 0.86 - 0.22 * rapid, a) * (0.15 + 0.85 * rapid) + smoothstep(0.28, 0.02, deep) * smoothstep(0.35, 0.7, a) * 0.5;
        c = mix(c, vec3(0.85, 0.92, 0.95) * (uSkyLight * 0.75 + uLight * 0.28 * sunny), clamp(foam, 0.0, 0.9));
        gl_FragColor = vec4(hazed(c, vP), smoothstep(0.0, 0.25, deep) * mix(0.72, 1.0, max(mirror, smoothstep(0.2, 1.4, deep)) ));
      }`,
  }));
  river.renderOrder = 1; river.frustumCulled = false;
  return river;
}

// ---------- The falls ----------
export function makeFalls() {
  const group = new THREE.Group(), sheet = (middle, wide, lift, seed) => {
    const p = [], uv = [], index = [], ACROSS = 14, DOWN = 60, back = FALLS.z - 44, front = FALLS.z - 19;
    for (let i = 0; i <= ACROSS; i++) {
      const x = middle + (i / ACROSS - 0.5) * wide; let y = 1e9, before = null, length = 0;
      for (let k = 0; k <= DOWN; k++) {
        const t = k / DOWN, z = back + (front - back) * (t < 0.5 ? t * 0.9 : 0.45 + (t - 0.5) * 1.1);
        const bump = Math.sin(i * 1.7 + seed) * 0.25 + Math.sin(k * 0.6 + i * 0.9 + seed) * 0.22;
        let ground = groundHeight(x, z); y = Math.min(y, Math.max(ground, FALLS.bottom - 0.4));
        const push = lift + bump + clamp((FALLS.top - y) / 12, 0, 1) * 0.9;       // the water leaps clear of the rock
        const at = [x + (middle - x) * 0.12 * t, y + (y > FALLS.top - 1.5 ? 0.25 : 0.1), z + push]; if (before) length += Math.hypot(at[1] - before[1], at[2] - before[2]);
        p.push(...at); uv.push(i / ACROSS, length); before = at;
        if (i && k) { const a = p.length / 3 - 1, b = a - DOWN - 1; index.push(b - 1, b, a - 1, a - 1, b, a); }
      }
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...shared, uSeed: { value: seed } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec3 vP; varying vec2 vUv; void main() { vP = position; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`
        varying vec3 vP; varying vec2 vUv; uniform float uSeed; ${airGLSL}
        void main() {
          float fallen = vUv.y, speed = uTime * 1.35 - sqrt(max(fallen, 0.0)) * 1.55; vec2 q = vec2(vUv.x * ${(wide * 1.5).toFixed(1)} + uSeed * 7.0, 0.0);
          float strands = noise2(vec2(q.x * 1.7 + noise2(vec2(q.x, fallen * 0.05)) * 1.2, speed * 1.1)) * 0.5 + noise2(vec2(q.x * 5.3, speed * 2.3)) * 0.3 + noise2(vec2(q.x * 13.0, speed * 4.2)) * 0.2;
          float edge = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x), a = smoothstep(0.30, 0.66, strands + 0.08 * edge) * edge * smoothstep(0.0, 6.0, fallen);
          vec3 light = uSkyLight * 0.75 + uLight * 0.27 * mountainSun(vP);
          gl_FragColor = vec4(hazed(mix(vec3(0.30, 0.46, 0.52), vec3(0.88, 0.94, 0.97), smoothstep(0.35, 0.72, strands)) * light * 0.72, vP), a * 0.92);
        }`,
    }));
    m.renderOrder = 2; group.add(m);
  };
  withSeed(14, () => { sheet(48.5, 9.5, 0.35, 1); sheet(48, 7, 0.9, 2); sheet(58.5, 2.4, 0.4, 3); sheet(39.5, 1.7, 0.4, 4); });
  // Spray drifting up from the pool.
  const COUNT = 420, seeds = new Float32Array(COUNT * 4); withSeed(15, () => { for (let i = 0; i < seeds.length; i++) seeds[i] = random(); });
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3)).setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  const spray = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: shared, transparent: true, depthWrite: false,
    vertexShader: `attribute vec4 aSeed; uniform float uTime, uScale; varying float vA; varying vec3 vP; void main() {
      float t = fract(aSeed.x + uTime * (0.05 + 0.05 * aSeed.y)), a = aSeed.z * 6.283; float out1 = 1.0 + 10.0 * t * (0.3 + aSeed.w);
      vec3 p = vec3(${(FALLS.x + 1).toFixed(1)} + cos(a) * out1 * 0.9, ${FALLS.bottom.toFixed(1)} + 0.5 + t * (5.0 + 14.0 * aSeed.w), ${(FALLS.z - 21).toFixed(1)} + sin(a) * out1 * 0.7 + t * 3.0);
      vA = smoothstep(0.0, 0.15, t) * (1.0 - t) * 0.045; vP = p; vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = min(uScale * (3.0 + 7.0 * t) / max(-mv.z, 1.0), 380.0); }`,
    fragmentShader: `varying float vA; varying vec3 vP; ${airGLSL} void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(hazed(vec3(0.9, 0.95, 1.0) * (uSkyLight * 0.7 + uLight * 0.25 * mountainSun(vP)), vP), vA * smoothstep(1.0, 0.1, r)); }`,
  }));
  spray.frustumCulled = false; spray.renderOrder = 3; group.add(spray);
  // A rainbow, standing where the spray catches the sun.
  const uBow = { value: 0 }, bow = new THREE.Mesh(new THREE.PlaneGeometry(56, 56), new THREE.ShaderMaterial({
    uniforms: { uBow }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vUv; uniform float uBow; void main() { float r = length(vUv), t = (r - 0.74) / 0.11; vec3 c = clamp(1.0 - abs(vec3(t - 0.85, t - 0.5, t - 0.2)) * 2.9, 0.0, 1.0);
      gl_FragColor = vec4(c * c * 0.30 * uBow * smoothstep(-0.12, 0.35, vUv.y) * smoothstep(1.0, 0.3, abs(vUv.x)), 1.0); }`,
  }));
  bow.position.set(FALLS.x - 5, FALLS.bottom - 2, FALLS.z - 6); bow.lookAt(-6, FALLS.bottom + 4, -500); bow.renderOrder = 4; group.add(bow);
  return { group, uBow };
}
