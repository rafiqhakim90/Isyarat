import assert from 'node:assert/strict';
import test from 'node:test';
import { viewOf } from '../src/features.js';
import { judge } from '../src/scoring.js';
import { H, LIST, perform, rivalsOf, SIGNS, W, without } from './helpers.js';

test('wrong sign: another sign is refused', () => {
  let accepted = 0, tried = 0;
  const full = [];
  for (const other of LIST) {
    const frames = perform(SIGNS[other.id].takes[0]), view = viewOf(frames, W, H);
    for (const { id } of LIST) {
      if (other.id === id) continue;
      tried += 1;
      // Other signs can only take stars away, so they are asked only when there is something to take.
      const alone = judge(frames, SIGNS[id], { view });
      if (alone.status !== 'ok' || alone.stars < 2) continue;
      // The app has never seen this performance: it is left out of what the app compares with.
      const rivals = rivalsOf(id).map((s) => (s.id === other.id ? without(other.id, 0) : s));
      const r = judge(frames, SIGNS[id], { rivals, view });
      if (r.status === 'ok' && r.stars > 1) accepted += 1;
      if (r.stars === 3) full.push(`${other.id} as ${id}`);
    }
  }
  console.log(`${accepted} of ${tried} wrong signs got two stars or more; three stars: ${full.join(', ') || 'none'}`);
  assert.ok(accepted / tried <= 0.03);
  assert.ok(full.length / tried <= 0.01);
});
