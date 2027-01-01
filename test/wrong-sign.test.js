import assert from 'node:assert/strict';
import test from 'node:test';
import { viewOf } from '../src/features.js';
import { judge } from '../src/scoring.js';
import { H, LIST, perform, rivalsOf, SIGNS, W } from './helpers.js';

const rate = (frames, sign) => judge(frames, sign, { rivals: rivalsOf(sign.id), view: viewOf(frames, W, H) });

test('wrong sign: another sign is refused', () => {
  let accepted = 0, tried = 0;
  for (const { id } of LIST) {
    for (const other of LIST) {
      if (other.id === id) continue;
      const r = rate(perform(SIGNS[other.id].takes[0]), SIGNS[id]);
      tried += 1;
      if (r.status === 'ok' && r.stars > 1) accepted += 1;
      if (r.stars === 3) assert.fail(`${other.id} got 3 stars as ${id}`);
    }
  }
  assert.ok(accepted / tried <= 0.02, `${accepted} of ${tried} wrong signs accepted`);
});
