// Makes camera attempts out of the real recordings, so that the whole path from raw landmarks to
// stars can be tested without a camera.

import { readFileSync } from 'node:fs';
import { unpackTake } from '../src/format.js';
import { Tracker } from '../src/tracker.js';

const read = (path) => JSON.parse(readFileSync(new URL(`../data/${path}`, import.meta.url), 'utf8'));
export const COURSE = read('signs.json');
export const ALL = COURSE.flatMap((unit) => unit.signs);
/** The signs that are practised in front of the camera. */
export const LIST = ALL.filter((s) => s.camera);
export const SIGNS = Object.fromEntries(ALL.map(({ id }) => {
  const { takes, fps } = read(`signs/${id}.json`);
  return [id, { id, takes: takes.map((t) => unpackTake(t, fps)) }];
}));

/** The sign without one recording: what an honest test compares that recording with. */
export const without = (id, take) => ({ id, takes: SIGNS[id].takes.filter((_, i) => i !== take) });
export const rivalsOf = (id) => LIST.filter((s) => s.id !== id).map((s) => SIGNS[s.id]);

// A repeatable random number, so that a test never fails by chance.
function random(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

export const W = 960, H = 720;

/**
 * Plays a recording in front of a pretend camera and returns tracker frames.
 *   edit(points, side, u)  moves a hand (millimetres) before the camera sees it; u runs from 0 to 1
 *   mirror                 a left-handed signer
 *   stretch                2 takes twice as long
 *   lose(u, side)          true while the hand tracking fails
 *   hide(u, side)          true while the hand is outside the picture
 *   scale                  size of the person; distance in millimetres
 */
export function perform(frames, { edit, mirror = false, stretch = 1, lose, hide, distance = 1350, scale = 1, noise = 1, mislabel = false, fps = 30 } = {}) {
  const rand = random(7), shake = (size) => (rand() + rand() + rand() - 1.5) * size * noise;
  const focal = 0.78 * W, tracker = new Tracker(), out = [];
  const flip = mirror ? -1 : 1;
  const seconds = (frames.at(-1).t / 1000) * stretch;
  const see = ([x, y, z]) => {
    const k = focal / (distance - z * scale);
    return { x: (W / 2 + flip * x * scale * k) / W, y: (H * 0.42 - y * scale * k) / H, z: 0 };
  };
  const swap = (side) => (mirror ? (side === 'left' ? 'right' : 'left') : side);
  for (let t = 0; t <= seconds; t += 1 / fps) {
    const f = frames[Math.min(frames.length - 1, Math.round((t / stretch) * 30))], u = t / seconds;
    const pose = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
    const put = (i, p) => { const q = see(p); pose[i] = { x: q.x + shake(0.002), y: q.y + shake(0.002), z: shake(0.3), visibility: 1 }; };
    const hands = [];
    for (const side of ['left', 'right']) {
      const mine = swap(side), odd = mine === 'left' ? 0 : 1;
      const shoulder = f.body[`${side}_shoulder`]; // the camera sees shoulders a little higher, see SHOULDER_LIFT
      put(11 + odd, [shoulder[0], shoulder[1] + 0.08 * 360, shoulder[2]]);
      put(13 + odd, f.body[`${side}_elbow`]);
      put(23 + odd, f.body[`${side}_hip`]);
      put(odd ? 5 : 2, f.body[`${side}_eye_smplhf`]);
      const points = edit ? edit(f.hands[side].map((p) => [...p]), side, u) : f.hands[side];
      put(15 + odd, points[0]);
      if (lose?.(u, side) || hide?.(u, side)) {
        if (hide?.(u, side)) pose[15 + odd] = { x: 0.5, y: 1.3, z: 0, visibility: 0.9 };
        continue;
      }
      const picture = points.map((p) => { const q = see(p); return { x: q.x + shake(0.003), y: q.y + shake(0.003), z: -p[2] * scale * focal / distance / W + shake(0.01) }; });
      if (picture.every((p) => p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1)) continue;
      hands.push({
        side: mislabel ? swap(mine === 'left' ? 'right' : 'left') : mine,
        points: picture,
        // MediaPipe's own 3D hand: metres, y down, z away from the camera, depth the least certain.
        world: points.map((p) => ({ x: flip * p[0] / 1000 + shake(0.004), y: -p[1] / 1000 + shake(0.004), z: -p[2] / 1000 + shake(0.01) })),
      });
    }
    out.push(tracker.next({ pose, hands }, W, H, t * 1000));
  }
  return out;
}

/** Bends the four fingers of a hand by turning every joint after the knuckle about the knuckle line. */
export function curl(points, degrees) {
  const sub = (a, b) => a.map((v, i) => v - b[i]), add = (a, b) => a.map((v, i) => v + b[i]);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => { const n = Math.hypot(...a); return a.map((v) => v / n); };
  const spin = (v, k, t) => {
    const c = Math.cos(t), s = Math.sin(t), d = v[0] * k[0] + v[1] * k[1] + v[2] * k[2], x = cross(k, v);
    return v.map((n, i) => n * c + x[i] * s + k[i] * d * (1 - c));
  };
  const out = points.map((p) => [...p]);
  const axis = unit(sub(points[17], points[5]));
  for (const k of [5, 9, 13, 17]) {
    // Towards whichever side the finger already bends.
    const along = sub(points[k], points[0]), finger = sub(points[k + 2], points[k]);
    const sign = Math.sign(cross(along, finger).reduce((s, v, i) => s + v * axis[i], 0)) || 1;
    for (const joint of [k, k + 1]) {
      for (let i = joint + 1; i <= k + 3; i++) out[i] = add(out[joint], spin(sub(out[i], out[joint]), axis, sign * degrees * Math.PI / 180));
    }
  }
  return out;
}
