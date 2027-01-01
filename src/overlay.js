// The result picture: your skeleton and the signer's on top of each other, lined up in time and
// at the shoulders, with the part to fix in red.

import { toPicture } from './features.js';
import { backdrop, COLORS, drawBody, drawHand, rgba } from './glow.js';

const SIDES = ['left', 'right'];

/** One measured frame as flat points in shoulder widths. `view` only for motion capture. */
function flat(frame, width, up, view) {
  const { body, hands } = frame.source;
  const o = body.left_shoulder.map((v, k) => (v + body.right_shoulder[k]) / 2);
  const put = (p) => { const [x, y] = toPicture(p, o, width, view); return [x, y > 0 ? y * up : y]; };
  return {
    body: Object.fromEntries(Object.entries(body).filter(([, p]) => p).map(([n, p]) => [n, put(p)])),
    hands: Object.fromEntries(SIDES.map((s) => [s, hands[s] ? (hands[s].picture ?? hands[s]).map(put) : null])),
  };
}

/** Where the hand was not recognised for a moment, the nearest known one is carried along by the arm. */
function fill(frames) {
  for (const s of SIDES) {
    const known = frames.map((f, i) => (f.hands[s] ? i : -1)).filter((i) => i >= 0);
    if (!known.length) continue;
    const found = frames.map((f) => f.hands[s]);
    frames.forEach((f, i) => {
      if (found[i]) return;
      const wrist = f.body[`${s}_wrist`], near = known.reduce((a, b) => (Math.abs(b - i) < Math.abs(a - i) ? b : a));
      if (!wrist || Math.abs(near - i) > 6) return;
      const hand = found[near];
      f.hands[s] = hand.map((p) => [p[0] + wrist[0] - hand[0][0], p[1] + wrist[1] - hand[0][1]]);
    });
  }
}

const mixPoint = (p, q, u) => (p && q ? p.map((v, k) => v + (q[k] - v) * u) : p ?? q);
const mix = (a, b, u) => ({
  body: Object.fromEntries(Object.keys(a.body).map((n) => [n, mixPoint(a.body[n], b.body[n], u)])),
  hands: Object.fromEntries(SIDES.map((s) => [s, a.hands[s] && b.hands[s] ? a.hands[s].map((p, i) => mixPoint(p, b.hands[s][i], u)) : a.hands[s]])),
});

export class Overlay {
  #steps = [];
  #start = null;
  #bounds;

  /** `r`: what judge() returned. */
  constructor(r, view) {
    this.result = r;
    const seen = r.mirrored ? { ...view, x: -view.x } : view;
    this.#steps = r.path.map(([i, j]) => ({
      mine: flat(r.mine[i], r.mine.width, r.mine.up, null),
      theirs: flat(r.theirs[j], r.theirs.width, r.theirs.up, seen),
    }));
    fill(this.#steps.map((s) => s.mine));
    const all = this.#steps.flatMap(({ mine, theirs }) => [mine, theirs].flatMap((f) => SIDES.flatMap((s) => f.hands[s] ?? [])))
      .filter((p) => p[1] > -1.7);
    const reach = Math.max(1.15, ...all.map((p) => Math.abs(p[0])));
    this.#bounds = { reach: Math.min(2.2, reach) + 0.1, top: Math.min(2, Math.max(1.05, ...all.map((p) => p[1]))) + 0.1, bottom: -1.45 };
  }

  restart() { this.#start = null; }

  draw(ctx, { x, y, w, h }, now, label) {
    ctx.save();
    ctx.translate(x, y);
    backdrop(ctx, w, h);
    ctx.restore();
    if (!this.#steps.length) return;
    this.#start ??= now;
    const last = this.#steps.length - 1, perStep = 90; // a little slower than life
    const at = Math.min(last, ((now - this.#start) % (last * perStep + 900)) / perStep);
    const a = this.#steps[Math.floor(at)], b = this.#steps[Math.min(last, Math.floor(at) + 1)];
    const mine = mix(a.mine, b.mine, at % 1), theirs = mix(a.theirs, b.theirs, at % 1);

    const { reach, top, bottom } = this.#bounds;
    const scale = Math.min(w / (2 * reach), h / (top - bottom));
    // As in a mirror, like the camera picture. A left-handed attempt was flipped for the comparison.
    const way = this.result.mirrored ? 1 : -1;
    const px = (p) => p && [x + w / 2 + way * p[0] * scale, y + h / 2 - (p[1] - (top + bottom) / 2) * scale];
    const body = (f) => Object.fromEntries(Object.entries(f.body).map(([n, p]) => [n, px(p)]));
    const hands = (f) => Object.fromEntries(SIDES.map((s) => [s, f.hands[s]?.map(px)]));
    const size = Math.max(1.4, scale * 0.013);
    const pulse = 0.5 + 0.5 * Math.sin(now / 170);
    const tips = this.result.tips ?? [];

    const other = hands(theirs), own = hands(mine);
    drawBody(ctx, body(theirs), size, { alpha: 0.28, face: true, wrists: { left: other.left?.[0], right: other.right?.[0] } });
    for (const s of SIDES) {
      const needed = tips.some((t) => t.kind === 'useHand' && t.side === s);
      drawHand(ctx, other[s], needed ? COLORS.wrong : COLORS.ghost, size * (needed ? 1 + 0.5 * pulse : 0.9), { alpha: 0.7 });
    }
    drawBody(ctx, body(mine), size * 1.2, { face: true, wrists: { left: own.left?.[0], right: own.right?.[0] }, swap: this.result.mirrored });
    for (const s of SIDES) {
      if (!own[s]) continue;
      const mineToFix = tips.filter((t) => t.side === s);
      const whole = mineToFix.some((t) => ['position', 'palm', 'movement'].includes(t.part) || t.kind === 'restHand');
      // Another sign altogether: nothing in particular is wrong, so everything is.
      const wrong = whole || this.result.rival ? 'all' : mineToFix.flatMap((t) => (t.fingers ?? []).map((k) => k + 1));
      const color = COLORS[this.result.mirrored ? (s === 'left' ? 'right' : 'left') : s];
      drawHand(ctx, own[s], color, size * 1.15, { wrong, pulse });
      if (other[s] && mineToFix.some((t) => t.part === 'position')) arrow(ctx, own[s][9], other[s][9], size, 0.55 + 0.45 * pulse);
    }
    label?.();
  }
}

function arrow(ctx, from, to, size, alpha) {
  const dx = to[0] - from[0], dy = to[1] - from[1], length = Math.hypot(dx, dy);
  if (length < size * 9) return;
  const ux = dx / length, uy = dy / length, head = size * 6;
  const a = [from[0] + ux * size * 4, from[1] + uy * size * 4], b = [to[0] - ux * size * 2, to[1] - uy * size * 2];
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = rgba(COLORS.wrong, alpha);
  ctx.lineWidth = size * 2;
  ctx.beginPath();
  ctx.moveTo(...a);
  ctx.lineTo(...b);
  ctx.moveTo(b[0] - ux * head - uy * head * 0.7, b[1] - uy * head + ux * head * 0.7);
  ctx.lineTo(...b);
  ctx.lineTo(b[0] - ux * head + uy * head * 0.7, b[1] - uy * head - ux * head * 0.7);
  ctx.stroke();
  ctx.restore();
}
