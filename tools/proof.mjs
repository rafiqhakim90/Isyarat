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
// The signs practised in front of the camera; "all" also takes the ones marked "camera": false.
const signs = read('signs.json').flatMap((unit) => unit.signs).filter((s) => (only ? only.includes('all') || only.includes(s.id) : s.camera));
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

// Practice asks "is this THIS sign?", with the rules of the app: two stars or more is a yes,
// unless another sign fits clearly better.
let refused = 0, accepted = 0, tried = 0;
takes.forEach((a, i) => {
  const best = Object.fromEntries(signs.map((s) => [s.id, Math.min(...takes.map((b, j) => (j !== i && b.sign === s.id ? d[i][j] : Infinity)))]));
  for (const [id, v] of Object.entries(best)) {
    const yes = v <= RULES.stars.two && !Object.entries(best).some(([r, x]) => r !== id && x < RULES.rival * v);
    if (id === a.sign) refused += !yes;
    else { tried += 1; accepted += yes; }
  }
});
const q = (list, p) => [...list].sort((a, b) => a - b)[Math.floor(p * (list.length - 1))].toFixed(3);
console.log(`Distance, same sign by others:  10% ${q(same, 0.1)}  half ${q(same, 0.5)}  90% ${q(same, 0.9)}  most ${q(same, 1)}`);
console.log(`Distance, another sign:         least ${q(other, 0)}  10% ${q(other, 0.1)}  half ${q(other, 0.5)}`);
console.log(`With the rules of the app: ${refused} of ${takes.length} right signs refused (${(100 * refused / takes.length).toFixed(1)}%), ${accepted} of ${tried} wrong signs accepted (${(100 * accepted / tried).toFixed(1)}%).`);
