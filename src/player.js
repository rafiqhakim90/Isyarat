// Plays one recording as a 3D skeleton that can be turned around.

import { backdrop, calm, drawBody, drawHand, drawLoops, rgba, COLORS, Trails } from './glow.js';

const AHEAD = 700; // ms of stillness before the sign starts again
const FOCUS = [0, -60, 40]; // what the camera turns around, in millimetres from the shoulders
const DISTANCE = 2600;

export class Player {
  frames = [];
  speed = 1;
  playing = true;
  mirror = false; // flip the picture
  leftHanded = false; // the flipped picture is a left-handed signer, so the hand colours swap
  yaw = 0;
  pitch = 0.04;
  #turnTo = null;
  #time = 0;
  #last = 0;
  #trails = new Trails();

  load(frames) {
    this.frames = frames;
    this.replay();
  }

  replay() {
    this.#time = 0;
    this.playing = true;
    this.#trails.clear();
  }

  /** 0 to 1 */
  get progress() {
    return this.frames.length ? Math.min(1, this.#time / this.frames.at(-1).t) : 0;
  }
  set progress(value) {
    this.#time = value * this.frames.at(-1).t;
    this.#trails.clear();
  }

  turn(dx, dy) {
    this.#turnTo = null;
    this.yaw += dx;
    this.pitch = Math.max(-0.7, Math.min(0.9, this.pitch + dy));
    this.#trails.clear();
  }

  /** Turns smoothly to face `yaw` (0 is the front). */
  face(yaw) {
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
    this.#turnTo = yaw;
  }

  tick(now) {
    const dt = Math.min(100, now - this.#last);
    this.#last = now;
    if (this.#turnTo !== null) {
      const d = Math.atan2(Math.sin(this.#turnTo - this.yaw), Math.cos(this.#turnTo - this.yaw));
      const k = calm() ? 1 : 1 - Math.exp(-dt / 110);
      this.yaw += d * k;
      this.pitch += (0.04 - this.pitch) * k;
      this.#trails.clear();
      if (Math.abs(d) < 0.01) this.#turnTo = null;
    }
    if (!this.playing || !this.frames.length) return;
    this.#time += dt * this.speed;
    if (this.#time > this.frames.at(-1).t + AHEAD) { this.#time = 0; this.#trails.clear(); }
  }

  /** The pose at the current moment, between two stored frames. */
  #pose() {
    const end = this.frames.length - 1;
    const at = Math.min(end, this.#time / (this.frames[1].t - this.frames[0].t));
    const a = this.frames[Math.floor(at)], b = this.frames[Math.min(end, Math.floor(at) + 1)], u = at % 1;
    const mix = (p, q) => [0, 1, 2].map((k) => p[k] + (q[k] - p[k]) * u);
    return {
      body: Object.fromEntries(Object.keys(a.body).map((n) => [n, mix(a.body[n], b.body[n])])),
      hands: Object.fromEntries(['left', 'right'].map((s) => [s, a.hands[s].map((p, i) => mix(p, b.hands[s][i]))])),
    };
  }

  /**
   * Draws into the box { x, y, w, h }. `plain` leaves out backdrop and floor.
   * Without `now` it is a still picture.
   */
  draw(ctx, box, now = null, { plain = false } = {}) {
    const { x, y, w, h } = box;
    if (!plain) {
      ctx.save();
      ctx.translate(x, y);
      backdrop(ctx, w, h);
      ctx.restore();
    }
    if (!this.frames.length) return;
    const scale = Math.min(w / 1180, h / 1120);
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), sp = Math.sin(this.pitch), cp = Math.cos(this.pitch);
    const flip = this.mirror ? -1 : 1;
    const project = (p) => {
      const px = p[0] - FOCUS[0], py = p[1] - FOCUS[1], pz = p[2] - FOCUS[2];
      const rx = px * cy + pz * sy, rz = -px * sy + pz * cy;
      const ry = py * cp - rz * sp, depth = py * sp + rz * cp;
      const s = DISTANCE / (DISTANCE - depth);
      return [x + w / 2 + flip * rx * s * scale, y + h * 0.5 - ry * s * scale, s];
    };
    const pose = this.#pose();
    const size = Math.max(1, 5.2 * scale);
    const body = Object.fromEntries(Object.entries(pose.body).map(([n, p]) => [n, project(p)]));
    const hands = Object.fromEntries(Object.entries(pose.hands).map(([s, p]) => [s, p.map(project)]));
    if (!plain) this.#floor(ctx, project, size);
    const shown = (s) => (this.leftHanded ? (s === 'left' ? 'right' : 'left') : s);
    if (now !== null && this.playing) for (const s of ['left', 'right']) this.#trails.add(shown(s), hands[s][9], now);
    if (now !== null) this.#trails.draw(ctx, now, size);
    drawLoops(ctx, head(pose.body).map(({ points, strong }) => ({ strong, points: points.map(project) })), size);
    drawBody(ctx, body, size * 1.25, { wrists: { left: hands.left[0], right: hands.right[0] }, swap: this.leftHanded });
    // The hand further from the viewer first.
    for (const s of ['left', 'right'].sort((a, b) => hands[a][9][2] - hands[b][9][2])) drawHand(ctx, hands[s], COLORS[shown(s)], size * 0.95 * hands[s][9][2]);
  }

  #floor(ctx, project, size) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [r, a] of [[330, 0.34], [470, 0.16]]) {
      ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const t = (i / 48) * Math.PI * 2, p = project([Math.cos(t) * r, -590, Math.sin(t) * r]);
        ctx[i ? 'lineTo' : 'moveTo'](p[0], p[1]);
      }
      ctx.lineWidth = size * 0.6;
      ctx.strokeStyle = rgba(COLORS.body, a);
      ctx.stroke();
    }
    ctx.restore();
  }
}

// The head as an egg of three loops that follows the neck and eyes of the recording. It shows
// where the signer faces. The recording has no facial expression, so none is drawn.
function head(b) {
  const sub = (p, q) => p.map((v, i) => v - q[i]);
  const unit = (p) => { const n = Math.hypot(...p) || 1; return p.map((v) => v / n); };
  const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const eyes = b.left_eye_smplhf.map((v, i) => (v + b.right_eye_smplhf[i]) / 2);
  const side = unit(sub(b.left_eye_smplhf, b.right_eye_smplhf));
  const front = unit(sub(eyes, b.head)); // tilted up; straightened below
  const up0 = unit(sub(b.head, b.neck));
  const f0 = front.map((v, i) => v - 0.35 * up0[i]);
  const up = unit(cross(unit(f0), side));
  const front2 = cross(side, up);
  const centre = eyes.map((v, i) => v - front2[i] * 78 + up[i] * 4);
  const neck = centre.map((v, i) => v - up[i] * 112 - front2[i] * 30);
  const at = (a, c, d) => centre.map((v, i) => v + side[i] * a + up[i] * c + front2[i] * d);
  const loop = (fn, strong) => ({ strong, points: Array.from({ length: 28 }, (_, i) => fn(Math.cos((i / 28) * 2 * Math.PI), Math.sin((i / 28) * 2 * Math.PI))) });
  const eye = (p) => ({ strong: true, points: Array.from({ length: 8 }, (_, i) => {
    const t = (i / 8) * 2 * Math.PI, c = Math.cos(t) * 8, s = Math.sin(t) * 5;
    return p.map((v, k) => v + side[k] * c + up[k] * s + front2[k] * 8);
  }) });
  return [
    loop((c, s) => at(76 * c, 118 * s, 0), true), // seen from the front
    loop((c, s) => at(0, 118 * s, 94 * c), false), // from the side
    loop((c, s) => at(76 * c, 0, 94 * s), false), // around the eyes
    { strong: true, points: [b.neck, neck] },
    eye(b.left_eye_smplhf), eye(b.right_eye_smplhf),
  ];
}
