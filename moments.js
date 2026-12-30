// Moments: stay at a viewpoint for a little while and something happens there. It fades when you walk on,
// and comes round again for someone who stays.
import * as THREE from 'three';
import { shared } from './air.js';
import { lerp, smoothstep } from './world.js';

// ---------- Settings ----------
export const ON = !new URLSearchParams(location.search).has('calm');      // ?calm turns them off
const PATIENCE = 1.2;                  // seconds you have to linger
const REST = 14;                       // seconds before it comes round again

const V = (x, y, z) => new THREE.Vector3(x, y, z);
// One for each viewpoint, in the same order as STOPS. length: seconds. The rest say how strongly each thing joins in:
// clear: mist parts. gust: wind. pollen, bow (rainbow), calm (lake), ring (drops on the lake), pulse (ice), aurora, meteors, snow.
// flock: [x, y, z, radius, seconds per round] where the choughs gather. eagle: the way it passes.
const CUES = [
  { length: 16, gust: 0.7, flock: [10, 40, -60, 34, 12] },
  { length: 20, clear: 0.75, gust: 0.4, pollen: 1, flock: [26, 22, -140, 26, 11] },
  { length: 18, gust: 0.55, pollen: 1 },
  { length: 22, bow: 1, gust: 0.3 },
  { length: 26, calm: 1, ring: true, flock: [40, 176, -880, 34, 13] },
  { length: 18, gust: 0.8, flock: [-30, 206, -960, 32, 11] },
  { length: 17, gust: 0.5, eagle: [V(120, 325, -1440), V(56, 309, -1350), V(26, 303.6, -1306), V(24, 305, -1284), V(70, 322, -1250)] },
  { length: 18, gust: 1, snow: 0.55 },
  { length: 18, pulse: 1 },
  { length: 20, gust: 0.35, lamp: 0.5, meteors: false },
  { length: 34, aurora: 1, meteors: true, gust: 0.5 },
];
const HOME = [-20, 330, -1360, 46, 17];                 // where the choughs circle otherwise
const FLOCK_BY_PLACE = [[60, [40, 58, -150, 50, 17]], [-420, [-40, 120, -420, 60, 19]], [-800, [30, 196, -900, 60, 18]], [-1300, HOME]];

export function makeMoments({ lake, falls, camp, pollen, snow }) {
  let current = -1, waited = 0, when = -1, held = 0; const flock = [...FLOCK_BY_PLACE[0][1]];
  const now = { clear: 0, gust: 0, aurora: 0, eagle: 0 }, curves = CUES.map(c => c.eagle && new THREE.CatmullRomCurve3(c.eagle));
  let from = 0;
  return {
    now, flock,
    pass: (time, out) => { const c = curves[6]; return c.getPoint(THREE.MathUtils.clamp((time - from) / CUES[6].length, 0, 1), out); },
    update(tour, z, time, seconds, still) {
      const here = ON && !still && tour.hold > 0.92 ? tour.index : -1;
      if (here !== current && (here >= 0 || held < 0.02)) { current = here; waited = 0; when = -1; }
      const cue = CUES[current];
      if (here >= 0) {
        waited += seconds;
        if (when < 0 && waited > PATIENCE) { when = 0; from = time; }
        if (when >= 0) { when += seconds; if (when > cue.length + REST) { when = 0; from = time; } }
      }
      const power = when < 0 || !cue ? 0 : smoothstep(when, 0, 4) * (1 - smoothstep(when, cue.length - 4, cue.length));
      held = here >= 0 ? lerp(held, power, 1 - Math.exp(-seconds * 3)) : held * Math.exp(-seconds * 1.2);
      const strength = name => (cue?.[name] ?? 0) * held;
      now.clear = strength('clear'); now.aurora = strength('aurora'); now.eagle = cue?.eagle ? held : 0;
      const wander = 0.10 + 0.08 * Math.sin(time * 0.23) + 0.06 * Math.sin(time * 0.61 + 1);
      now.gust = wander + strength('gust') * (0.75 + 0.25 * Math.sin(time * 1.1));
      shared.uGust.value = now.gust;
      shared.uPulse.value = strength('pulse');
      shared.uMeteor.value = cue?.meteors && when > 5 && held > 0.05 ? (when - 5) % 14 : -1;
      lake.uCalm.value = strength('calm');
      if (cue?.ring && when > 6) lake.uRing.value.set(-38, -800, when - 6, 0); else lake.uRing.value.z = -1;
      falls.uBow.value = smoothstep(z, -600, -545) * (1 - smoothstep(z, -470, -425)) * (0.55 + 0.45 * strength('bow'));
      const dusk = 1 - smoothstep(z, -1790, -1700);
      camp.uLamp.value = dusk * (0.75 + strength('lamp') * 0.5); camp.light(time);
      pollen.uAmount.value = (z > -640 ? smoothstep(z, -640, -560) : 0) * (0.35 + strength('pollen') * 0.65);
      const stormy = (1 - smoothstep(z, -1480, -1380)) * 0.10 + 0.7 * smoothstep(z, -1790, -1730) * (1 - smoothstep(z, -1700, -1655));
      const cave = smoothstep(z, -1650, -1626) * (1 - smoothstep(z, -1574, -1556));
      snow.uAmount.value = (stormy + strength('snow')) * (1 - cave);
      for (const d of [pollen, snow]) { const w = d.uWind.value, s = d === snow ? 1 : 0.25; w.x += seconds * s * (0.8 + 7 * now.gust); w.z += seconds * s * (0.4 + 3 * now.gust); w.y -= seconds * (d === snow ? 0.9 : -0.03); }
      // the flock drifts between its places
      const [, place] = FLOCK_BY_PLACE.reduce((a, b) => Math.abs(b[0] - z) < Math.abs(a[0] - z) ? b : a), wanted = cue?.flock && held > 0.05 ? cue.flock : place;
      const far = Math.hypot(wanted[0] - flock[0], wanted[2] - flock[2]) > 260;
      for (let i = 0; i < 4; i++) flock[i] = far ? wanted[i] : lerp(flock[i], wanted[i], 1 - Math.exp(-seconds * 0.45));
      flock[4] = place[4];
    },
  };
}
