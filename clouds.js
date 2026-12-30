// The cloud layer you climb above, and the valley's morning mist. Worked out per pixel by walking along
// the line of sight, at half size, after everything solid is drawn.
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { airGLSL, shared } from './air.js';
import { random, withSeed } from './world.js';

// Puffy noise that repeats every 64 steps in each direction.
function puffs() {
  const N = 64, data = new Uint8Array(N * N * N), octaves = [4, 8, 16].map(n => ({ n, spots: Float32Array.from({ length: n ** 3 * 3 }, random) }));
  for (let z = 0, i = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, i++) {
    let sum = 0, weight = 0.6;
    for (const { n, spots } of octaves) {      // distance to the nearest of some scattered points
      const px = x / N * n, py = y / N * n, pz = z / N * n, cx = px | 0, cy = py | 0, cz = pz | 0; let best = 9;
      for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const k = (((cz + c + n) % n) * n * n + ((cy + b + n) % n) * n + (cx + a + n) % n) * 3;
        const dx = cx + a + spots[k] - px, dy = cy + b + spots[k + 1] - py, dz = cz + c + spots[k + 2] - pz, d = dx * dx + dy * dy + dz * dz; if (d < best) best = d;
      }
      sum += (1 - Math.min(1, Math.sqrt(best))) * weight; weight *= 0.5;
    }
    data[i] = Math.min(255, sum * 300);
  }
  const t = new THREE.Data3DTexture(data, N, N, N); t.format = THREE.RedFormat; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

