// Plays one recording as a person who can be slowed down, stopped and turned around.

import { calm, skeleton, wall } from './paint.js';
import { drawFigure } from './stage.js';

const PAUSE = 800; // ms of stillness before the sign starts again
const TILT = 0.03;
const DISTANCE = 2600; // as in stage.js

export class Player {
  frames = [];
  speed = 1;
  playing = true;
  mirror = false;
  person = 0;
  yaw = 0;
  pitch = TILT;
  #turnTo = null;
  #time = 0;
  #last = 0;
  #fit = { half: 300, top: 360, bottom: -420 };

  load(frames) {
    this.frames = frames;
    this.#fit = fit(frames);
    this.replay();
  }

  replay() {
    this.#time = 0;
    this.playing = true;
  }

  /** Stands still at this moment (ms from the beginning). */
  hold(time) {
    this.#time = Math.max(0, Math.min(this.frames.at(-1).t, time));
    this.playing = false;
  }

  /** The direction it faces, or is turning to. */
  get goal() { return this.#turnTo ?? Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw)); }

  turn(dx) {
    this.#turnTo = null;
    this.yaw += dx;
  }

  /** Turns smoothly to `yaw` (0 is the front). */
  face(yaw) {
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
    this.#turnTo = yaw;
  }

  tick(now) {
    const dt = Math.min(100, now - this.#last);
    this.#last = now;
    if (this.#turnTo !== null) {
      const d = Math.atan2(Math.sin(this.#turnTo - this.yaw), Math.cos(this.#turnTo - this.yaw));
      this.yaw += d * (calm() ? 1 : 1 - Math.exp(-dt / 110));
      if (Math.abs(d) < 0.01) this.#turnTo = null;
    }
    if (!this.playing || !this.frames.length) return;
    this.#time += dt * this.speed;
    if (this.#time > this.frames.at(-1).t + PAUSE) this.#time = 0;
  }

  /** The pose at the current moment, between two stored frames. */
  pose() {
    const end = this.frames.length - 1;
    const at = Math.min(end, this.#time / (this.frames[1].t - this.frames[0].t));
    const a = this.frames[Math.floor(at)], b = this.frames[Math.min(end, Math.floor(at) + 1)], u = at % 1;
    const mix = (p, q) => [0, 1, 2].map((k) => p[k] + (q[k] - p[k]) * u);
    return {
      body: Object.fromEntries(Object.keys(a.body).map((n) => [n, mix(a.body[n], b.body[n])])),
      hands: Object.fromEntries(['left', 'right'].map((s) => [s, a.hands[s].map((p, i) => mix(p, b.hands[s][i]))])),
    };
  }

  #camera({ w, h }) {
    const { half, top, bottom } = this.#fit;
    return {
      yaw: this.yaw, pitch: this.pitch, mirror: this.mirror,
      focus: [0, (top + bottom) / 2, 40],
      scale: Math.min(w / (2 * half), h / (top - bottom)),
    };
  }

  /**
   * Draws into the box { x, y, w, h }, on a wall of this colour if one is given.
   * `lines`: draw the skeleton over the signer too, { left, right } with a colour for a hand, or null.
   */
  draw(ctx, box, color = null, lines = null) {
    if (color) wall(ctx, box, color);
    if (!this.frames.length) return;
    const pose = this.pose();
    drawFigure(ctx, box, pose, this.#camera(box), this.person);
    if (!lines) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    skeleton(ctx, { body: pose.body, shown: pose.hands }, (p) => this.place(p, box), Math.max(2, Math.min(box.w, box.h) * 0.008), lines);
    ctx.restore();
  }

  /** Where a point of the current pose is in the picture. */
  place(p, box) {
    const c = this.#camera(box), sy = Math.sin(c.yaw), cy = Math.cos(c.yaw), sp = Math.sin(c.pitch), cp = Math.cos(c.pitch);
    const [x, y, z] = p.map((v, k) => v - c.focus[k]);
    const depth = -x * sy + z * cy, s = DISTANCE / (DISTANCE - (y * sp + depth * cp));
    return [box.x + box.w / 2 + (c.mirror ? -1 : 1) * (x * cy + z * sy) * s * c.scale, box.y + box.h / 2 - (y * cp - depth * sp) * s * c.scale];
  }
}

/** How much room this sign needs: head, shoulders and everywhere the raised hands go. */
function fit(frames) {
  let half = 290, top = 0, bottom = -380;
  for (const f of frames) {
    top = Math.max(top, f.body.left_eye_smplhf[1] + 150);
    for (const s of ['left', 'right']) {
      if (f.hands[s][9][1] < -440) continue; // hanging down
      for (const p of f.hands[s]) {
        const near = DISTANCE / (DISTANCE - p[2]);
        half = Math.max(half, Math.abs(p[0]) * near + 30);
        top = Math.max(top, p[1] * near + 30);
        bottom = Math.min(bottom, p[1] * near - 60);
      }
    }
  }
  return { half: Math.min(half, 640), top, bottom: Math.max(bottom, -560) };
}
