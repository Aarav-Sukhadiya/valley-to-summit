// Viewpoints: places where the scroll lingers, the camera turns to something worth seeing and a caption appears.
import * as THREE from 'three';
import { route } from './world.js';

// ---------- Settings ----------
const METRES_PER_SCREEN = 46;          // how far one screen of scrolling travels
const PAUSE = 1.2;                     // screens of scrolling spent at each viewpoint
const TURN = 30;                       // metres before and after a viewpoint over which the camera turns

// z: where the camera stops. look: the point it turns to.
export const STOPS = [
  { z: 60, look: [0, 170, -1100], title: 'Valley to summit', text: 'Scroll to walk up the mountain. The day passes as you climb, and the view slows wherever there is something to see.' },
  { z: -75, look: [34, 9, -150], title: 'The meadow', text: 'Mist lifts off the river as the first sun reaches the valley floor.' },
  { z: -345, look: [-3, 50, -400], title: 'The spruce forest', text: 'Little light gets through, so moss and ferns have the ground to themselves.' },
  { z: -500, look: [58, 101, -598], title: 'The falls', text: 'Everything that melts above comes down here, seventy-six metres in one drop.' },
  { z: -738, look: [-58, 158, -1050], title: 'The mirror lake', text: 'When the wind stops, there are two mountains.' },
  { z: -1055, look: [10, 158, -850], title: 'Above the trees', text: 'Look back. The lake is already small, and the last trees give up around here.' },
  { z: -1290, look: [170, 285, -1450], title: 'The ridge', text: 'Two valleys, one step apart. Eagles ride the wind that rises between them.' },
  { z: -1490, look: [-46, 352, -1572], title: 'The glacier', text: 'It looks still, but it moves about a hand’s width every day.' },
  { z: -1603, look: [-14, 377.5, -1640], title: 'Inside the ice', text: 'Only blue light makes it through. This snow fell centuries ago.' },
  { z: -1798, look: [4.9, 500.2, -1807.5], title: 'High camp', text: 'Two tents behind a wall of snow, something warm on the stove, and the clouds closing below.' },
  { z: -1945, look: [-60, 730, -2170], title: 'The summit', text: 'There is nowhere higher to go. Stay a while and watch the sky.' },
];

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const LENGTH = route.getLength();
function distanceAt(z) {               // the route only ever moves towards -z
  let low = 0, high = 1;
  for (let i = 0; i < 30; i++) { const mid = (low + high) / 2; route.getPointAt(mid).z > z ? low = mid : high = mid; }
  return low * LENGTH;
}
let end = 0;
STOPS.forEach((s, i) => {
  s.distance = distanceAt(s.z);
  s.from = i ? end + (s.distance - STOPS[i - 1].distance) / METRES_PER_SCREEN : 0;
  s.to = end = s.from + (i ? PAUSE : 0.4);
});
document.body.style.height = `${(end + 1) * 100}vh`;
if (location.search.includes('stats')) window.__stops = STOPS.map(s => (s.from + s.to) / 2 / end);      // for scripts that take pictures

// Where the camera is for a scroll amount of 0 to 1: metres along the route, the viewpoint it is at or
// nearest to, how much that viewpoint holds the camera (0 to 1), and how far through the pause it is.
export function tourAt(amount) {
  const at = amount * end;
  let i = STOPS.findIndex(s => at <= s.to);
  if (i < 0) i = STOPS.length - 1;
  const next = STOPS[i], before = STOPS[i - 1];
  if (at >= next.from) return { distance: next.distance, index: i, hold: 1, through: clamp((at - next.from) / (next.to - next.from), 0, 1) };
  const t = (at - before.to) / (next.from - before.to);
  const distance = lerp(before.distance, next.distance, lerp(t, smoothstep(t, 0, 1), 0.75));      // slows down near viewpoints
  const nearNext = next.distance - distance < distance - before.distance, stop = nearNext ? next : before;
  const reach = Math.min(TURN, (next.distance - before.distance) / 2);
  return { distance, index: nearNext ? i : i - 1, hold: 1 - smoothstep(Math.abs(stop.distance - distance), 0, reach), through: nearNext ? 0 : 1 };
}

// ---------- Captions, and the dots that jump between viewpoints ----------
export function makeGuide(still) {
  const caption = document.getElementById('caption'), dots = document.getElementById('stops');
  const title = caption.querySelector('h2'), text = caption.querySelector('p');
  const room = () => document.documentElement.scrollHeight - innerHeight;
  let current = -1, trip = 0, heading = -1;     // heading: the viewpoint a jump is on its way to
  function goTo(i) {
    i = clamp(i, 0, STOPS.length - 1);
    const s = STOPS[i];
    const target = (s === STOPS[0] ? 0 : lerp(s.from, s.to, 0.5)) / end * room(), start = scrollY, begun = performance.now();
    const time = clamp(Math.abs(target - start) / innerHeight * 900, 1500, 9000), mine = ++trip;
    if (still) return scrollTo(0, target);
    heading = i;
    (function move() {
      if (mine !== trip) return;
      const t = Math.min(1, (performance.now() - begun) / time);
      scrollTo(0, lerp(start, target, smoothstep(t, 0, 1)));
      if (t < 1) requestAnimationFrame(move); else heading = -1;
    })();
  }
  const stop = () => { trip++; heading = -1; };      // the visitor's own scrolling always wins
  addEventListener('wheel', stop, { passive: true });
  addEventListener('touchstart', stop, { passive: true });
  addEventListener('pointerdown', stop);
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); goTo((heading < 0 ? Math.max(current, 0) : heading) + (e.key === 'ArrowRight' ? 1 : -1)); }
    else if (e.key !== 'Tab' && e.key !== 'Enter') stop();
  });
  const buttons = STOPS.map((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', s.title);
    b.innerHTML = '<span></span>';
    b.firstChild.textContent = s.title;
    b.addEventListener('click', () => goTo(i));
    dots.append(b);
    return b;
  });
  return ({ index, hold }) => {
    if (index !== current) {
      buttons[current]?.removeAttribute('aria-current');
      buttons[index].setAttribute('aria-current', 'true');
      current = index;
    }
    const show = hold > 0.7;
    if (show && title.textContent !== STOPS[index].title) { title.textContent = STOPS[index].title; text.textContent = STOPS[index].text; }
    caption.classList.toggle('show', show);
  };
}
