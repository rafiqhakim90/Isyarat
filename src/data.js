// Loads the signs made by tools/convert.mjs.

import { active, measure } from './features.js';
import { unpackTake } from './format.js';
import { compare, RULES } from './scoring.js';

const at = (path) => new URL(`../data/${path}`, import.meta.url);
const cache = new Map();

async function json(path) {
  const response = await fetch(at(path));
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

export const loadList = () => json('signs.json');

/** { id, takes: [frames, ...], model } where `model` is the recording most like all the others. */
export function loadSign(id) {
  if (!cache.has(id)) {
    const loading = json(`signs/${id}.json`).then(({ takes, fps }) => {
      const list = takes.map((take) => unpackTake(take, fps));
      return { id, takes: list, model: mostTypical(list) };
    });
    loading.catch(() => cache.delete(id)); // try again next time
    cache.set(id, loading);
  }
  return cache.get(id);
}

function mostTypical(takes) {
  const seqs = takes.map((t) => active(measure(t, RULES.view)));
  const sums = seqs.map((a, i) => seqs.reduce((s, b, j) => s + (i === j ? 0 : compare(a, b).distance), 0));
  return sums.indexOf(Math.min(...sums));
}
