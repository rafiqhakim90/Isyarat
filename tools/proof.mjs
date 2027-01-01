// PROOF: can the scoring tell the signs apart? Motion capture against motion capture.
// Every recording plays the part of the learner and is compared with the recordings of everybody
// else. Byte-identical copies filed under several signers were merged by convert.mjs, so a
// recording is never compared with itself.

import { readFileSync } from 'node:fs';
import { unpackTake } from '../src/format.js';
import { active, measure } from '../src/features.js';
import { compare, RULES } from '../src/scoring.js';

const DATA = process.env.DATA ? new URL(`file://${process.env.DATA}/`) : new URL('../data/', import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, DATA), 'utf8'));
const only = process.argv[2]?.split(',');
const signs = read('signs.json').filter((s) => !only || only.includes(s.id));
const takes = signs.flatMap((sign) => {
  const { takes, fps } = read(`signs/${sign.id}.json`);
  return takes.map((take) => ({ sign: sign.id, signers: take.signers, seq: active(measure(unpackTake(take, fps), RULES.view)) }));
});

const d = takes.map(() => []);
takes.forEach((a, i) => takes.forEach((b, j) => { if (j > i) d[i][j] = d[j][i] = compare(a.seq, b.seq).distance; }));

const same = [], other = [];
const confusion = {};
let right = 0;
const label = (s) => s.slice(0, 9).padEnd(10);
console.log('learner              closest sign    own sign   best other sign');
takes.forEach((a, i) => {
  const best = Object.fromEntries(signs.map((s) => [s.id,
    Math.min(...takes.map((b, j) => (j !== i && b.sign === s.id ? d[i][j] : Infinity)))]));
  const order = Object.entries(best).sort((x, y) => x[1] - y[1]);
  const rival = order.find(([id]) => id !== a.sign);
  const ok = order[0][0] === a.sign;
  right += ok;
  (confusion[a.sign] ??= []).push(order[0][0]);
  same.push(best[a.sign]);
  for (const [id, v] of order) if (id !== a.sign) other.push(v);
  console.log(`${label(a.sign)} ${a.signers.map((s) => s.at(-1)).join('+').padEnd(6)}  ${ok ? ' ok ' : 'MISS'} ${label(order[0][0])} ${best[a.sign].toFixed(3)}      ${rival[1].toFixed(3)} ${rival[0]}`);
});
console.log(`\nClosest sign is the right one: ${right} of ${takes.length} (${Math.round(100 * right / takes.length)}%). Guessing would give ${Math.round(100 / signs.length)}%.`);

// Practice does not ask "which sign is this?" but "is this THIS sign?": one limit for everything.
let bestLimit = null;
for (let limit = 0.05; limit < 0.6; limit += 0.005) {
  const missed = same.filter((v) => v > limit).length / same.length;
  const fooled = other.filter((v) => v <= limit).length / other.length;
  if (!bestLimit || missed + fooled < bestLimit.missed + bestLimit.fooled) bestLimit = { limit, missed, fooled };
}
const q = (list, p) => [...list].sort((a, b) => a - b)[Math.floor(p * (list.length - 1))].toFixed(3);
console.log(`Distance, same sign by others:  10% ${q(same, 0.1)}  half ${q(same, 0.5)}  90% ${q(same, 0.9)}  most ${q(same, 1)}`);
console.log(`Distance, another sign:         least ${q(other, 0)}  10% ${q(other, 0.1)}  half ${q(other, 0.5)}`);
console.log(`One limit for all (${bestLimit.limit.toFixed(3)}): ${(100 * bestLimit.missed).toFixed(1)}% of right signs refused, ${(100 * bestLimit.fooled).toFixed(1)}% of wrong signs accepted.`);
