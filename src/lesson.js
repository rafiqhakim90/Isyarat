// What to ask, and when to ask it again. No screen and no camera here, so it can be tested.
//
// The idea is the one behind most good language courses: meet a few new signs, use each one
// several times with others in between, ask missed ones again before the end, and bring every
// sign back after a day, then two, then four... just before it would be forgotten.

export const RULES = {
  newPerLesson: 3, // new signs in one lesson
  reviewsPerLesson: 2, // older signs mixed into a lesson with new ones
  reviewSession: 6, // signs in a review
  choices: 4,
  repeats: 2, // a missed sign comes back at most this often in one lesson
  days: [0, 1, 2, 4, 8, 16, 32], // days until a sign comes back, by strength (0 is new)
  points: { right: 1, lesson: 5, perfect: 5 },
};
export const STRONGEST = RULES.days.length - 1;

/**
 * The course as a path. Every unit has lessons with new signs and ends with a round of all of them.
 * Returns [{ key, unit, kind: 'new' | 'mix', fresh: [ids] }].
 */
export function path(units) {
  return units.flatMap((unit) => {
    const ids = unit.signs.map((s) => s.id), parts = Math.ceil(ids.length / RULES.newPerLesson), out = [];
    for (let i = 0, from = 0; i < parts; i++) {
      const size = Math.ceil((ids.length - from) / (parts - i));
      out.push({ key: `${unit.id}-${i + 1}`, unit: unit.id, kind: 'new', fresh: ids.slice(from, from + size) });
      from += size;
    }
    return [...out, { key: `${unit.id}-mix`, unit: unit.id, kind: 'mix', fresh: ids }];
  });
}

// Kinds of step
//   meet     watch a new sign and its meaning
//   copy     do it together with the signer, in front of the camera
//   meaning  see the sign, pick the word
//   pick     see the word, pick the sign
//   recall   see the word, do the sign from memory, in front of the camera
const other = { meaning: 'pick', pick: 'meaning' };

/** A lesson with new signs. `older`: signs to mix in, most urgent first. */
export function lessonSteps(fresh, older = []) {
  const steps = [], add = (kind, id) => steps.push({ kind, id });
  const [a, b, c] = fresh;
  const back = older.slice(0, RULES.reviewsPerLesson);
  add('meet', a); add('copy', a);
  if (back[0]) add('meaning', back[0]);
  if (b) { add('meet', b); add('copy', b); add('pick', a); }
  if (c) { add('meet', c); add('copy', c); }
  if (b) add('meaning', b);
  add('meaning', a);
  if (back[1]) add('pick', back[1]);
  if (c) { add('pick', c); }
  if (b) add('pick', b);
  add('recall', a);
  if (c) add('meaning', c);
  if (b) add('recall', b);
  if (back[0]) add('recall', back[0]);
  if (c) add('recall', c);
  return steps;
}

/** Only signs met before: every sign once by choosing and once from memory, never twice in a row. */
export function mixSteps(ids, random = Math.random) {
  let steps;
  for (let i = 0; i < 40; i++) {
    steps = mixOnce(ids, random);
    if (!steps.some((s, k) => s.id === steps[k - 1]?.id)) break;
  }
  return steps;
}

function mixOnce(ids, random) {
  const first = shuffle(ids, random).map((id, i) => ({ kind: i % 2 ? 'pick' : 'meaning', id }));
  const second = shuffle(ids, random).map((id) => ({ kind: 'recall', id }));
  // Choosing and doing take turns from the middle on, so that a round is not one long camera stretch.
  const half = Math.ceil(first.length / 2), steps = first.slice(0, half);
  const late = first.slice(half);
  while (second.length || late.length) {
    for (const list of [second, late]) {
      if (!list.length) continue;
      const k = list.findIndex((s) => s.id !== steps.at(-1)?.id);
      steps.push(...list.splice(Math.max(0, k), 1));
    }
  }
  return steps;
}

