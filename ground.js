// The ground: rings of triangles around the camera, fine nearby and coarse far away, shaped by the height maps on the graphics card.
import * as THREE from 'three';
import { alpine, shadowTwin, shared } from './air.js';
import { heightGLSL, slopeGLSL, LAKE, SUMMIT } from './world.js';

// ---------- Settings ----------
const CELLS = 192;                     // squares along each ring; a multiple of 8
const FINEST = 0.5;                    // metres per square nearby; doubles with every ring
const RINGS = 9;

// Which ground is where. Plants use it too, so grass only grows on grass. Gives (grass, forest floor, rock, snow).
export const groundKindGLSL = /* glsl */`
  vec4 groundKind(vec2 p, float y, vec2 slope, vec4 mask, float rough) {
    float steep = length(slope), wild = rough - 0.5;
    float rock = smoothstep(0.66, 1.0, steep + wild * 0.55 + smoothstep(230.0, 330.0, y) * 0.12);
    float line = y + wild * 70.0 + (mask.g - 0.5) * -46.0 + clamp(slope.y, -1.0, 1.0) * -14.0;      // snow lies lower in hollows and on slopes away from the sun
    float snow = smoothstep(255.0, 335.0, line) * (1.0 - smoothstep(0.85, 1.45, steep + wild * 0.5 - smoothstep(360.0, 600.0, y) * 0.35));
    snow = max(snow, smoothstep(0.25, 0.6, mask.a));
    float bare = max(smoothstep(195.0, 262.0, y + wild * 60.0), smoothstep(0.5, 0.85, mask.b) * smoothstep(60.0, 160.0, y) * 0.22);      // scree above the meadows
    float woods = smoothstep(14.0, 40.0, y + wild * 14.0) * (1.0 - smoothstep(150.0, 200.0, y + wild * 60.0)) * (1.0 - bare);
    return vec4((1.0 - woods) * (1.0 - bare) * (1.0 - rock), woods * (1.0 - rock), rock, snow);
  }
`;

