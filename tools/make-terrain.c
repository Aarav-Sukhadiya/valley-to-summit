/* Makes assets/terrain.bin.gz: the shape of the mountains, worn down by simulated rain.
   Run tools/make-terrain.sh after changing route.json or anything here.

   Layout of the file (little endian): near heights NEAR*NEAR uint16, far heights FAR*FAR uint16 (both stored as
   differences along each row, which compresses far better), then NEAR/2*NEAR/2*4 bytes of masks:
   where water ran, how sheltered a spot is (hollows dark, ridges light), where soil settled, glacier. */
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define NEAR 2048
#define FAR 1024
#define NEAR_SIZE 4096.0f          /* metres */
#define FAR_SIZE 24576.0f
#define MIDDLE_Z -1000.0f          /* both maps are centred on x = 0, z = MIDDLE_Z */
#define LOW -100.0f                /* heights are stored between LOW and LOW + SPAN */
#define SPAN 1400.0f

static float near_[NEAR * NEAR], far_[FAR * FAR], ran[NEAR * NEAR], settled[NEAR * NEAR], ice[NEAR * NEAR], slope[NEAR * NEAR];

static float clampf(float v, float a, float b) { return v < a ? a : v > b ? b : v; }
static float smooth(float v, float a, float b) { float t = clampf((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
static float mix(float a, float b, float t) { return a + (b - a) * t; }

/* ---------- Noise ---------- */
static uint32_t hash(int x, int y, int s) {
  uint32_t h = (uint32_t)x * 374761393u + (uint32_t)y * 668265263u + (uint32_t)s * 2147483647u;
  h = (h ^ (h >> 13)) * 1274126177u; h ^= h >> 16; h *= 2246822519u; return h ^ (h >> 13);
}
static float corner(int x, int y, int s, float dx, float dy) { float a = hash(x, y, s) * (6.2831853f / 4294967296.0f); return cosf(a) * dx + sinf(a) * dy; }
static float noise(float x, float y, int s) {           /* about -1 to 1 */
  int ix = (int)floorf(x), iy = (int)floorf(y); float fx = x - ix, fy = y - iy;
  float u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  return 1.5f * mix(mix(corner(ix, iy, s, fx, fy), corner(ix + 1, iy, s, fx - 1, fy), u), mix(corner(ix, iy + 1, s, fx, fy - 1), corner(ix + 1, iy + 1, s, fx - 1, fy - 1), u), v);
}
static float fbm(float x, float y, int octaves, int s) { float a = 0.5f, t = 0; for (int i = 0; i < octaves; i++) { t += a * noise(x, y, s + i); a *= 0.5f; float nx = x * 1.6f - y * 1.2f; y = x * 1.2f + y * 1.6f; x = nx; } return t; }
/* Sharp crests: each finer layer only shows where the one before it is high. */
static float ridged(float x, float y, int octaves, int s) {
  float a = 0.5f, t = 0, w = 1;
  for (int i = 0; i < octaves; i++) {
    float n = 1 - fabsf(noise(x, y, s + i)); n *= n * w; w = clampf(n * 1.7f, 0, 1); t += n * a; a *= 0.48f;
    float nx = x * 1.62f - y * 1.18f; y = x * 1.18f + y * 1.62f; x = nx;
  }
  return t;
}

/* ---------- Route, river, lake and falls, from route.json ---------- */
static float route[512][3], river[512][3], wide_[64], lake[5], falls[5]; static int routes, rivers, knots = 1;
static int numbers(const char *text, const char *key, float *out, int most) {
  const char *p = strstr(text, key); int n = 0, depth = 0; p = strchr(p, ':') + 1;
  for (; *p; p++) {
    if (*p == '[' || *p == '{') depth++;
    else if (*p == ']' || *p == '}') { if (!--depth) break; }
    else if ((*p >= '0' && *p <= '9') || *p == '-') { char *e; if (n < most) out[n++] = strtof(p, &e); p = e - 1; }
  }
  return n;
}
/* Nearest point on a line: how far sideways, and the height there. */
static float beside(float (*line)[3], int n, float x, float z, float *height, float *along) {
  float best = 1e9f;
  for (int i = 0; i + 1 < n; i++) {
    float *a = line[i], *b = line[i + 1], dx = b[0] - a[0], dz = b[2] - a[2];
    float t = clampf(((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz), 0, 1), d = hypotf(x - a[0] - dx * t, z - a[2] - dz * t);
    if (d < best) { best = d; *height = mix(a[1], b[1], t); *along = (i + t) / knots; }
  }
  return best;
}
/* Rounds the corners: a Catmull-Rom curve through the points, as world.js does. */
static int curve(float (*line)[3], int n) {
  static float from[64][3]; memcpy(from, line, n * sizeof *from); int out = 0;
  for (int i = 0; i + 1 < n; i++) for (int s = 0; s < 6; s++, out++) for (int k = 0; k < 3; k++) {
    float t = s / 6.0f, a = from[i ? i - 1 : 0][k], b = from[i][k], c = from[i + 1][k], d = from[i + 2 < n ? i + 2 : n - 1][k];
    line[out][k] = 0.5f * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  }
  memcpy(line[out], from[n - 1], sizeof *from); return out + 1;
}
static float riverWidth(float at) { int i = (int)at; return mix(wide_[i], wide_[i + 1], at - i); }      /* half of it, in metres */
static float bump(float v, float a, float b, float soft) { return smooth(v, a - soft, a) * (1 - smooth(v, b, b + soft)); }

/* ---------- The mountains before the rain ---------- */
static float wild(float x, float z, int fine) {
  float wx = x + 260 * fbm(x / 900, z / 900, 3, 90), wz = z + 260 * fbm(x / 900, z / 900, 3, 95);
  float big = ridged(wx / 1900 + 3.1f, wz / 1900 + 1.7f, 6 + fine, 7), range = 0.5f + 0.5f * noise(x / 5200, z / 5200, 40);
  return -20 + big * (520 + 420 * range) + fbm(wx / 420, wz / 420, 5 + fine, 60) * 90;
}
static float land(float x, float z) {
  float h, along, d = beside(route, routes, x, z, &h, &along), w = wild(x, z, 2);
  if (z > -520) { float wl, at, rd = beside(river, rivers, x, z, &wl, &at) - riverWidth(at); d = mix(d, fminf(d, fmaxf(rd, 0) + 8), smooth(z, -520, -440)); }      /* the valley floor is as wide as path and river together */
  float off = smooth(d, 30, 260), real = z; z += off * (230 * noise(x / 420, z / 420, 400) + 90 * noise(x / 160, z / 160, 401));      /* nothing runs in straight lines */
  d *= 1 + off * (0.42f * noise(x / 300, real / 300, 402) + 0.16f * noise(x / 110, real / 110, 403));
  float ridge = bump(z, -1370, -1180, 90), peak = 1 - smooth(z, -1820, -1700), glacier = bump(z, -1700, -1440, 60), basin = bump(z, -930, -740, 80);
  float valley = smooth(z, -330, -120);
  w = mix(w, w * 0.5f - 40, ridge * (1 - smooth(d, 350, 800)));                         /* deep drops beside the ridge */
  w = mix(w, fmaxf(w, 40) * 0.72f, peak * (1 - smooth(d, 500, 1300)));                  /* nothing near the summit rivals it */
  w = mix(w, w * 0.62f + 20, smooth(z, -760, -380) * (1 - smooth(d, 500, 1100)));      /* low enough for the morning sun */
  w += 90 * (1 - ridge) * (1 - peak) * (1 - smooth(z, -900, -600)) * bump(d, 330, 700, 300);                         /* walls along the way */
  float inner = 14 + 34 * valley + 95 * glacier + 60 * basin - 10 * ridge, outer = 400 + 260 * valley - 170 * ridge + 260 * peak;
  if (real < -1958) h = 662;
  if (real > 60) { h = 6; d = fabsf(x) * (1 + off * (0.42f * noise(x / 300, real / 300, 402) + 0.16f * noise(x / 110, real / 110, 403))); w = mix(w, w * 0.45f, smooth(real, 60, 500)); }      /* the valley runs on behind the start, so the morning sun gets in */
  float t = clampf((d - inner) / (outer - inner), 0, 1);
  float shape = mix(t * t * (3 - 2 * t), 1 - powf(1 - t, 2.1f), fmaxf(ridge, peak));    /* ridge and summit fall away at once, valleys rise slowly */
  float rough = fbm(x / 120, real / 120, 6, 20) * 34 * smooth(d, 6, 90) * (1 - 0.7f * valley * (1 - smooth(d, 60, 200)));
  float arms = peak * 95 * (ridged(x / 330 + 9, z / 330, 5, 70) - 0.45f) * bump(d, 60, 420, 50);
  return mix(h, w, shape) + rough + arms;
}

/* ---------- Rain ---------- */
static uint64_t dice = 88172645463325252ull;
static float roll(void) { dice ^= dice << 13; dice ^= dice >> 7; dice ^= dice << 17; return (dice >> 40) / 16777216.0f; }
static void rain(float *map, int n, float cell, int drops, float strength, float *ranMap, float *settledMap) {
  enum { R = 3 }; int off[64]; float weight[64], sum = 0; int brush = 0;
  for (int y = -R; y <= R; y++) for (int x = -R; x <= R; x++) { float w = R - hypotf(x, y); if (w > 0) { off[brush] = y * n + x; weight[brush++] = w; sum += w; } }
  for (int i = 0; i < brush; i++) weight[i] /= sum;
  for (int k = 0; k < drops; k++) {
    float x = R + 1 + roll() * (n - 2 * R - 3), y = R + 1 + roll() * (n - 2 * R - 3), dx = 0, dy = 0, speed = 1, water = 1, load = 0;
    for (int life = 0; life < 70; life++) {
      int ix = (int)x, iy = (int)y, i = iy * n + ix; float u = x - ix, v = y - iy;
      float a = map[i], b = map[i + 1], c = map[i + n], d = map[i + n + 1];
      float gx = ((b - a) * (1 - v) + (d - c) * v) / cell, gy = ((c - a) * (1 - u) + (d - b) * u) / cell, h = (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
      dx = dx * 0.08f - gx * 0.92f; dy = dy * 0.08f - gy * 0.92f; float l = hypotf(dx, dy);
      if (l < 1e-5f) break;
      dx /= l; dy /= l; x += dx; y += dy;
      if (x < R + 1 || y < R + 1 || x > n - R - 2 || y > n - R - 2) break;
      ix = (int)x; iy = (int)y; u = x - ix; v = y - iy; int j = iy * n + ix;
      float next = (map[j] * (1 - u) + map[j + 1] * u) * (1 - v) + (map[j + n] * (1 - u) + map[j + n + 1] * u) * v, fall = (next - h) / cell;
      if (ranMap) ranMap[i] += water;
      float room = fmaxf(-fall, 0.01f) * speed * water * 4;
      if (load > room || fall > 0) {
        float drop = fall > 0 ? fminf(fall, load) : (load - room) * 0.28f; load -= drop; float put = drop * cell * (fall > 0 ? 0.5f : 0.8f); u = x - dx - (int)(x - dx); v = y - dy - (int)(y - dy);
        map[i] += put * (1 - u) * (1 - v); map[i + 1] += put * u * (1 - v); map[i + n] += put * (1 - u) * v; map[i + n + 1] += put * u * v;
        if (settledMap) settledMap[i] += put;
      } else {
        float take = fminf((room - load) * strength, -fall); load += take;
        for (int b2 = 0; b2 < brush; b2++) map[i + off[b2]] -= take * cell * weight[b2];
      }
      speed = sqrtf(fmaxf(0, speed * speed - fall * 4)); water *= 0.975f;
    }
  }
}
/* Loose rock slides until no slope is steeper than it can hold. */
static void slide(float *map, int n, float cell, float steep, int rounds) {
  for (int r = 0; r < rounds; r++) for (int y = 1; y < n - 1; y++) for (int x = 1; x < n - 1; x++) {
    int i = y * n + x, to = i; float low = map[i]; const int around[4] = { i - 1, i + 1, i - n, i + n };
    for (int k = 0; k < 4; k++) if (map[around[k]] < low) low = map[to = around[k]];
    float extra = map[i] - low - steep * cell; if (extra > 0) { map[i] -= extra * 0.3f; map[to] += extra * 0.3f; }
  }
}
static float sample(float *map, int n, float size, float x, float z) {       /* smooth (cubic B-spline), the same as in world.js */
  float u = clampf((x / size + 0.5f) * n - 0.5f, 1, n - 2.001f), v = clampf(((z - MIDDLE_Z) / size + 0.5f) * n - 0.5f, 1, n - 2.001f), h = 0; int i = (int)u, j = (int)v; u -= i; v -= j;
  float a[4] = { (1 - u) * (1 - u) * (1 - u) / 6, (3 * u * u * u - 6 * u * u + 4) / 6, (-3 * u * u * u + 3 * u * u + 3 * u + 1) / 6, u * u * u / 6 };
  float b[4] = { (1 - v) * (1 - v) * (1 - v) / 6, (3 * v * v * v - 6 * v * v + 4) / 6, (-3 * v * v * v + 3 * v * v + 3 * v + 1) / 6, v * v * v / 6 };
  for (int y = 0; y < 4; y++) for (int k = 0; k < 4; k++) h += a[k] * b[y] * map[(j + y - 1) * n + i + k - 1];
  return h;
}

/* ---------- What people come to see: put back after the rain ---------- */
static float finish(float x, float z, float h, float steep, float *glacierMask) {
  /* crags: steep rock breaks into ribs and ledges */
  float hard = smooth(steep, 0.7f, 1.5f), cx = x + 14 * noise(x / 50, z / 50, 500), cz = z + 14 * noise(x / 50, z / 50, 501);
  h += hard * (17 * (ridged(cx / 74, cz / 74, 5, 510) - 0.45f) + 7 * (ridged(cx / 24, cz / 24, 3, 520) - 0.45f)); { float ledge = h / 13 + 0.9f * noise(x / 70, z / 70, 530); h += hard * 0.9f * sinf(ledge * 6.2831853f) * (0.5f + 0.5f * noise(x / 90, z / 90, 531)); }
  float level, along, d = beside(route, routes, x, z, &level, &along);
  /* glacier: smooth ice with crevasses across it, but not under the visitor's feet */
  float gz = z + smooth(d, 15, 80) * 50 * noise(x / 60, z / 60, 410);
  float g = bump(gz, -1690, -1435, 25) * (1 - smooth(d + 18 * noise(x / 40, z / 40, 200), 85, 120));
  if (g > 0) {
    h = mix(h, level + d * 0.05f + fbm(x / 60, z / 60, 3, 210) * 5 - 1, g * 0.92f);
    float bend = z / 26 + (x + 10) * (x + 10) / 5200 + 0.8f * noise(x / 45, z / 45, 220), gap = fabsf(bend - floorf(bend) - 0.5f), open = smooth(noise(x / 50, floorf(bend) * 7.3f, 230), -0.15f, 0.35f);
    h -= 15 * open * g * (1 - smooth(gap, 0.03f, 0.10f)) * smooth(d, 7, 13);
  }
  *glacierMask = g;
  /* the falls: a round hollow with cliffs at the back */
  float fx = x - falls[0], fz = z - falls[1], r = hypotf(fx, fz), back = smooth(-fz / (r + 0.01f), -0.25f, 0.3f), rim = falls[2] + 4.5f * noise(x / 13, z / 13, 300) + 1.6f * noise(x / 5, z / 5, 301);
  float top = falls[3] - 0.7f + fabsf(fx) * 0.24f * smooth(fabsf(fx), 21, 44) + 4 * noise(x / 16, z / 16, 310) * smooth(fabsf(fx), 20, 30) + 1.0f * noise(x / 5, 3, 311);
  float step = 0.20f * smooth(r, rim - 4, rim) + 0.66f * smooth(r, rim + 2, rim + 9) + 0.14f * smooth(r, rim + 11, rim + 16);
  float hollow = mix(falls[4] - 2.2f + 3.2f * smooth(r, falls[2] - 12, falls[2] - 2), top, step * back);
  h = mix(hollow, h, mix(smooth(r, falls[2] + 6, falls[2] + 38), smooth(r, falls[2] + 26, falls[2] + 75), back));
  /* open ground between the path and the falls */
  float s = clampf(((x + 6) * 68 + (z + 500) * -60) / (68 * 68 + 60 * 60), 0, 1), sx = mix(-6, falls[0], s), sz = mix(-500, falls[1], s), wide = hypotf(x - sx, z - sz);
  if (r > falls[2] - 3) h = mix(fminf(h, mix(80.5f, falls[4] + 1.2f, smooth(s, 0.05f, 0.62f))), h, smooth(wide, 20, 46));
  /* the lake */
  float lx = (x - lake[0]) / lake[2], lz = (z - lake[1]) / lake[3], e = hypotf(lx, lz) + 0.10f * fbm(x / 45, z / 45, 3, 320);
  float shore = lake[4] + 0.35f + (e - 1) * 9;
  if (e < 1) h = lake[4] + 0.35f - 16 * smooth(1 - e, 0, 0.55f) - 3 * (1 - e);
  else h = mix(mix(shore, fmaxf(h, shore), smooth(e, 1, 1.5f)), h, smooth(e, 1.4f, 2.1f));
  /* the path */
  float foot = smooth(d, 1.8f, 9 + 26 * smooth(fabsf(h - level), 0, 25)); h = mix(level + 0.12f * noise(x / 3, z / 3, 330), h, foot);
  if (e < 1.0f) h = mix(h, fminf(h, lake[4] + 0.35f - 16 * smooth(1 - e, 0, 0.55f) - 3 * (1 - e)), smooth(d, 2.5f, 6));      /* water comes right up to it */
  /* the ice cave's floor, slightly hollow */
  h = mix(level - 0.15f + 0.012f * d * d + 0.25f * noise(x / 3.5f, z / 3.5f, 351) * smooth(d, 1, 4), h, 1 - bump(z, -1636, -1562, 14) * (1 - smooth(d, 10, 17)));
  /* a level shelf for the high camp */
  h = mix(497.4f + 0.2f * noise(x / 4, z / 4, 350), h, smooth(hypotf(x - 4.5f, z + 1807), 10, 21));
  /* the summit: one small top, with sharp ridges running down from it and nothing higher around */
  { float *top1 = route[routes - 1], sx1 = x - top1[0], sz1 = z - top1[2], far1 = hypotf(sx1, sz1), way = atan2f(sz1, sx1), ribs1 = powf(0.5f + 0.5f * cosf(way * 3 + 0.5f + 0.5f * noise(x / 30, z / 30, 610)), 2);
    float fall = 1.0f * far1 * smooth(far1, 3.0f, 15) * mix(0.95f, 0.42f, ribs1), cone = top1[1] - 0.0f - fall + 2.4f * (ridged(x / 13, z / 13, 4, 620) - 0.45f) * smooth(far1, 5, 16);
    float mine = smooth(d, 2.5f, 7); if (far1 < 160) h = mix(mix(h, mix(fminf(h, cone), cone, 1 - smooth(far1, 20, 55)), mine), h, smooth(far1, 60, 150)); { float most = top1[1] - 0.12f * far1 + 500 * smooth(far1, 130, 420); if (far1 > 6 && h > most) h = most; } }
  /* the river bed */
  float wl, at, rd = beside(river, rivers, x, z, &wl, &at), w = riverWidth(at) * (1 + 0.16f * noise(x / 34, z / 34, 340)) + 1.2f * noise(x / 9, z / 9, 341);
  if (r > falls[2] - 4 || z > falls[1]) { float bed = wl - 2.4f * (1 - smooth(rd, w * 0.30f, w)) + 0.9f * smooth(rd, w, w + 5) + 0.5f * noise(x / 6, z / 6, 342) * smooth(rd, w * 0.4f, w * 0.8f) * (1 - smooth(rd, w, w + 4)); if (at < 4 || at > 5) h = mix(bed, h, smooth(rd, w + 1, w + 13 + 9 * smooth(at, 9, 12))); }
  return h;
}

static void store(FILE *f, float *map, int n) {
  uint16_t *row = malloc(n * 2);
  for (int y = 0; y < n; y++) { uint16_t before = 0; for (int x = 0; x < n; x++) { uint16_t v = (uint16_t)clampf((map[y * n + x] - LOW) / SPAN * 65535 + 0.5f, 0, 65535); row[x] = v - before; before = v; } fwrite(row, 2, n, f); }
  free(row);
}
int main(int argc, char **argv) {
  static char text[20000]; FILE *in = fopen(argv[1], "rb"); fread(text, 1, sizeof text - 1, in); fclose(in);
  routes = numbers(text, "\"route\"", route[0], 192) / 3; { static float four[256]; rivers = numbers(text, "\"river\"", four, 256) / 4; for (int i = 0; i < rivers; i++) { memcpy(river[i], four + i * 4, 12); wide_[i] = four[i * 4 + 3]; } wide_[rivers] = wide_[rivers - 1]; } numbers(text, "\"lake\"", lake, 5); numbers(text, "\"falls\"", falls, 5);
  routes = curve(route, routes); knots = 6; rivers = curve(river, rivers);

  float cell = FAR_SIZE / FAR;
  #pragma omp parallel for schedule(dynamic, 8)
  for (int j = 0; j < FAR; j++) for (int i = 0; i < FAR; i++) far_[j * FAR + i] = wild((i + 0.5f) * cell - FAR_SIZE / 2, (j + 0.5f) * cell - FAR_SIZE / 2 + MIDDLE_Z, 0);
  rain(far_, FAR, cell, 300000, 0.2f, NULL, NULL); slide(far_, FAR, cell, 1.1f, 10);
  cell = NEAR_SIZE / NEAR;
  #define X ((i + 0.5f) * cell - NEAR_SIZE / 2)
  #define Z ((j + 0.5f) * cell - NEAR_SIZE / 2 + MIDDLE_Z)
  #pragma omp parallel for schedule(dynamic, 8)
  for (int j = 0; j < NEAR; j++) for (int i = 0; i < NEAR; i++) near_[j * NEAR + i] = land(X, Z);
  rain(near_, NEAR, cell, 1500000, 0.3f, ran, settled);
  slide(near_, NEAR, cell, 2.0f, 12);
  for (int j = 4; j < NEAR - 4; j++) for (int i = 4; i < NEAR - 4; i++) slope[j * NEAR + i] = hypotf(near_[j * NEAR + i + 4] - near_[j * NEAR + i - 4], near_[(j + 4) * NEAR + i] - near_[(j - 4) * NEAR + i]) / (8 * cell);
  #pragma omp parallel for schedule(dynamic, 8)
  for (int j = 0; j < NEAR; j++) for (int i = 0; i < NEAR; i++) {
    float *h = near_ + j * NEAR + i, edge = fminf(fminf(i, NEAR - 1 - i), fminf(j, NEAR - 1 - j)) * cell;
    *h = finish(X, Z, *h, slope[j * NEAR + i], ice + j * NEAR + i); *h = mix(sample(far_, FAR, FAR_SIZE, X, Z), *h, smooth(edge, 20, 520));
  }
  /* take the creases out of the ground beside the path */
  for (int round = 0; round < 3; round++) { memcpy(slope, near_, sizeof near_);
    #pragma omp parallel for schedule(dynamic, 8)
    for (int j = 520; j < 1600; j++) for (int i = 930; i < 1120; i++) { float *s = slope + j * NEAR + i, l, a, soft = 1 - smooth(beside(route, routes, X, Z, &l, &a), 22, 34); if (Z < -1690 || Z > -1440) near_[j * NEAR + i] = mix(*s, (s[0] * 4 + (s[-1] + s[1] + s[-NEAR] + s[NEAR]) * 2 + s[-NEAR - 1] + s[-NEAR + 1] + s[NEAR - 1] + s[NEAR + 1]) / 16, soft); } }
  /* sheltered: how far a spot lies below the average around it */
  static double table[(NEAR + 1) * (NEAR + 1)];
  for (int j = 0; j < NEAR; j++) for (int i = 0; i < NEAR; i++) table[(j + 1) * (NEAR + 1) + i + 1] = near_[j * NEAR + i] + table[j * (NEAR + 1) + i + 1] + table[(j + 1) * (NEAR + 1) + i] - table[j * (NEAR + 1) + i];
  FILE *out = fopen(argv[2], "wb"); store(out, near_, NEAR); store(out, far_, FAR);
  for (int j = 0; j < NEAR; j += 2) for (int i = 0; i < NEAR; i += 2) {
    float open = 0; const int sizes[3] = { 3, 9, 28 };
    for (int k = 0; k < 3; k++) {
      int s = sizes[k], a = i - s < 0 ? 0 : i - s, b = i + s > NEAR ? NEAR : i + s, c = j - s < 0 ? 0 : j - s, d = j + s > NEAR ? NEAR : j + s;
      float mean = (table[d * (NEAR + 1) + b] - table[c * (NEAR + 1) + b] - table[d * (NEAR + 1) + a] + table[c * (NEAR + 1) + a]) / ((b - a) * (d - c)); open += clampf((near_[j * NEAR + i] - mean) / (s * 0.55f), -1, 1) / 3;
    }
    float w = 0, m = 0; for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) { w += ran[(j + y) * NEAR + i + x] / 4; m += settled[(j + y) * NEAR + i + x] / 4; }
    uint8_t px[4] = { 255 * clampf(log2f(1 + w) / 9, 0, 1), 255 * clampf(0.5f + open * 0.9f, 0, 1), 255 * clampf(m / 6, 0, 1), 255 * ice[j * NEAR + i] }; fwrite(px, 1, 4, out);
  }
  fclose(out);
  if (argc > 3) { /* a shaded picture, to check the shape without opening the page */
    FILE *p = fopen(argv[3], "wb"); fprintf(p, "P5 %d %d 255\n", NEAR, NEAR);
    for (int j = 0; j < NEAR; j++) for (int i = 0; i < NEAR; i++) { int a = i ? i - 1 : 0, b = j ? j - 1 : 0; float gx = (near_[j * NEAR + i] - near_[j * NEAR + a]) / cell, gz = (near_[j * NEAR + i] - near_[b * NEAR + i]) / cell; fputc((int)(255 * clampf((0.6f + gx * 0.6f + gz * 0.4f) / sqrtf(1 + gx * gx + gz * gz), 0, 1)), p); }
    fclose(p);
  }
  float lo = 1e9f, hi = -1e9f, fhi = -1e9f; for (int i = 0; i < NEAR * NEAR; i++) { lo = fminf(lo, near_[i]); hi = fmaxf(hi, near_[i]); } for (int i = 0; i < FAR * FAR; i++) fhi = fmaxf(fhi, far_[i]);
  printf("near %.0f to %.0f m, far up to %.0f m\n", lo, hi, fhi);
  for (float z = 40; z > -2600; z -= 120) { printf("z %5.0f: ", z); for (float x = -900; x <= 900; x += 150) printf("%5.0f", sample(near_, NEAR, NEAR_SIZE, x, z)); printf("\n"); }
}