/** The same steps for someone who cannot use the camera now, or for signs the camera cannot judge. */
export function withoutCamera(steps, isBlind = () => true) {
  const out = [];
  for (const s of steps) {
    if (!isBlind(s.id) || !['copy', 'recall'].includes(s.kind)) { out.push(s); continue; }
    if (s.kind === 'copy') continue; // it has just been shown
    const last = out.findLast((x) => x.id === s.id && other[x.kind]);
    out.push({ kind: other[last?.kind] ?? 'pick', id: s.id });
  }
  return out;
}

/** What comes back after a miss: the other way round, or for a sign done wrong, once more together. */
export const again = (step) => ({ kind: step.kind === 'recall' ? 'copy' : step.kind === 'copy' ? 'recall' : other[step.kind], id: step.id, again: true });

/** One lesson being played. */
export class Lesson {
  at = 0;
  missed = new Map(); // id -> times
  right = 0;
  asked = 0;

  constructor(steps, meta = {}) {
    this.steps = [...steps];
    Object.assign(this, meta);
    this.length = steps.length;
  }

  get step() { return this.steps[this.at]; }
  get finished() { return this.at >= this.steps.length; }
  /** 0 to 1. Repeats do not push the bar back. */
  get progress() { return this.at / this.steps.length; }
  get perfect() { return !this.missed.size; }

  /** `ok`: true, false, or null for a step without a question (or one that was skipped fairly). */
  answer(ok) {
    const { step } = this;
    if (ok !== null) {
      this.asked += 1;
      if (ok) this.right += 1;
      else {
        const times = (this.missed.get(step.id) ?? 0) + 1;
        this.missed.set(step.id, times);
        if (times <= RULES.repeats) this.steps.splice(Math.max(this.at + 1, this.#place()), 0, again(step));
      }
    }
    this.at += 1;
  }

  // Three steps later if possible, so that something else comes in between, and not next to itself.
  #place() {
    const { id } = this.step, end = this.steps.length, from = Math.min(end, this.at + 4);
    for (let i = from; i <= end; i++) if (this.steps[i - 1].id !== id && this.steps[i]?.id !== id) return i;
    return from;
  }

  dropCamera(isBlind) {
    this.steps = [...this.steps.slice(0, this.at), ...withoutCamera(this.steps.slice(this.at), isBlind)];
    this.noCamera = true;
  }

  get points() { return this.right * RULES.points.right + RULES.points.lesson + (this.perfect ? RULES.points.perfect : 0); }
}

// ---- Memory: { strength 0..6, due: day number } for every sign that has been met ----

/** After a lesson. A right sign gets stronger only when it was due: cramming does not count. */
export function remember(memory, ok, today) {
  const old = memory ?? { strength: 0, due: today };
  let { strength } = old;
  if (!ok) strength = Math.max(1, strength - 1);
  else if (old.due <= today) strength = Math.min(STRONGEST, strength + 1);
  else return { ...old };
  return { ...old, strength, due: today + (ok ? RULES.days[strength] : 1) };
}

/** Signs to refresh, the longest overdue first; with `fill`, the weakest others after them. */
export function urgent(memories, today, fill = false) {
  const all = Object.entries(memories).map(([id, m]) => ({ id, ...m }));
  const due = all.filter((m) => m.due <= today).sort((a, b) => a.due - b.due || a.strength - b.strength);
  const rest = fill ? all.filter((m) => m.due > today).sort((a, b) => a.strength - b.strength || a.due - b.due) : [];
  return [...due, ...rest].map((m) => m.id);
}

/** Days in a row with a lesson, still alive if the last one was yesterday. */
export function streak(days, today) {
  const set = new Set(days);
  let day = set.has(today) ? today : today - 1, n = 0;
  while (set.has(day)) { n += 1; day -= 1; }
  return n;
}

/** `right` and some others, mixed. Prefers others from `near` (same unit, already met). */
export function choices(right, near, far, count = RULES.choices, random = Math.random) {
  const wrong = [...shuffle(near, random), ...shuffle(far, random)].filter((id, i, all) => id !== right && all.indexOf(id) === i);
  return shuffle([right, ...wrong.slice(0, count - 1)], random);
}

export function shuffle(list, random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const k = Math.floor(random() * (i + 1));
    [out[i], out[k]] = [out[k], out[i]];
  }
  return out;
}
