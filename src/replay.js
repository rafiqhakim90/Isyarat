// After an attempt: your own video next to the signer, moment by moment, with a ring around the
// hand to fix and an arrow to where it should go.

import { arrow, COLORS, INK, label, ring, skeleton, wall } from './paint.js';
import { Player } from './player.js';

const STEP_MS = 95; // a little slower than life

export class Replay {
  #start = null;

  /** `result` from judge(), `shots` [{ t, picture }], `attempt` the tracked frames, `size` of the tracked picture. */
  constructor(result, shots, attempt, size, sign, person) {
    Object.assign(this, { result, shots, attempt, size });
    this.player = new Player();
    this.player.person = person;
    this.player.mirror = !result.mirrored; // your picture is a mirror, so the signer is one too
    this.player.load(sign.takes[result.take]);
    this.player.playing = false;
    // Long waits at the beginning and the end are not interesting.
    this.steps = result.path.filter(([i], k, all) => k === 0 || i !== all[k - 1][0] || k === all.length - 1);
  }

  draw(ctx, box, now, color, words, lines) {
    this.#start ??= now;
    const last = this.steps.length - 1;
    const k = Math.min(last, Math.floor(((now - this.#start) % (last * STEP_MS + 1000)) / STEP_MS));
    const [i, j] = this.steps[k], mine = this.result.mine[i], theirs = this.result.theirs[j];
    const side = box.w / box.h > 1.9 ? Math.min(box.w / 2, box.h * 1.05) : box.w / 2, gap = Math.max(2, box.w * 0.006);
    const left = box.x + box.w / 2 - side;
    wall(ctx, box, color);
    const you = { x: left, y: box.y, w: side - gap, h: box.h }, them = { x: left + side + gap, y: box.y, w: side - gap, h: box.h };
    this.player.hold(theirs.source.t);
    this.#signer(ctx, them, lines);
    this.#learner(ctx, you, mine, theirs, lines);
    const size = Math.max(13, Math.min(box.h * 0.05, side * 0.085));
    label(ctx, words.you, you.x + you.w / 2, you.y + size * 1.3, size);
    label(ctx, words.signer, them.x + them.w / 2, them.y + size * 1.3, size);
  }

  #signer(ctx, box, lines) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    this.player.draw(ctx, box, null, lines && this.#paint(this.#sides(), COLORS.good));
    const pose = this.player.pose();
    for (const s of this.#sides()) {
      const p = pose.hands[s], palm = this.player.place(p[9], box), wrist = this.player.place(p[0], box);
      ring(ctx, palm, Math.max(box.w * 0.1, 1.7 * Math.hypot(palm[0] - wrist[0], palm[1] - wrist[1])), COLORS.good, box.w * 0.013);
    }
    ctx.restore();
  }

  #paint(sides, color) {
    return Object.fromEntries(sides.map((s) => [s, color]));
  }

  /** The signer's hands that a tip is about. */
  #sides() {
    return [...new Set(this.result.tips.map((t) => t.side).filter(Boolean))];
  }

  #learner(ctx, box, mine, theirs, lines) {
    const { w, h } = this.size;
    const shot = this.shots.reduce((a, b) => (Math.abs(b.t - mine.t) < Math.abs(a.t - mine.t) ? b : a));
    const frame = this.attempt.reduce((a, b) => (Math.abs(b.t - mine.t) < Math.abs(a.t - mine.t) ? b : a));
    // Around the body, so that a wide camera picture still shows the person large.
    const l = frame.body.left_shoulder, r = frame.body.right_shoulder;
    const k = Math.max(box.h / h, box.w / w);
    const middle = l && r ? (l[0] + r[0]) / 2 : w / 2;
    const from = Math.max(0, Math.min(w - box.w / k, middle - box.w / k / 2));
    const up = Math.max(0, h - box.h / k) / 2;
    const put = (p) => [box.x + box.w - (p[0] - from) * k, box.y + (-p[1] - up) * k]; // as in a mirror
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    ctx.fillStyle = INK;
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.translate(box.x + box.w, box.y);
    ctx.scale(-1, 1);
    ctx.drawImage(shot.picture, -from * k, -up * k, w * k, h * k);
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    const width = mine.width ?? (l && r ? Math.hypot(l[0] - r[0], l[1] - r[1]) : w / 4);
    const ownSide = (s) => (this.result.mirrored ? (s === 'left' ? 'right' : 'left') : s);
    if (lines) skeleton(ctx, frame, put, Math.max(2, box.w * 0.009), this.#paint(this.#sides().map(ownSide), COLORS.wrong));
    for (const s of this.#sides()) {
      const own = ownSide(s);
      const at = frame.hands[own]?.picture[9] ?? frame.body[`${own}_wrist`];
      if (!at) continue;
      const p = put(at), radius = width * 0.3 * k, line = box.w * 0.013;
      ring(ctx, p, radius, COLORS.wrong, line);
      const a = mine.hands[s], b = theirs.hands[s];
      if (!this.result.tips.some((t) => t.side === s && t.part === 'position') || !a || !b) continue;
      const dx = (b.pos[0] - a.pos[0]) * (this.result.mirrored ? -1 : 1), dy = b.pos[1] - a.pos[1];
      const to = put([at[0] + dx * width, at[1] + dy * width]), n = Math.hypot(to[0] - p[0], to[1] - p[1]) || 1;
      if (n > radius * 1.2) arrow(ctx, [p[0] + (to[0] - p[0]) / n * radius, p[1] + (to[1] - p[1]) / n * radius], to, line * 1.3, COLORS.wrong);
    }
    ctx.restore();
  }
}
