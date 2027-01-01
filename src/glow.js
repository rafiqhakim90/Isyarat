// The look: glowing skeletons on a canvas. Everything is drawn in pixels.
// Three strokes of different width stand in for a glow; canvas shadows are too slow on phones.

export const COLORS = {
  right: [255, 178, 77], // amber: the signer's right hand
  left: [84, 214, 255], // cyan: the left hand
  body: [150, 168, 214],
  ghost: [226, 255, 238], // the signer's hands when drawn over your own
  wrong: [255, 64, 104],
  ground: '#090b14',
  ink: '#f3f6ff',
};
export const FONT = '"Instrument Sans", system-ui, sans-serif';
const FINGERS = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [0, 9, 10, 11, 12], [0, 13, 14, 15, 16], [0, 17, 18, 19, 20]];
const KNUCKLES = [5, 9, 13, 17];
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const ok = (p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1]);

function line(ctx, points, color, width, alpha = 1) {
  if (!points.every(ok)) return;
  ctx.beginPath();
  points.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](p[0], p[1]));
  for (const [w, a] of [[width * 5, 0.1], [width * 2.4, 0.22], [width, 0.95]]) {
    ctx.lineWidth = w;
    ctx.strokeStyle = rgba(color, a * alpha);
    ctx.stroke();
  }
}

/** `p`: 21 points in pixels. `wrong`: list of finger numbers (0 thumb to 4 little), or 'all'. */
export function drawHand(ctx, p, color, size, { alpha = 1, wrong = [], pulse = 1 } = {}) {
  if (!p || !p.every(ok)) return;
  const bad = (k) => wrong === 'all' || wrong.includes(k);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath(); // a faint palm, so that front and back of the hand read as one surface
  [0, 1, ...KNUCKLES].forEach((i, n) => ctx[n ? 'lineTo' : 'moveTo'](p[i][0], p[i][1]));
  ctx.closePath();
  ctx.fillStyle = rgba(wrong === 'all' ? COLORS.wrong : color, 0.13 * alpha);
  ctx.fill();
  line(ctx, KNUCKLES.map((i) => p[i]), wrong === 'all' ? COLORS.wrong : color, size * 0.8, alpha * 0.7);
  FINGERS.forEach((f, k) => line(ctx, f.map((i) => p[i]), bad(k) ? COLORS.wrong : color, bad(k) ? size * (1 + 0.5 * pulse) : size, alpha));
  ctx.fillStyle = `rgba(255,255,255,${0.92 * alpha})`;
  ctx.beginPath();
  p.forEach((q, i) => {
    const r = size * (i && i % 4 === 0 ? 1.15 : 0.85);
    ctx.moveTo(q[0] + r, q[1]);
    ctx.arc(q[0], q[1], r, 0, 7);
  });
  ctx.fill();
  ctx.restore();
}

