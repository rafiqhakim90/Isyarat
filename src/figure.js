// The person who shows the signs: a simple figure built around the joints of the recording.
// Everything is one kind of part, a "blob": the skin stretched around a few balls.
// No face data exists in the recordings, so the face stays neutral on purpose.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
const mix = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
const along = (p, ...moves) => {
  const out = [...p];
  for (const [d, n] of moves) for (let k = 0; k < 3; k++) out[k] += d[k] * n;
  return out;
};
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

// Plain clothes in one strong colour behind the hands, as sign language interpreters wear.
const LOOKS = [
  { skin: '#b67650', palm: '#e9b08d', nail: '#f0c3a8', top: '#1f5f8b', trim: '#174a6e', hair: '#262028', lips: '#8f4a3c', scarf: false },
  { skin: '#c98d63', palm: '#f0bf9c', nail: '#f6d8c4', top: '#7a3b69', trim: '#612d53', hair: '#f2b632', lips: '#a14f45', scarf: true },
].map((look) => Object.fromEntries(Object.entries(look).map(([k, v]) => [k, typeof v === 'string' ? rgb(v) : v])));
export const PEOPLE = LOOKS.length;

/** Directions evenly spread over a ball, and the triangles between them. */
function ball(level) {
  const g = (1 + Math.sqrt(5)) / 2;
  const points = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]].map(unit);
  let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let i = 0; i < level; i++) {
    const made = new Map();
    const between = (a, b) => {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      if (!made.has(key)) made.set(key, points.push(unit(mix(points[a], points[b], 0.5))) - 1);
      return made.get(key);
    };
    faces = faces.flatMap(([a, b, c]) => {
      const x = between(a, b), y = between(b, c), z = between(c, a);
      return [[a, x, z], [b, y, x], [c, z, y], [x, y, z]];
    });
  }
  return { points, faces: faces.flat() };
}
const FINE = ball(3), PLAIN = ball(2), ROUGH = ball(1);

/** Collects the blobs of one pose. Nine numbers a corner: place, direction, colour. */
export class Mesh {
  corners = new Float32Array(9 * 24000);
  index = new Uint32Array(6 * 24000);
  corner = 0;
  count = 0;

  clear() { this.corner = this.count = 0; }

  /** `balls`: [[centre, radius], ...]. `paint`: a colour, or a function of the surface direction. */
  blob(balls, paint, shape = PLAIN) {
    const { points, faces } = shape, { corners } = this, from = this.corner;
    for (let i = 0; i < points.length; i++) {
      const n = points[i];
      let best = -Infinity, at = null;
      for (const b of balls) {
        const reach = b[0][0] * n[0] + b[0][1] * n[1] + b[0][2] * n[2] + b[1];
        if (reach > best) { best = reach; at = b; }
      }
      const c = typeof paint === 'function' ? paint(n) : paint, o = 9 * this.corner++;
      for (let k = 0; k < 3; k++) {
        corners[o + k] = at[0][k] + n[k] * at[1];
        corners[o + 3 + k] = n[k];
        corners[o + 6 + k] = c[k];
      }
    }
    for (let i = 0; i < faces.length; i++) this.index[this.count++] = from + faces[i];
  }
}

const FINGERS = [[5, 1], [9, 1.04], [13, 1], [17, 0.86]]; // first joint, thickness

function hand(mesh, p, side, look) {
  const over = unit(sub(p[5], p[17])), ahead = unit(sub(p[9], p[0]));
  const facing = unit(side === 'right' ? cross(sub(p[5], p[0]), sub(p[17], p[0])) : cross(sub(p[17], p[0]), sub(p[5], p[0])));
  const turn = Math.sign(dot(cross(ahead, over), facing)) || 1;
  // The inside of the hand is lighter, so that front and back are easy to tell apart.
  const skin = (inside) => (n) => {
    const u = Math.max(0, Math.min(1, (dot(n, inside) + 0.05) / 0.5));
    return mix(look.skin, look.palm, u * u * (3 - 2 * u));
  };
  const nail = (tip, d, inside, r) => {
    const wide = unit(cross(d, inside)), base = along(tip, [inside, 1.9 - r], [d, r * 0.1]);
    mesh.blob([[1, 0.55], [-1, 0.55], [0.8, -0.5], [-0.8, -0.5]].map(([a, b]) => [along(base, [wide, a * r * 0.42], [d, b * r]), 2.6]), look.nail, ROUGH);
  };
  const finger = (joints, radii, insideOf) => {
    const end = joints.length - 1;
    const length = Math.hypot(...sub(joints[end], joints[end - 1]));
    joints = [...joints];
    joints[end] = mix(joints[end - 1], joints[end], Math.max(0.2, 1 - radii[end] / (length || 1))); // the recorded tip is the end of the skin
    for (let i = 0; i < end; i++) {
      const d = unit(sub(joints[i + 1], joints[i])), inside = insideOf(d);
      mesh.blob([[joints[i], radii[i]], [joints[i + 1], radii[i + 1]]], skin(inside));
      if (i === end - 1) nail(joints[end], d, inside, radii[end]);
    }
  };
  mesh.blob([[along(p[0], [over, 9]), 17], [along(p[0], [over, -9]), 17], [p[5], 12], [p[9], 12.5], [p[13], 12], [p[17], 10.5], [mix(p[1], p[2], 0.35), 14]], skin(facing), FINE);
  for (const [k, size] of FINGERS) {
    finger([p[k], p[k + 1], p[k + 2], p[k + 3]], [11.2, 10, 9, 8].map((r) => r * size), (d) => unit(cross(d, over).map((v) => v * turn)));
  }
  const pad = (d) => { const to = sub(p[9], p[3]); return unit(along(to, [d, -dot(to, d)])); };
  finger([p[1], p[2], p[3], p[4]], [15, 12.2, 11, 9], pad);
}