export class Clouds extends Pass {
  constructor(camera) {
    super();
    this.camera = camera;
    this.small = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    const uNearFar = { value: new THREE.Vector2() };
    this.walk = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { ...shared, tDepth: { value: null }, uPuffs: { value: withSeed(3, puffs) }, uInverse: { value: new THREE.Matrix4() } }, vertexShader,
      fragmentShader: /* glsl */`
        varying vec2 vUv; uniform sampler2D tDepth; uniform highp sampler3D uPuffs; uniform mat4 uInverse; uniform vec4 uMist; uniform vec3 uFog; ${airGLSL}
        float puff(vec3 p) { return texture(uPuffs, p).r; }
        // Mist lies on the valley floor: thickest at the bottom, in slow drifting banks, with no sharp edge anywhere.
        float mist(vec3 p) {
          float h = max(p.y - uFog.x, 0.0) / uFog.y; if (h > 6.0) return 0.0; vec3 q = p + vec3(uTime * 0.55, uTime * 0.06, uTime * 0.25);
          float banks = smoothstep(0.18, 0.72, puff(q * vec3(0.0036, 0.007, 0.0036)) * 0.62 + puff(q * vec3(0.012, 0.024, 0.012) + 0.4) * 0.38);
          return exp(-h * h * 0.55 - h * 0.6) * (0.30 + 1.25 * banks);
        }
        float cloud(vec3 p, bool fine) {
          float h = (p.y - uMist.x) / (uMist.y - uMist.x); if (h < 0.0 || h > 1.0) return 0.0;
          vec3 q = p; q.x += uTime * 1.6; q.z += uTime * 0.7;
          float hills = noise2(q.xz * 0.0016) * 0.5 + puff(q * vec3(0.0022, 0.0, 0.0022) + 0.3) * 0.62;      // how high it billows here
          float top = clamp((hills - 1.05 + uMist.z * 1.05) * 1.7, 0.0, 1.0);
          float d = smoothstep(top, top - 0.38, h) * smoothstep(0.0, 0.12, h) * step(0.02, top);
          if (d <= 0.0) return 0.0;
          float eat = puff(q * 0.0095) * 0.65; if (fine) eat += puff(q * 0.031 + 0.4) * 0.35; else eat += 0.17;
          return max(d - (1.0 - eat) * 0.72, 0.0) * 2.4;
        }
        void main() {
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          vec4 w = uInverse * vec4(vec3(vUv, texture2D(tDepth, vUv).r) * 2.0 - 1.0, 1.0); vec3 ray = w.xyz / w.w - uEye; float solid = length(ray); vec3 dir = ray / solid;
          bool low = uFog.z > 0.0; float floor1 = low ? uFog.x - 60.0 : uMist.x, roof = low ? uFog.x + uFog.y * 4.0 : uMist.y, thick = low ? uFog.z : uMist.w;
          float flatDir = abs(dir.y) < 1e-4 ? 1e-4 : dir.y, a = (floor1 - uEye.y) / flatDir, b = (roof - uEye.y) / flatDir, from = max(min(a, b), 0.0), to = min(max(a, b), min(solid, 9000.0));
          if (to <= from) return;
          float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), span = min(to - from, 2600.0), left = 1.0, t = from, reach = 0.0, sum = 0.0; vec3 color = vec3(0.0);
          float toSun = dot(dir, uSun), silver = 0.28 + 0.55 * pow(max(toSun, 0.0), 4.0) + 1.6 * pow(max(toSun, 0.0), 40.0);
          const int STEPS = 56;
          for (int i = 0; i < STEPS; i++) {
            float s0 = float(i) / float(STEPS), s1 = float(i + 1) / float(STEPS), t0 = span * s0 * s0, t1 = span * s1 * s1, dt = t1 - t0; vec3 p = uEye + dir * (from + mix(t0, t1, jitter));
            float d = low ? mist(p) : cloud(p, true); if (d <= 0.0) continue;
            float shade = low ? 0.35 : cloud(p + uSun * 9.0, false) + cloud(p + uSun * 26.0, false) * 1.6, h = low ? 0.6 : clamp((p.y - uMist.x) / (uMist.y - uMist.x), 0.0, 1.0);
            vec3 light = uLight * exp(-shade * 1.25) * silver * mountainSun(p + vec3(0.0, 4.0, 0.0)) + uSkyLight * (0.30 + 0.55 * h) + uLow * 0.10;
            float stop = 1.0 - exp(-d * thick * dt); color += left * stop * light; float at = from + mix(t0, t1, jitter); reach += left * stop * at; sum += left * stop; left *= 1.0 - stop;
            if (left < 0.01) break;
          }
          if (sum > 0.0) { reach /= sum; color = hazed(color / sum, uEye + dir * reach) * sum; }
          gl_FragColor = vec4(min(color, vec3(30.0)), left);
        }`,
    }));
    this.mix = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { tColor: { value: null }, tDepth: { value: null }, tClouds: { value: this.small.texture }, uTexel: { value: new THREE.Vector2() }, uNearFar, uOn: { value: 0 } }, vertexShader,
      fragmentShader: /* glsl */`
        varying vec2 vUv; uniform sampler2D tColor, tDepth, tClouds; uniform vec2 uTexel, uNearFar; uniform float uOn;
        float far(vec2 p) { float z = texture2D(tDepth, p).r * 2.0 - 1.0; return 2.0 * uNearFar.x * uNearFar.y / (uNearFar.y + uNearFar.x - z * (uNearFar.y - uNearFar.x)); }
        void main() {
          vec4 c = texture2D(tColor, vUv); 
          if (uOn > 0.5) {       // smooth out the grain, but not across the edges of solid things
            float here = far(vUv), sum = 0.0; vec4 m = vec4(0.0);
            for (int y = -1; y <= 2; y++) for (int x = -1; x <= 2; x++) { vec2 at = vUv + (vec2(x, y) - 0.5) * uTexel; float w = 1.0 / (0.02 + abs(far(at) - here) / here); m += texture2D(tClouds, at) * w; sum += w; }
            m /= sum; c.rgb = c.rgb * m.a + m.rgb;
          }
          gl_FragColor = c;
        }`,
    }));
  }
  setSize(w, h) { this.small.setSize(Math.ceil(w / 2), Math.ceil(h / 2)); }
  render(renderer, writeBuffer, readBuffer) {
    const on = shared.uFog.value.z > 0 || shared.uMist.value.w > 0, u = this.walk.material.uniforms, m = this.mix.material.uniforms;
    if (on) {
      u.tDepth.value = readBuffer.depthTexture;
      u.uInverse.value.multiplyMatrices(this.camera.matrixWorld, this.camera.projectionMatrixInverse);
      renderer.setRenderTarget(this.small); this.walk.render(renderer);
    }
    m.uOn.value = on ? 1 : 0; m.tColor.value = readBuffer.texture; m.tDepth.value = readBuffer.depthTexture;
    m.uTexel.value.set(1 / this.small.width, 1 / this.small.height); m.uNearFar.value.set(this.camera.near, this.camera.far);
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.mix.render(renderer);
  }
}