export function makeGround({ grass, dirt, rock, scree, snowNormal }) {
  // One ring, in whole squares. The hole for the next finer ring moves by one square, so there are four versions, plus one without a hole.
  const N = CELLS + 1, places = new Float32Array(N * N * 3), H = CELLS / 2;
  for (let z = 0, i = 0; z < N; z++) for (let x = 0; x < N; x++) { places[i++] = x - H; places[i++] = 0; places[i++] = z - H; }
  const position = new THREE.BufferAttribute(places, 3), up = new THREE.BufferAttribute(new Float32Array(N * N * 3).map((_, i) => i % 3 === 1 ? 1 : 0), 3);
  const shape = (hx, hz) => {
    const index = [], Q = CELLS / 4;
    for (let z = 0; z < CELLS; z++) for (let x = 0; x < CELLS; x++) {
      const cx = x - H, cz = z - H;
      if (hx !== null && cx >= hx - Q && cx < hx + Q && cz >= hz - Q && cz < hz + Q) continue;
      const a = z * N + x, b = a + 1, c = a + N, d = c + 1;
      (x + z) % 2 ? index.push(a, c, b, b, c, d) : index.push(a, c, d, a, d, b);
    }
    const g = new THREE.BufferGeometry().setAttribute('position', position).setAttribute('normal', up);
    g.setIndex(index);
    return g;
  };
  const full = shape(null, null), holed = [[shape(0, 0), shape(0, 1)], [shape(1, 0), shape(1, 1)]];

  const options = {
    head: `uniform vec3 uRing; ${heightGLSL}`,
    // Along the outer edge the squares fold into the next ring's bigger ones, so no gaps show.
    body: /* glsl */`{
      vec2 p = uRing.xy + position.xz * uRing.z, big = vec2(uRing.z * 2.0), rest = mod(p, big);
      float fold = smoothstep(${(H * 0.80).toFixed(1)}, ${(H * 0.98).toFixed(1)}, max(abs(position.x), abs(position.z)));
      p -= rest * fold * step(0.001, rest) * vec2(1.0);
      transformed = vec3(p.x, groundHeight(p), p.y); }`,
    top: /* glsl */`${slopeGLSL} ${groundKindGLSL}
      uniform sampler2D tGrass, tGrassN, tDirt, tDirtN, tRock, tRockN, tScree, tSnowN; uniform vec3 uWalker;
      vec3 gBump = vec3(0.0); vec2 gSlope; float gSnow, gIce;
      vec3 unpackN(vec4 t) { return t.xyz * 2.0 - 1.0; }
      // The relief of crags, too fine for the land's own shape: sharp ribs and ledges, in metres. Also says how deep in a crack a spot is.
      float crag(vec3 p) { float a = 0.55, t = 0.0, w = 1.0; p.y *= 0.55; p += 0.5 * vec3(noise3(p * 1.3), noise3(p * 1.3 + 5.0), noise3(p * 1.3 + 11.0)); for (int i = 0; i < 4; i++) { float n = 1.0 - abs(noise3(p) * 2.0 - 1.0); n *= n; t += a * n * w; w = clamp(n * 1.6, 0.3, 1.0); a *= 0.5; p = p.zxy * 2.13 + 7.7; } return t; }
      // Two sizes of the same picture, so it doesn't visibly repeat.
      vec3 twice(sampler2D t, vec2 p, float s, float far) { return mix(texture2D(t, p * s).rgb, texture2D(t, p.yx * s * 0.137 + 0.31).rgb, 0.35 + 0.5 * far); }`,
    paint: /* glsl */`{
      vec2 p = vWorldP.xz; float d = length(vWorldP - uEye), far = smoothstep(25.0, 260.0, d), close = 1.0 - smoothstep(18.0, 90.0, d);
      vec4 mask = groundMask(p); gSlope = groundSlope(p);
      float rough = fbm2(p * 0.045) * 0.65 + noise2(p * 0.9) * 0.2 + noise2(p * 0.011) * 0.22;
      vec4 kind = groundKind(p, vWorldP.y, gSlope, mask, rough);
      vec3 n = normalize(vec3(-gSlope.x, 1.0, -gSlope.y));
      // rock from three sides, because it is steep
      vec3 w = pow(abs(n), vec3(5.0)); w /= w.x + w.y + w.z; vec3 q = vWorldP * 0.145, r = vWorldP.yzx * 0.021 + 0.37; r = r.zxy;
      vec3 stone = texture2D(tRock, q.zy).rgb * w.x + texture2D(tRock, q.xz).rgb * w.y + texture2D(tRock, q.xy).rgb * w.z;
      vec3 big = texture2D(tRock, r.zy).rgb * w.x + texture2D(tRock, r.xz).rgb * w.y + texture2D(tRock, r.xy).rgb * w.z;
      vec3 v3 = vWorldP * 0.0052 + 0.61, huge = texture2D(tRock, v3.zy).rgb * w.x + texture2D(tRock, v3.xz).rgb * w.y + texture2D(tRock, v3.xy).rgb * w.z;
      stone = mix(stone, big, 0.40 + 0.35 * far); stone *= mix(1.0, 0.35 + 2.4 * dot(huge, vec3(0.33)), 0.75); float grey = dot(stone, vec3(0.4, 0.4, 0.2));
      // ribs and cracks of real rock, at two sizes
      vec3 ribs = vec3(0.0); float hollow = 0.55, craggy = max(kind.z, 0.0);
      if (craggy > 0.02) {
        vec3 c1 = vWorldP * 0.040, c2 = vWorldP * 0.23; float e = 0.05, h0 = crag(c1); hollow = h0; ribs = vec3(crag(c1 + vec3(e, 0, 0)), crag(c1 + vec3(0, e, 0)), crag(c1 + vec3(0, 0, e))) - h0; ribs *= 0.95 / e * 0.60;
        if (d < 170.0) { float near1 = 1.0 - smoothstep(60.0, 170.0, d), k0 = crag(c2); ribs += (vec3(crag(c2 + vec3(e, 0, 0)), crag(c2 + vec3(0, e, 0)), crag(c2 + vec3(0, 0, e))) - k0) / e * 0.42 * near1; hollow = mix(hollow, hollow * 0.6 + k0 * 0.4, near1); }
        ribs -= n * dot(ribs, n);
      }
      float strata = noise2(vec2(vWorldP.y * 0.11 + rough * 4.0 + dot(p, vec2(0.02, 0.013)), 3.0)) * 0.6 + noise2(vec2(vWorldP.y * 0.5 + rough * 7.0, 9.0)) * 0.4, stain = noise2(vec2(dot(p, vec2(0.8, -0.6)) * 0.30, vWorldP.y * 0.018));
      stain = mix(stain, 0.5, w.y); strata = mix(strata, 0.5, w.y);
      stone = mix(vec3(grey), stone, 0.45) * mix(vec3(0.80, 0.84, 0.92), vec3(1.42, 1.32, 1.18), smoothstep(0.25, 0.75, strata) * 0.75 + 0.1) * mix(0.50, 1.35, smoothstep(0.16, 0.74, hollow)) * (0.72 + 0.42 * stain);
      // lichen and grass on ledges, below the snow
      stone = mix(stone, vec3(0.13, 0.145, 0.05) * (0.6 + grey), smoothstep(0.55, 0.85, n.y + (rough - 0.5) * 0.7 - ribs.y * 0.1) * (1.0 - smoothstep(180.0, 290.0, vWorldP.y)) * 0.6);
      vec3 meadow = twice(tGrass, p, 0.22, far); float m = dot(meadow, vec3(0.3, 0.6, 0.1));
      vec3 green = mix(vec3(0.115, 0.165, 0.035), vec3(0.215, 0.225, 0.065), smoothstep(0.36, 0.85, rough + smoothstep(120.0, 240.0, vWorldP.y) * 0.35));
      meadow = green * (0.35 + 3.4 * m);
      vec3 soil = twice(tDirt, p, 0.24, far); float s = dot(soil, vec3(0.33));
      vec3 needles = mix(mix(vec3(s), soil, 0.55) * vec3(0.62, 0.50, 0.36), vec3(0.055, 0.085, 0.02) * (0.5 + 5.0 * s), smoothstep(0.42, 0.62, noise2(p * 0.35) * 0.6 + noise2(p * 1.7) * 0.4));      // needles with moss
      needles = mix(needles, vec3(0.028, 0.045, 0.018), smoothstep(150.0, 700.0, d) * 0.9);      // far away: the tree tops hide it
      vec3 loose = twice(tScree, p, 0.26, far); vec3 scree = mix(loose * vec3(1.75, 1.68, 1.58), stone, 0.22);
      vec3 c = scree; c = mix(c, meadow, kind.x); c = mix(c, needles, kind.y); c = mix(c, stone, kind.z);
      // gullies: loose stones where water runs
      float gully = smoothstep(0.50, 0.85, mask.r) * smoothstep(0.12, 0.4, length(gSlope)); c = mix(c, scree * 0.8, gully * 0.7 * (1.0 - kind.z));
      // the trodden path
      float trail = 1.0 - smoothstep(0.35, 1.15, abs(uvPath(p)) + (noise2(p * 2.2) - 0.5) * 0.7); trail *= 1.0 - smoothstep(330.0, 345.0, vWorldP.y);
      c = mix(c, mix(vec3(s), soil, 0.6) * vec3(1.05, 0.95, 0.80), trail * 0.85);
      // wet stones on the shores
      float bank = (texture2D(uPath, vec2(p.x + 160.0, p.y + 2000.0) / vec2(320.0, 2100.0)).g - 0.25) * 32.0 + (noise2(p * 0.35) - 0.5) * 5.0 + (noise2(p * 1.6) - 0.5) * 1.6;      // metres from the river
      float shore = max(LAKE_SHORE(p, vWorldP.y), p.y < 100.0 && p.y > -760.0 ? 1.0 - smoothstep(1.5, 4.5, bank) : 0.0), damp1 = p.y < 100.0 && p.y > -760.0 ? 1.0 - smoothstep(-0.5, 1.5, bank) : 0.0; c = mix(c, scree * vec3(0.86, 0.84, 0.78) * (1.0 - 0.45 * damp1), shore); wet = max(shore * 0.25, damp1 * 0.6);
      gSnow = max(kind.w * (1.0 - trail * 0.3), 0.0); gIce = mask.a;
      float drift = 0.94 + 0.10 * noise2(p * 0.12) - 0.05 * noise2(p * 1.3);
      vec3 white = vec3(0.83, 0.885, 0.955) * drift;
      float depthIce = gIce * smoothstep(0.46, 0.22, mask.g); white = mix(white, vec3(0.13, 0.42, 0.62), depthIce * 0.85); glow += vec3(0.01, 0.10, 0.17) * depthIce * uSkyLight.b;
      white = mix(white, vec3(0.62, 0.78, 0.90), gIce * smoothstep(0.58, 0.72, fbm2(p * vec2(0.05, 0.16))) * 0.6);      // bare blue ice between the snow
      // the ice cave's floor takes on the blue of its walls
      float cave = smoothstep(-1636.0, -1622.0, p.y) * (1.0 - smoothstep(-1578.0, -1562.0, p.y)) * (1.0 - smoothstep(9.0, 12.0, uvCave(p)));
      float grit = cave * smoothstep(0.36, 0.62, fbm2(p * vec2(0.55, 0.22) + 3.0) + 0.18 * (1.0 - smoothstep(0.0, 4.0, uvCave(p))));      // stones and grit melted out of the ice
      white = mix(white, mix(vec3(0.20, 0.40, 0.50), loose * 0.75, grit), cave); glow += vec3(0.010, 0.060, 0.095) * cave * (1.0 - 0.8 * grit) * (0.7 + 0.6 * noise2(p * 0.4) + 0.5 * uPulse); wet = max(wet, cave * 0.45);
      diffuseColor.rgb = mix(c, white, gSnow) * mix(0.62, 1.12, smoothstep(0.15, 0.75, mask.g));
      float sparkle = step(0.9975, hash3(floor(vWorldP * 150.0) + floor(normalize(vWorldP - uEye) * 90.0))) * close * gSnow; glow += uLight * sparkle * 0.55 * mountainSun(vWorldP);
      // fine relief
      vec3 bg = unpackN(texture2D(tGrassN, p * 0.22)), bd = unpackN(texture2D(tDirtN, p * 0.24)), bs = unpackN(texture2D(tSnowN, p * 0.16)) * 0.8 + unpackN(texture2D(tSnowN, p.yx * 0.021)) * 0.8;
      vec3 flat1 = vec3(mix(bd.xy * 1.1, bg.xy, kind.x + kind.y * 0.3), 0.0); flat1.xy = mix(flat1.xy, bs.xy * 0.75, gSnow) * (1.0 - 0.6 * far);
      vec3 tx = unpackN(texture2D(tRockN, q.zy)), ty = unpackN(texture2D(tRockN, q.xz)), tz = unpackN(texture2D(tRockN, q.xy)), ux = unpackN(texture2D(tRockN, r.zy)), uy = unpackN(texture2D(tRockN, r.xz)), uz = unpackN(texture2D(tRockN, r.xy));
      tx.xy = tx.xy * (1.0 - 0.5 * far) + ux.xy; ty.xy = ty.xy * (1.0 - 0.5 * far) + uy.xy; tz.xy = tz.xy * (1.0 - 0.5 * far) + uz.xy;
      vec3 stoneBump = vec3(0.0, tx.y, tx.x) * w.x + vec3(ty.x, 0.0, ty.y) * w.y + vec3(tz.x, tz.y, 0.0) * w.z;
      gBump = mix(vec3(flat1.x, 0.0, flat1.y), stoneBump * 1.25 - ribs * 0.62, max(kind.z, 0.35 * (1.0 - kind.x - kind.y)) * (1.0 - gSnow)); }`,
    bump: /* glsl */`{ vec3 n = normalize(vec3(-gSlope.x, 1.0, -gSlope.y) + gBump * 0.9);
      normal = normalize((viewMatrix * vec4(n, 0.0)).xyz); roughnessFactor = mix(0.97, 0.62, gSnow) - wet; }`,
    uniforms: {
      tGrass: { value: grass.map }, tGrassN: { value: grass.normalMap }, tDirt: { value: dirt.map }, tDirtN: { value: dirt.normalMap },
      tRock: { value: rock.map }, tRockN: { value: rock.normalMap }, tScree: { value: scree }, tSnowN: { value: snowNormal }, uPath: shared.uPath,
    },
  };
  // How far a spot is from the path, from a small picture made in air.js.
  options.top = options.top.replace('vec3 gBump', `uniform sampler2D uPath; float uvPath(vec2 p) { vec2 at = vec2(p.x + 160.0, p.y + 2000.0) / vec2(320.0, 2100.0); return any(lessThan(at, vec2(0.0))) || any(greaterThan(at, vec2(1.0))) ? 9.0 : texture2D(uPath, at).r * 8.0; }
      float uvCave(vec2 p) { return abs(p.x + 14.0); }
      float LAKE_SHORE(vec2 p, float y) { vec2 e = (p - vec2(${LAKE.x}.0, ${LAKE.z}.0)) / vec2(${LAKE.rx}.0, ${LAKE.rz}.0); return (1.0 - smoothstep(1.25, 1.4, length(e))) * (1.0 - smoothstep(0.2, 1.5, y - ${LAKE.level.toFixed(1)} + 1.4 * (noise2(p * 0.4) - 0.5))); }
      vec3 gBump`);

  const group = new THREE.Group(), rings = [];
  for (let k = 0; k < RINGS; k++) {
    const uRing = { value: new THREE.Vector3(0, 0, FINEST * 2 ** k) }, own = { ...options, uniforms: { ...options.uniforms, uRing } };
    const mesh = new THREE.Mesh(k ? holed[0][0] : full, alpine(new THREE.MeshStandardMaterial({ roughness: 0.95 }), own));
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    if (k < 3) { mesh.castShadow = true; mesh.customDepthMaterial = shadowTwin(own, { side: THREE.DoubleSide }); }
    group.add(mesh);
    rings.push({ mesh, uRing });
  }
  return {
    group,
    follow(x, z) {
      let finer = null;
      rings.forEach(({ mesh, uRing }, k) => {
        const size = FINEST * 2 ** k, cx = Math.floor(x / size / 2) * 2, cz = Math.floor(z / size / 2) * 2;      // in squares of this ring
        if (k) mesh.geometry = holed[finer[0] / 2 - cx][finer[1] / 2 - cz];
        uRing.value.set(cx * size, cz * size, size);
        finer = [cx, cz];
      });
    },
  };
}
