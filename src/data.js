// Loads the signs made by tools/convert.mjs.

import { active, measure } from './features.js';
import { unpackTake } from './format.js';
import { compare, RULES, zone } from './scoring.js';

const at = (path) => new URL(`../data/${path}`, import.meta.url);
const cache = new Map();

async function json(path) {
  const response = await fetch(at(path));
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

/** The course: [{ id, en, ms, signs: [{ id, gloss, en, ms, recordings, camera }] }]. */
export const loadCourse = () => json('signs.json');

/**
 * { id, takes: [frames, ...], model, odd, facts }: `model` is the recording most like all the others,
 * `odd` lists those that are clearly another version of the sign.
 */
export function loadSign(id) {
  if (!cache.has(id)) {
    const loading = json(`signs/${id}.json`).then(({ takes, fps }) => {
      const list = takes.map((take) => unpackTake(take, fps));
      const d = distances(list), sums = d.map((row) => row.reduce((a, b) => a + b, 0));
      const model = sums.indexOf(Math.min(...sums));
      const odd = d.flatMap((row, i) => (i !== model && Math.min(...row.filter((_, j) => j !== i)) > RULES.stars.two ? [i] : []));
      return { id, takes: list, model, odd, facts: facts(list[model]), momentsOf: (i) => facts(list[i]).moments, duration: Math.max(...list.map((t) => t.at(-1).t)) };
    });
    loading.catch(() => cache.delete(id)); // try again next time
    cache.set(id, loading);
  }
  return cache.get(id);
}

/** How different every recording is from every other. */
function distances(takes) {
  const seqs = takes.map((t) => active(measure(t, RULES.view)));
  return seqs.map((a, i) => seqs.map((b, j) => (i === j ? 0 : compare(a, b).distance)));
}

/** What can be said about a sign in words. Measured from the recording, never made up. */
export function facts(take) {
  const seq = active(measure(take, RULES.view));
  const used = (s) => seq.filter((f) => f.hands[s]?.up).length / seq.length;
  const hands = used('left') > 0.35 && used('right') > 0.35 ? 'both' : used('left') > used('right') ? 'left' : 'right';
  const middle = seq.slice(Math.floor(seq.length * 0.3), Math.ceil(seq.length * 0.7));
  const main = hands === 'left' ? 'left' : 'right';
  const heights = middle.map((f) => f.hands[main]?.pos[1]).filter((y) => y !== undefined).sort((a, b) => a - b);
  return {
    hands,
    zone: zone(heights[Math.floor(heights.length / 2)] ?? -1),
    moments: [0.25, 0.5, 0.78].map((u) => seq[Math.floor(u * (seq.length - 1))].t), // beginning, middle, end
  };
}