/** `b`: named body points in pixels; missing ones are left out. */
export function drawBody(ctx, b, size, { alpha = 1, wrists = {}, swap = false, face = false } = {}) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = ctx.lineJoin = 'round';
  const mid = (p, q) => ok(p) && ok(q) && [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const neck = b.neck ?? mid(b.left_shoulder, b.right_shoulder);
  const hips = b.pelvis ?? mid(b.left_hip, b.right_hip);
  const c = COLORS.body;
  if (ok(b.left_shoulder) && ok(b.right_shoulder)) line(ctx, [b.left_shoulder, neck, b.right_shoulder], c, size, 0.75 * alpha);
  if (ok(neck) && ok(hips)) line(ctx, [neck, ...['spine3', 'spine2', 'spine1'].map((n) => b[n]).filter(ok), hips], c, size * 0.8, 0.4 * alpha);
  if (ok(b.left_hip) && ok(b.right_hip)) {
    line(ctx, [b.left_hip, b.right_hip], c, size * 0.8, 0.3 * alpha);
    for (const s of ['left', 'right']) line(ctx, [b[`${s}_shoulder`], b[`${s}_hip`]], c, size * 0.5, 0.18 * alpha);
  }
  const eyes = mid(b.left_eye_smplhf, b.right_eye_smplhf);
  if (face && ok(eyes) && ok(b.left_shoulder) && ok(b.right_shoulder)) { // the head, for a flat picture
    const r = Math.hypot(b.left_shoulder[0] - b.right_shoulder[0], b.left_shoulder[1] - b.right_shoulder[1]) * 0.24;
    const tilt = Math.atan2(eyes[0] - neck[0], neck[1] - eyes[1]);
    const ring = Array.from({ length: 29 }, (_, i) => {
      const t = (i / 28) * 2 * Math.PI, x = Math.cos(t) * r, y = Math.sin(t) * r * 1.45 + r * 0.2;
      return [eyes[0] + x * Math.cos(tilt) - y * Math.sin(tilt), eyes[1] + x * Math.sin(tilt) + y * Math.cos(tilt)];
    });
    line(ctx, ring, c, size * 0.7, 0.45 * alpha);
  }
  for (const s of ['left', 'right']) {
    const wrist = wrists[s] ?? b[`${s}_wrist`];
    line(ctx, [b[`${s}_shoulder`], b[`${s}_elbow`]], c, size, 0.8 * alpha);
    line(ctx, [b[`${s}_elbow`], wrist], COLORS[swap ? (s === 'left' ? 'right' : 'left') : s], size, 0.7 * alpha);
  }
  ctx.fillStyle = `rgba(255,255,255,${0.8 * alpha})`;
  ctx.beginPath();
  for (const n of ['left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow']) {
    if (!ok(b[n])) continue;
    ctx.moveTo(b[n][0] + size, b[n][1]);
    ctx.arc(b[n][0], b[n][1], size, 0, 7);
  }
  ctx.fill();
  ctx.restore();
}

/** Loops of pixels (the head drawn by the 3D player). */
export function drawLoops(ctx, loops, size, alpha = 1) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineJoin = 'round';
  for (const { points, strong } of loops) line(ctx, [...points, points[0]], COLORS.body, size * (strong ? 0.8 : 0.45), alpha * (strong ? 0.75 : 0.3));
  ctx.restore();
}

/** A light trail behind each hand. Feed it one point a frame. */
export class Trails {
  #points = { left: [], right: [] };
  clear() { this.#points = { left: [], right: [] }; }
  add(side, p, t) { if (ok(p)) this.#points[side].push({ p, t }); }
  draw(ctx, t, size, alpha = 1, life = 420) {
    if (calm()) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const side of ['left', 'right']) {
      const list = this.#points[side] = this.#points[side].filter((q) => t - q.t < life && t >= q.t);
      for (let i = 1; i < list.length; i++) {
        if (list[i].t - list[i - 1].t > 150) continue;
        const u = 1 - (t - list[i].t) / life;
        ctx.beginPath();
        ctx.moveTo(...list[i - 1].p);
        ctx.lineTo(...list[i].p);
        ctx.lineWidth = size * (1 + 6 * u);
        ctx.strokeStyle = rgba(COLORS[side], 0.16 * u * alpha);
        ctx.stroke();
        ctx.lineWidth = size * 1.4 * u;
        ctx.strokeStyle = rgba(COLORS[side], 0.5 * u * alpha);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

/** Dark backdrop with a soft pool of light. */
export function backdrop(ctx, w, h) {
  ctx.fillStyle = COLORS.ground;
  ctx.fillRect(0, 0, w, h);
  const g = ctx.createRadialGradient(w / 2, h * 0.42, 0, w / 2, h * 0.42, Math.max(w, h) * 0.62);
  g.addColorStop(0, 'rgba(58,74,140,0.42)');
  g.addColorStop(0.5, 'rgba(28,34,72,0.28)');
  g.addColorStop(1, 'rgba(9,11,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Text with a dark edge, readable over a bright room. Shrinks to fit `max` pixels. */
export function caption(ctx, text, x, y, size, { max = Infinity, color = COLORS.ink, align = 'center', weight = 700, edge = 0.2 } = {}) {
  ctx.save();
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.font = `${weight} ${size}px ${FONT}`;
  const wide = ctx.measureText(text).width;
  if (wide > max) ctx.font = `${weight} ${size * max / wide}px ${FONT}`;
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * edge;
  ctx.strokeStyle = 'rgba(6,8,16,0.72)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}
