import assert from 'node:assert/strict';
import test from 'node:test';
import { viewOf } from '../src/features.js';
import { judge } from '../src/scoring.js';
import { H, LIST, perform, rivalsOf, SIGNS, W } from './helpers.js';

const rate = (frames, sign) => judge(frames, sign, { rivals: rivalsOf(sign.id), view: viewOf(frames, W, H) });

test('correct sign: copying a recording exactly gets 3 stars and no corrections', () => {
  for (const { id } of LIST) {
    SIGNS[id].takes.forEach((take, i) => {
      const r = rate(perform(take), SIGNS[id]);
      assert.equal(r.stars, 3, `${id} ${i}: ${r.distance} ${JSON.stringify(r.tips)}`);
    });
  }
});

test('a slow camera (12 pictures a second) still works', () => {
  for (const { id } of LIST) {
    const r = rate(perform(SIGNS[id].takes[0], { fps: 12 }), SIGNS[id]);
    assert.ok(r.stars >= 2, `${id} ${r.stars} ${r.distance}`);
  }
});
