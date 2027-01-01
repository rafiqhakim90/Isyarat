// What the scoring looks at, measured the same way in motion capture and in the camera.
//
// A frame is { t, body: {left_shoulder, right_shoulder, left_eye_smplhf, ...}, hands: {left, right} }.
// A hand is null (not seen) or 21 points [x, y, z]; camera hands also carry `.picture`, the same points
// in the picture, because the picture gives position and the 3D points give shape.
// "left" and "right" always mean the signer's own left and right.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))) * 180 / Math.PI;
export const median = (list) => {
  const s = [...list].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};

const FOCAL = 0.78; // typical front camera: focal length / longer side of the picture
const EYES = 0.62; // eye height above the shoulders, in shoulder widths, on the capture body
export const UP = -1.2; // a hand below this (shoulder widths under the shoulders) hangs at rest
/** The camera puts the shoulders this much (shoulder widths, about 3 cm) above the joints in the recordings. */
export const SHOULDER_LIFT = 0.08;
const BRIDGE_MS = 300; // a hand lost for less than this is filled in
const PALM = [0, 5, 9, 17]; // wrist and three knuckles
export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];

// The shape of a recorded hand never changes, so it is worked out once.
const shapes = new WeakMap();

/** Shape of one hand, from its 3D points. Every number survives turning or moving the hand. */
function shape(p, side) {
  const known = shapes.get(p);
  if (known?.side === side) return known.shape;
  const made = { side, shape: findShape(p, side) };
  shapes.set(p, made);
  return made.shape;
}

function findShape(p, side) {
  const fingers = [5, 9, 13, 17].map((k) => {
    const palm = sub(p[k], p[0]), first = sub(p[k + 1], p[k]), second = sub(p[k + 2], p[k + 1]);
    return { knuckle: angle(palm, first), middle: angle(first, second), first };
  });
  const width = Math.hypot(...sub(p[5], p[17])) || 1;
  const across = side === 'right' ? cross(sub(p[5], p[0]), sub(p[17], p[0])) : cross(sub(p[17], p[0]), sub(p[5], p[0]));
  return {
    // Bend in degrees at the two joints the camera sees well. 0 is straight.
    knuckles: fingers.map((f) => f.knuckle),
    middles: fingers.map((f) => f.middle),
    thumbOut: Math.hypot(...sub(p[3], p[5])) / width, // thumb away from the index knuckle
    spread: angle(fingers[0].first, fingers[3].first),
    palm: unit(across), // points out of the palm
    points: unit(sub(p[9], p[0])), // from wrist to fingers
  };
}

/** A point in shoulder widths from the middle of the shoulders `o`, as a camera at `view` sees it. */
export function toPicture([x, y, z = 0], o, width, view) {
  const p = [(x - o[0]) / width, (y - o[1]) / width];
  if (!view) return p;
  const s = view.distance / (view.distance - (z - (o[2] ?? 0)) / width);
  return [view.x + (p[0] - view.x) * s, view.y + (p[1] - view.y) * s];
}

/** Where the camera stands, judged by how big and where the shoulders are in the picture. */
export function viewOf(frames, w, h) {
  const seen = frames.filter((f) => f.body.left_shoulder && f.body.right_shoulder);
  if (!seen.length) return null;
  const mid = (k) => median(seen.map((f) => (f.body.left_shoulder[k] + f.body.right_shoulder[k]) / 2));
  const width = median(seen.map((f) => Math.hypot(f.body.left_shoulder[0] - f.body.right_shoulder[0], f.body.left_shoulder[1] - f.body.right_shoulder[1])));
  return {
    distance: Math.max(1.6, Math.min(8, (FOCAL * Math.max(w, h)) / width)),
    x: (w / 2 - mid(0)) / width,
    y: (-h / 2 - mid(1)) / width,
  };
}

/**
 * Frames to features. Positions are in shoulder widths from the middle of the shoulders, and
 * above the shoulders they are scaled by eye height, so that "at the chin" is the same number
 * for a long and a short neck.
 * `view` { distance, x, y } draws motion capture as a camera at that distance would see it
 * (a hand held forward looks bigger and further from the middle). Leave it out for camera frames.
 */
