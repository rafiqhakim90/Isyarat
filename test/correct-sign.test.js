import assert from 'node:assert/strict';
import test from 'node:test';
import { viewOf } from '../src/features.js';
import { judge } from '../src/scoring.js';
import { H, LIST, perform, rivalsOf, SIGNS, W, without } from './helpers.js';

const rate = (frames, sign) => judge(frames, sign, { rivals: rivalsOf(sign.id), view: viewOf(frames, W, H) });

// Recordings known to be a clearly different version of the sign, found in the proof.
const OTHER_VERSION = { doctor: 3, sleep: 3 };

test('correct sign: somebody else\'s recording gets 2 or 3 stars', () => {
  const stars = [], refused = [];
  for (const { id } of LIST) {
    SIGNS[id].takes.forEach((take, i) => {
      if (OTHER_VERSION[id] === i) return;
      const r = rate(perform(take), without(id, i));
      assert.equal(r.status, 'ok', `${id} ${i}`);
      stars.push(r.stars);
      if (r.stars < 2) refused.push(`${id} ${i}${r.rival ? ` (${r.rival})` : ''}`);
    });
  }
  console.log(`${stars.length - refused.length} of ${stars.length} correct signs got two stars or more; refused: ${refused.join(', ')}`);
  const good = stars.filter((s) => s >= 2).length / stars.length;
  assert.ok(good >= 0.85, `${Math.round(good * 100)}% of ${stars.length} correct signs got 2+ stars`);
});
