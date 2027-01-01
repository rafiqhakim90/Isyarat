// Turns raw camera landmarks into the same kind of frame the motion capture uses (see features.js).
// The camera picture is NOT mirrored here: the signer's left hand is on the right of the picture,
// x grows to the right, y grows upwards, in pixels. Only the drawing is mirrored.

const POSE = {
  left_eye_smplhf: 2, right_eye_smplhf: 5, left_shoulder: 11, right_shoulder: 12,
  left_elbow: 13, right_elbow: 14, left_wrist: 15, right_wrist: 16, left_hip: 23, right_hip: 24,
  nose: 0, left_ear: 7, right_ear: 8,
};
const SURE = 0.5; // pose points the model itself is less sure about are ignored
const SIDE_DOUBT = 0.5; // shoulder widths of distance that a wrong left/right label is worth
const TOO_FAR = 1.1; // a hand this far (shoulder widths) from the arm's wrist belongs to someone else
const HOLD_MS = 120; // draw a hand this long after losing it, so that it does not flicker

/** One Euro filter: smooths a still point, lets a fast one through. Values in shoulder widths. */
class OneEuro {
  constructor(value) { this.value = value; this.speed = 0; }
  next(raw, dt) {
    const alpha = (cutoff) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
    this.speed += alpha(1.5) * ((raw - this.value) / dt - this.speed);
    this.value += alpha(2.2 + 5 * Math.abs(this.speed)) * (raw - this.value);
    return this.value;
  }
}

class Smoother {
  #filters = new Map();
  #seen = new Map();
  /** `points`: list of number lists. A point that was gone for a while starts afresh. */
  next(key, points, t, scale) {
    const last = this.#seen.get(key);
    const fresh = last === undefined || t - last > 250 || this.#filters.get(key).length !== points.length;
    if (fresh) this.#filters.set(key, points.map((p) => p.map((v) => new OneEuro(v / scale))));
    this.#seen.set(key, t);
    if (fresh) return points;
    const dt = Math.max(0.004, (t - last) / 1000);
    return points.map((p, i) => p.map((v, k) => this.#filters.get(key)[i][k].next(v / scale, dt) * scale));
  }
}

const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * The hand in 3D, in units of about 10 cm. The model's own 3D hand ("world") is often turned the
 * wrong way, most of all when two hands are close together (NAME), while its points in the picture
 * are right. So width and height come from the picture, and only the depth, which a picture does not
 * have, from the model: the average of its two guesses. On 77 test recordings this halved the error in the palm.
 */
function solid({ points, world }, w, h) {
  const middle = (list) => list.reduce((s, v) => s + v, 0) / list.length;
  const centred = (list) => { const m = middle(list); return list.map((v) => v - m); };
  const size = (xs, ys) => Math.sqrt(middle(xs.map((x, i) => x * x + ys[i] * ys[i]))) || 1;
  const x = centred(points.map((p) => p.x * w)), y = centred(points.map((p) => p.y * h)), z = centred(points.map((p) => (p.z ?? 0) * w));
  const deep = centred(world.map((p) => p.z));
  const k = size(centred(world.map((p) => p.x)), centred(world.map((p) => p.y))) / size(x, y);
  return points.map((_, i) => [x[i] * k * 10, -y[i] * k * 10, -5 * (z[i] * k + deep[i])]);
}

export class Tracker {
  #smooth = new Smoother();
  #last = { left: null, right: null };
  #width = null; // shoulder width in pixels, slowly updated

  /**
   * `raw`: { pose: 33 points or null, hands: [{ side, points, world }] }, points from 0 to 1.
   * Returns a frame: { t, body, hands, shown } where `shown` holds hands a moment longer, for drawing.
   */
  next(raw, w, h, t) {
    const place = (p) => [p.x * w, -p.y * h];
    const body = {};
    if (raw.pose) {
      for (const [name, i] of Object.entries(POSE)) {
        const p = raw.pose[i];
        if ((p.visibility ?? 1) >= SURE) body[name] = [...place(p), 0];
      }
    }
    if (body.left_shoulder && body.right_shoulder) {
      const now = Math.max(1, apart(body.left_shoulder, body.right_shoulder));
      this.#width = this.#width ? this.#width + 0.05 * (now - this.#width) : now;
    }
    const scale = this.#width ?? w / 4;
    for (const name of Object.keys(body)) body[name] = [...this.#smooth.next(name, [body[name].slice(0, 2)], t, scale)[0], 0];

    const found = this.#assign(raw.hands.map((hand) => ({ ...hand, picture: hand.points.map(place) })), body, scale);
    const hands = { left: null, right: null };
    for (const side of ['left', 'right']) {
      if (!found[side]) continue;
      const shape = solid(found[side], w, h);
      const points = this.#smooth.next(`${side} shape`, shape, t, 1);
      points.picture = this.#smooth.next(`${side} picture`, found[side].picture, t, scale);
      hands[side] = points;
      this.#last[side] = { points, t };
    }
    const shown = Object.fromEntries(['left', 'right'].map((side) => [side,
      this.#last[side] && t - this.#last[side].t <= HOLD_MS ? this.#last[side].points.picture : null]));
    // Whether the arm's own wrist is inside the picture: a hand outside it is not "lost", it is down.
    const inside = (p) => p && p[0] > 0 && p[0] < w && -p[1] > 0 && -p[1] < h;
    return { t, body, hands, shown, inside: { left: inside(body.left_wrist), right: inside(body.right_wrist) } };
  }

  /**
   * Which hand is whose? The arm decides first, the model's own left/right label second, because
   * that label flips when hands cross or turn edge-on.
   */
  #assign(hands, body, scale) {
    hands = hands.filter((a, i) => !hands.slice(0, i).some((b) => // one hand reported twice
      apart(a.picture[0], b.picture[0]) < 0.12 * scale && apart(a.picture[9], b.picture[9]) < 0.12 * scale));
    const price = (hand, side) => {
      const wrist = body[`${side}_wrist`];
      const last = this.#last[side];
      const from = wrist ? apart(hand.picture[0], wrist) / scale
        : last ? Math.min(TOO_FAR, apart(hand.picture[0], last.points.picture[0]) / scale) : 0.5;
      return from > TOO_FAR ? Infinity : from + (hand.side === side ? 0 : SIDE_DOUBT);
    };
    const none = 1.4; // leaving a hand out costs more than any believable match
    let best = { cost: Infinity };
    for (const left of [null, ...hands]) {
      for (const right of [null, ...hands]) {
        if (left && left === right) continue;
        const cost = (left ? price(left, 'left') : 0) + (right ? price(right, 'right') : 0)
          + none * (hands.length - !!left - !!right);
        if (cost < best.cost) best = { cost, left, right };
      }
    }
    return best;
  }
}
