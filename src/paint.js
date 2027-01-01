// Small drawing helpers for the picture (the canvas that can also be recorded).

export const INK = '#1a1840';
export const COLORS = { body: '#ffffff', hand: '#35e0ff', good: '#16a06a', wrong: '#f0412f', go: '#ffc93c' };
export const FONT = '"Instrument Sans", system-ui, sans-serif';
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The coloured wall behind the signer. */
export function wall(ctx, { x, y, w, h }, color) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.34)';
  ctx.beginPath();
  ctx.arc(x + w / 2, y + h * 0.56, Math.min(w, h) * 0.47, 0, 7);
  ctx.fill();
  ctx.restore();
}

export function caption(ctx, text, x, y, size, { max = Infinity, color = '#fff', edge = null, align = 'center', weight = 700 } = {}) {
  ctx.save();
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.font = `${weight} ${size}px ${FONT}`;
  const wide = ctx.measureText(text).width;
  if (wide > max) ctx.font = `${weight} ${size * max / wide}px ${FONT}`;
  if (edge) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = size * 0.16;
    ctx.strokeStyle = edge;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** Text on a rounded label. `x`, `y` is the middle. */
export function label(ctx, text, x, y, size, { back = INK, color = '#fff', max = Infinity } = {}) {
  ctx.save();
  ctx.font = `700 ${size}px ${FONT}`;
  const w = Math.min(max, ctx.measureText(text).width + size * 1.1), h = size * 1.7;
  ctx.fillStyle = back;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2);
  ctx.fill();
  ctx.restore();
  caption(ctx, text, x, y + size * 0.04, size, { color, max: w - size * 0.8 });
}

/** A circle around a hand: white edge, strong colour, so that it reads on any background. */
export function ring(ctx, [x, y], r, color, width) {
  ctx.save();
  for (const [w, c] of [[width * 1.9, '#fff'], [width, color]]) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.lineWidth = w;
    ctx.strokeStyle = c;
    ctx.stroke();
  }
  ctx.restore();
}

export function arrow(ctx, from, to, width, color) {
  const dx = to[0] - from[0], dy = to[1] - from[1], n = Math.hypot(dx, dy);
  if (n < width * 3) return;
  const ux = dx / n, uy = dy / n, head = width * 3;
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const [w, c] of [[width * 2, '#fff'], [width, color]]) {
    ctx.beginPath();
    ctx.moveTo(...from);
    ctx.lineTo(...to);
    ctx.moveTo(to[0] - (ux + uy * 0.8) * head, to[1] - (uy - ux * 0.8) * head);
    ctx.lineTo(...to);
    ctx.lineTo(to[0] - (ux - uy * 0.8) * head, to[1] - (uy + ux * 0.8) * head);
    ctx.lineWidth = w;
    ctx.strokeStyle = c;
    ctx.stroke();
  }
  ctx.restore();
}

export function stars(ctx, n, x, y, r, off = 'rgba(26,24,64,0.2)') {
  for (let i = 0; i < 3; i++) {
    const cx = x + (i - 1) * r * 2.4;
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 5, q = k % 2 ? r * 0.48 : r;
      ctx[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * q, y + Math.sin(a) * q);
    }
    ctx.closePath();
    ctx.fillStyle = i < n ? '#ffb400' : off;
    ctx.fill();
  }
}

const LINES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 13, 17], [0, 17, 18, 19, 20], [9, 10, 11, 12], [13, 14, 15, 16]];
/**
 * The skeleton the hand tracking sees, drawn over your own picture: arms and every finger joint.
 * `put` turns a tracked point into a point on the canvas; `wrong` lists the hands to show in red.
 */
export function skeleton(ctx, frame, put, width, wrong = []) {
  const b = (name) => frame.body[name] && put(frame.body[name]);
  const parts = [{ color: COLORS.body, lines: [[b('left_shoulder'), b('right_shoulder')]], dots: [b('left_shoulder'), b('right_shoulder')] }];
  for (const s of ['left', 'right']) {
    const hand = frame.shown[s]?.map(put);
    parts[0].lines.push([b(`${s}_shoulder`), b(`${s}_elbow`)], [b(`${s}_elbow`), hand?.[0] ?? b(`${s}_wrist`)]);
    parts[0].dots.push(b(`${s}_elbow`), hand ? null : b(`${s}_wrist`));
    if (hand) parts.push({ color: wrong.includes(s) ? COLORS.wrong : COLORS.hand, lines: LINES.map((line) => line.map((i) => hand[i])), dots: hand });
  }
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  // A dark edge first, so that it can be seen on any shirt and any wall.
  for (const edge of [true, false]) {
    for (const { color, lines, dots } of parts) {
      ctx.strokeStyle = ctx.fillStyle = edge ? INK : color;
      ctx.lineWidth = edge ? width * 1.9 : width;
      ctx.beginPath();
      for (const line of lines) if (line.every(Boolean)) line.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...p));
      ctx.stroke();
      if (!edge) ctx.fillStyle = '#fff';
      for (const p of dots) {
        if (!p) continue;
        ctx.beginPath();
        ctx.arc(p[0], p[1], width * (edge ? 1.25 : 0.8), 0, 7);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}
