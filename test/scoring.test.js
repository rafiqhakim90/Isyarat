import assert from 'node:assert/strict';
import test from 'node:test';
import { viewOf } from '../src/features.js';
import { judge } from '../src/scoring.js';
import { curl, H, LIST, perform, rivalsOf, SIGNS, W } from './helpers.js';

const rate = (frames, sign) => judge(frames, sign, { rivals: rivalsOf(sign.id), view: viewOf(frames, W, H) });
const kinds = (r) => r.tips.map((t) => t.kind);
const move = (x, y, only) => (points, side) => (only && side !== only ? points : points.map((p) => [p[0] + x, p[1] + y, p[2]]));

test('wrong sign: says which sign it looks like', () => {
  const r = rate(perform(SIGNS.rain.takes[0]), SIGNS.water);
  assert.equal(r.stars, 1);
  assert.equal(r.rival, 'rain');
});

test('wrong hand height: says to raise the right hand, and to where', () => {
  const r = rate(perform(SIGNS.water.takes[0], { edit: move(0, -160, 'right') }), SIGNS.water);
  assert.equal(r.status, 'ok');
  assert.ok(r.stars < 3);
  assert.equal(r.tips[0].kind, 'raise');
  assert.equal(r.tips[0].hand, 'right');
  assert.ok(['chin', 'shoulder'].includes(r.tips[0].to), r.tips[0].to);
});

test('wrong hand height: says to lower it', () => {
  const r = rate(perform(SIGNS.good.takes[0], { edit: move(0, 190) }), SIGNS.good);
  assert.ok(kinds(r).includes('lower'), kinds(r).join());
});

test('wrong side: too far out', () => {
  const r = rate(perform(SIGNS.water.takes[0], { edit: move(-150, 0, 'right') }), SIGNS.water);
  assert.ok(kinds(r).includes('inwards'), kinds(r).join());
});

test('fingers: closed when they should be open, and the other way round', () => {
  const open = rate(perform(SIGNS.sleep.takes[0], { edit: (p, s) => (s === 'right' ? curl(p, 60) : p) }), SIGNS.sleep);
  assert.ok(kinds(open).includes('open'), kinds(open).join());
  // Every signer makes a fist here. (In UNDERSTAND one signer does not, so an open hand is accepted there.)
  const close = rate(perform(SIGNS['help-assist'].takes[0], { edit: (p, s) => (s === 'right' ? curl(p, -60) : p) }), SIGNS['help-assist']);
  assert.equal(close.tips[0].hand, 'right');
  assert.ok(kinds(close).includes('close'), kinds(close).join());
});

test('left-handed: same stars, and tips name the learner\'s own hand', () => {
  for (const { id } of LIST) {
    const take = SIGNS[id].takes[0];
    const right = rate(perform(take), SIGNS[id]), left = rate(perform(take, { mirror: true }), SIGNS[id]);
    assert.equal(left.stars, right.stars, id);
  }
  const r = rate(perform(SIGNS.water.takes[0], { mirror: true, edit: move(0, -160, 'right') }), SIGNS.water);
  assert.equal(r.mirrored, true);
  assert.equal(r.tips[0].kind, 'raise');
  assert.equal(r.tips[0].hand, 'left');
});

test('too slow: still a good rating, with a hint to go faster', () => {
  const r = rate(perform(SIGNS['help-assist'].takes[0], { stretch: 3.5 }), SIGNS['help-assist']);
  assert.ok(r.stars >= 2, `${r.stars} stars, ${r.distance}`);
  assert.ok(kinds(r).includes('slow'), kinds(r).join());
});

test('hand lost halfway: no rating, and it says which hand', () => {
  const r = rate(perform(SIGNS.water.takes[0], { lose: (u, side) => side === 'right' && u > 0.45 }), SIGNS.water);
  assert.equal(r.status, 'lost');
  assert.equal(r.side, 'right');
  assert.equal(r.stars, undefined);
  const left = rate(perform(SIGNS.water.takes[0], { mirror: true, lose: (u, side) => side === 'right' && u > 0.45 }), SIGNS.water);
  assert.equal(left.status, 'lost');
  assert.equal(left.side, 'left');
});

test('HELP: one hand hidden behind the other, then held still, is still rated', () => {
  const sign = SIGNS['help-assist'];
  const frames = perform(sign.takes[0], { lose: (u, side) => side === 'left' && u > 0.55 });
  const end = frames.at(-1);
  const held = Array.from({ length: 45 }, (_, i) => ({ ...end, t: end.t + (i + 1) * 33 }));
  assert.equal(rate([...frames, ...held], sign).status, 'ok');
});

test('hand lost for a moment: still rated', () => {
  const r = rate(perform(SIGNS.water.takes[0], { lose: (u) => u > 0.5 && u < 0.56 }), SIGNS.water);
  assert.equal(r.status, 'ok');
  assert.equal(r.stars, 3);
});

test('a hand that is needed but never raised', () => {
  const r = rate(perform(SIGNS.happy.takes[0], { hide: (u, side) => side === 'left' }), SIGNS.happy);
  assert.equal(r.status, 'ok');
  assert.equal(r.stars, 1);
  assert.equal(r.tips[0].kind, 'useHand');
  assert.equal(r.tips[0].hand, 'left');
});

test('nobody there, and nothing done', () => {
  assert.equal(rate([], SIGNS.water).status, 'noBody');
  const still = perform(SIGNS.water.takes[0].slice(0, 2).flatMap((f) => Array(30).fill(f)).map((f, i) => ({ ...f, t: i * 33 })), { hide: () => true });
  assert.equal(rate(still, SIGNS.water).status, 'nothing');
});

test('standing nearer or further, or being smaller, changes little', () => {
  for (const options of [{ distance: 950 }, { distance: 2000 }, { scale: 0.82 }]) {
    const r = rate(perform(SIGNS.good.takes[0], options), SIGNS.good);
    assert.equal(r.stars, 3, `${JSON.stringify(options)} ${r.distance} ${kinds(r)}`);
  }
});

test('the tracker trusts the arm more than the left/right label', () => {
  const r = rate(perform(SIGNS.happy.takes[0], { mislabel: true }), SIGNS.happy);
  assert.equal(r.status, 'ok');
  assert.equal(r.stars, 3);
});