function head(mesh, b, look) {
  const eyes = mix(b.left_eye_smplhf, b.right_eye_smplhf, 0.5);
  const side = unit(sub(b.left_eye_smplhf, b.right_eye_smplhf));
  const up0 = unit(sub(b.head, b.neck));
  const f0 = along(unit(sub(eyes, b.head)), [up0, -0.35]); // the recorded direction points up a little
  const up = unit(cross(unit(f0), side)), front = cross(side, up);
  const c = along(eyes, [front, -78], [up, 4]);
  const at = (x, y, z) => along(c, [side, x], [up, y], [front, z]);
  const both = (fn) => { fn(1); fn(-1); };
  mesh.blob([[b.neck, 50], [at(0, -62, -18), 46]], look.skin);
  mesh.blob([[at(0, 28, 0), 86], [at(24, -28, 20), 56], [at(-24, -28, 20), 56], [at(0, -66, 30), 40]], look.skin, FINE);
  both((s) => mesh.blob([[at(s * 32, 2, 79), 6.6], [at(s * 32, -7, 79), 6.6]], [0.09, 0.07, 0.1], ROUGH));
  both((s) => mesh.blob([[at(s * 30, 3.500, 85.500), 2]], [1, 1, 1], ROUGH));
  both((s) => mesh.blob([[at(s * 20, 27, 84), 3.4], [at(s * 33, 30, 80), 3.6], [at(s * 46, 26, 71), 2.6]], look.scarf ? [0.2, 0.13, 0.12] : look.hair, ROUGH));
  mesh.blob([[at(0, -8, 84), 6], [at(0, -23, 88), 9.5]], look.skin, ROUGH);
  mesh.blob([[at(13, -52, 73), 3.4], [at(0, -53, 76), 3.8], [at(-13, -52, 73), 3.4]], look.lips, ROUGH);
  if (look.scarf) {
    mesh.blob([[at(0, 30, -14), 96], [at(0, -30, -24), 84]], look.hair, FINE);
    // The cloth around the face: a ring of short pieces.
    const ring = Array.from({ length: 20 }, (_, i) => {
      const a = (i / 20) * 2 * Math.PI, y = Math.sin(a);
      return at(Math.cos(a) * 75, y > 0 ? 6 + y * 76 : 6 + y * 104, 34 + (y > 0 ? y * 8 : -y * 4));
    });
    ring.forEach((p, i) => mesh.blob([[p, 17], [ring[(i + 1) % ring.length], 17]], look.hair));
    const chest = mix(b.neck, b.spine3, 0.55);
    mesh.blob([[at(0, -92, -6), 62], [along(chest, [[1, 0, 0], 78], [[0, 0, 1], 26]), 56], [along(chest, [[1, 0, 0], -78], [[0, 0, 1], 26]), 56], [along(chest, [[1, 0, 0], 34], [[0, 1, 0], -30], [[0, 0, 1], 42]), 58], [along(chest, [[1, 0, 0], -34], [[0, 1, 0], -30], [[0, 0, 1], 42]), 58]], look.hair, FINE);
  } else {
    both((s) => mesh.blob([[at(s * 82, 0, -2), 15], [at(s * 80, -16, 0), 11]], look.skin, ROUGH));
    mesh.blob([[at(0, 42, -14), 91], [at(0, -14, -38), 62]], look.hair, FINE);
    mesh.blob([[at(44, 84, 42), 32], [at(-18, 96, 46), 34], [at(-46, 78, 40), 28]], look.hair, FINE);
  }
}

/** `pose`: { body, hands } in millimetres, as in the data files. */
export function build(mesh, pose, person = 0) {
  const look = LOOKS[person % LOOKS.length], b = pose.body;
  mesh.clear();
  const L = b.left_shoulder, R = b.right_shoulder, over = unit(sub(L, R));
  const down = (p, n) => along(p, [[0, 1, 0], -n]);
  const waist = mix(b.left_hip, b.right_hip, 0.5);
  mesh.blob([
    [along(L, [over, -34]), 50], [along(R, [over, 34]), 50],
    [along(b.spine3, [over, 62]), 92], [along(b.spine3, [over, -62]), 92],
    [along(waist, [over, 42]), 88], [along(waist, [over, -42]), 88],
  ], look.top, FINE);
  mesh.blob([[along(waist, [over, 42]), 88], [along(waist, [over, -42]), 88], [down(along(waist, [over, 74]), 1100), 96], [down(along(waist, [over, -74]), 1100), 96]], look.top, FINE);
  mesh.blob([[along(b.neck, [[0, 1, 0], -6], [over, 16]), 54], [along(b.neck, [[0, 1, 0], -6], [over, -16]), 54]], look.trim);
  for (const side of ['left', 'right']) {
    const shoulder = b[`${side}_shoulder`], elbow = b[`${side}_elbow`], p = pose.hands[side], wrist = p[0];
    mesh.blob([[shoulder, 51], [elbow, 39]], look.top);
    mesh.blob([[elbow, 39], [mix(elbow, wrist, 0.8), 28]], look.top);
    mesh.blob([[mix(elbow, wrist, 0.78), 29.5], [mix(elbow, wrist, 0.84), 28.5]], look.trim);
    mesh.blob([[mix(elbow, wrist, 0.7), 24], [wrist, 19.5]], look.skin);
    hand(mesh, p, side, look);
  }
  head(mesh, b, look);
}