export function measure(frames, view = null) {
  const seen = frames.filter((f) => f.body.left_shoulder && f.body.right_shoulder);
  if (!seen.length) return { frames: [], width: NaN, up: 1 };
  const width = median(seen.map((f) => Math.hypot(f.body.left_shoulder[0] - f.body.right_shoulder[0], f.body.left_shoulder[1] - f.body.right_shoulder[1])));
  const lift = view ? 0 : SHOULDER_LIFT * width; // no view: camera frames
  const middle = (f) => f.body.left_shoulder.map((v, k) => (v + f.body.right_shoulder[k]) / 2 - (k === 1 ? lift : 0));
  const project = (p, o) => toPicture(p, o, width, view);
  const eyes = median(seen.filter((f) => f.body.left_eye_smplhf).map((f) => {
    const o = middle(f);
    return (project(f.body.left_eye_smplhf, o)[1] + project(f.body.right_eye_smplhf, o)[1]) / 2;
  }));
  const up = eyes > 0 ? EYES / Math.max(0.4, Math.min(0.95, eyes)) : 1;

  const out = frames.map((f) => {
    const body = f.body.left_shoulder && f.body.right_shoulder;
    const o = body ? middle(f) : null;
    const hands = {};
    for (const side of ['left', 'right']) {
      const points = f.hands[side];
      if (!o) { hands[side] = null; continue; }
      if (!points) {
        // The arm is raised inside the picture but the hand itself was not recognised: lost.
        const wrist = f.inside?.[side] ? project(f.body[`${side}_wrist`], o) : null;
        hands[side] = wrist && wrist[1] > UP + 0.2 ? { pos: wrist, up: true, lost: true } : null;
        continue;
      }
      const pos = [0, 0];
      for (const i of PALM) {
        const [x, y] = project((points.picture ?? points)[i], o);
        pos[0] += x / PALM.length;
        pos[1] += (y > 0 ? y * up : y) / PALM.length;
      }
      hands[side] = { pos, up: pos[1] > UP, move: [0, 0], ...shape(points, side) };
    }
    return { t: f.t, body: !!body, hands, source: f };
  });
  for (const side of ['left', 'right']) bridge(out, side);
  // Movement: how the palm travels over about a quarter of a second, in shoulder widths per second.
  for (const side of ['left', 'right']) {
    out.forEach((f, i) => {
      if (!f.hands[side] || f.hands[side].lost) return;
      let a = i, b = i;
      while (a > 0 && f.t - out[a - 1].t <= 134 && out[a - 1].hands[side]) a--;
      while (b < out.length - 1 && out[b + 1].t - f.t <= 134 && out[b + 1].hands[side]) b++;
      if (out[b].t - out[a].t < 60) return;
      const dt = (out[b].t - out[a].t) / 1000;
      f.hands[side].move = [0, 1].map((k) => (out[b].hands[side].pos[k] - out[a].hands[side].pos[k]) / dt);
    });
  }
  return { frames: out, width, up };
}

/** A hand that blinks out for a moment keeps its shape and glides across the gap. */
function bridge(frames, side) {
  const seen = (f) => f.hands[side] && !f.hands[side].lost;
  for (let i = 1; i < frames.length; i++) {
    if (seen(frames[i]) || !seen(frames[i - 1])) continue;
    let j = i;
    while (j < frames.length && !seen(frames[j])) j++;
    if (j === frames.length) return;
    const a = frames[i - 1], b = frames[j];
    if (b.t - a.t > BRIDGE_MS) { i = j; continue; }
    for (let k = i; k < j; k++) {
      const u = (frames[k].t - a.t) / (b.t - a.t);
      const near = (u < 0.5 ? a : b).hands[side];
      const pos = [0, 1].map((x) => a.hands[side].pos[x] * (1 - u) + b.hands[side].pos[x] * u);
      frames[k].hands[side] = { ...near, pos, up: pos[1] > UP, move: [0, 0] };
    }
    i = j;
  }
}

/** The same performance by someone signing with the other hand. */
export function mirrorFrames(frames) {
  const flip = (p) => p && [-p[0], ...p.slice(1)];
  const hand = (points) => {
    if (!points) return null;
    const out = points.map(flip);
    if (points.picture) out.picture = points.picture.map(flip);
    return out;
  };
  return frames.map((f) => ({
    ...f,
    body: Object.fromEntries(Object.entries(f.body).map(([name, p]) => [
      name.startsWith('left_') ? name.replace('left_', 'right_') : name.replace('right_', 'left_'), flip(p),
    ])),
    hands: { left: hand(f.hands.right), right: hand(f.hands.left) },
    inside: f.inside && { left: f.inside.right, right: f.inside.left },
  }));
}

/** The part where a hand is up, on an even 15 pictures a second. Keeps `width` and `up` of measure(). */
export function active(measured, fps = 15) {
  const { frames } = measured;
  const on = frames.map((f) => f.hands.left?.up || f.hands.right?.up);
  const first = on.indexOf(true), last = on.lastIndexOf(true);
  const out = Object.assign([], { width: measured.width, up: measured.up });
  if (first < 0) return out;
  let i = first;
  for (let t = frames[first].t; t <= frames[last].t; t += 1000 / fps) {
    while (i < last && Math.abs(frames[i + 1].t - t) <= Math.abs(frames[i].t - t)) i++;
    out.push(frames[i]);
  }
  return out;
}
