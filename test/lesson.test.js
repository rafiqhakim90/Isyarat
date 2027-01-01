import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choices, Lesson, lessonSteps, mixSteps, path, remember, RULES, streak, STRONGEST, urgent, withoutCamera } from '../src/lesson.js';

const count = (steps, id) => steps.filter((s) => s.id === id).length;

test('the path covers every sign once, and ends each unit with a round of all', () => {
  const units = [5, 6, 4].map((n, u) => ({ id: `u${u}`, signs: Array.from({ length: n }, (_, i) => ({ id: `${u}${i}` })) }));
  const nodes = path(units);
  for (const unit of units) {
    const mine = nodes.filter((n) => n.unit === unit.id);
    assert.deepEqual(mine.filter((n) => n.kind === 'new').flatMap((n) => n.fresh), unit.signs.map((s) => s.id));
    assert.ok(mine.every((n) => n.kind === 'mix' || (n.fresh.length >= 2 && n.fresh.length <= RULES.newPerLesson)));
    assert.equal(mine.at(-1).kind, 'mix');
  }
  assert.equal(new Set(nodes.map((n) => n.key)).size, nodes.length);
});

test('a new sign is met first, then used four more times, with others in between', () => {
  for (const fresh of [['a'], ['a', 'b'], ['a', 'b', 'c']]) {
    const steps = lessonSteps(fresh, ['x', 'y', 'z']);
    for (const id of fresh) {
      const kinds = steps.filter((s) => s.id === id).map((s) => s.kind);
      assert.equal(kinds[0], 'meet');
      assert.equal(kinds.at(-1), 'recall', 'from memory at the end');
      assert.deepEqual([...new Set(kinds)].sort(), fresh.length > 1 || id !== 'a' ? ['copy', 'meaning', 'meet', 'pick', 'recall'] : ['copy', 'meaning', 'meet', 'recall']);
      const k = steps.findLastIndex((s) => s.id === id);
      if (fresh.length > 1) assert.notEqual(steps[k - 1].id, id, 'not straight after itself');
      if (fresh.length > 1) assert.ok(kinds.length >= 5);
    }
    assert.equal(count(steps, 'z'), 0);
    assert.ok(count(steps, 'x') >= 2);
  }
});

test('a round of known signs asks each twice, never twice in a row', () => {
  for (let seed = 1; seed < 60; seed++) {
    let n = seed;
    const random = () => (n = (n * 16807) % 2147483647) / 2147483647;
    for (const ids of [['a', 'b', 'c'], ['a', 'b', 'c', 'd', 'e', 'f']]) {
      const steps = mixSteps(ids, random);
      assert.ok(ids.every((id) => count(steps, id) === 2));
      if (ids.length > 3) steps.forEach((s, i) => i && assert.notEqual(s.id, steps[i - 1].id));
    }
  }
});

test('a missed sign comes back later in the same lesson, but not for ever', () => {
  const lesson = new Lesson([{ kind: 'meaning', id: 'a' }, { kind: 'pick', id: 'b' }, { kind: 'pick', id: 'c' }, { kind: 'recall', id: 'd' }, { kind: 'pick', id: 'e' }]);
  lesson.answer(false);
  const back = lesson.steps.findIndex((s, i) => i > 0 && s.id === 'a');
  assert.ok(back >= 3, 'something else in between');
  assert.equal(lesson.steps[back].kind, 'pick', 'asked the other way round');
  let guard = 0;
  while (!lesson.finished && guard++ < 100) lesson.answer(false);
  assert.ok(lesson.finished);
  assert.ok(!lesson.perfect);
});

test('points: each right answer, the lesson, and a little more for no mistakes', () => {
  const play = (answers) => { const l = new Lesson(answers.map((_, i) => ({ kind: 'pick', id: `${i}` }))); answers.forEach((a) => l.answer(a)); return l.points; };
  assert.equal(play([true, true, null]), 2 + RULES.points.lesson + RULES.points.perfect);
  assert.equal(play([true, false]), 1 + RULES.points.lesson);
});

test('without a camera there is nothing to do in front of it, but every sign is still asked', () => {
  const steps = withoutCamera(lessonSteps(['a', 'b', 'c'], ['x']));
  assert.ok(steps.every((s) => !['copy', 'recall'].includes(s.kind)));
  for (const id of ['a', 'b', 'c']) assert.ok(steps.filter((s) => s.id === id && s.kind !== 'meet').length >= 3);
  const some = withoutCamera(lessonSteps(['a', 'b']), (id) => id === 'a');
  assert.ok(some.some((s) => s.id === 'b' && s.kind === 'recall') && !some.some((s) => s.id === 'a' && s.kind === 'recall'));
});

test('spacing: days grow when a sign is known, shrink when it is not, and cramming changes nothing', () => {
  let m, day = 100;
  const gaps = [];
  for (let i = 0; i < 7; i++) { m = remember(m, true, day); gaps.push(m.due - day); day = m.due; }
  assert.deepEqual(gaps, [1, 2, 4, 8, 16, 32, 32]);
  assert.equal(m.strength, STRONGEST);
  assert.deepEqual(remember(m, true, m.due - 1), m);
  const lower = remember(m, false, day);
  assert.equal(lower.strength, STRONGEST - 1);
  assert.equal(lower.due, day + 1);
});

test('the longest overdue sign is asked first', () => {
  const list = { a: { strength: 3, due: 9 }, b: { strength: 1, due: 5 }, c: { strength: 2, due: 20 } };
  assert.deepEqual(urgent(list, 10), ['b', 'a']);
  assert.deepEqual(urgent(list, 10, true), ['b', 'a', 'c']);
});

test('the streak survives until the end of the next day', () => {
  assert.equal(streak([1, 2, 3], 3), 3);
  assert.equal(streak([1, 2, 3], 4), 3);
  assert.equal(streak([1, 2, 3], 5), 0);
  assert.equal(streak([1, 3], 3), 1);
  assert.equal(streak([], 3), 0);
});

test('choices: the right one is always there, once, and nothing twice', () => {
  for (let i = 0; i < 50; i++) {
    const list = choices('a', ['a', 'b', 'c'], ['b', 'd', 'e', 'f']);
    assert.equal(list.length, 4);
    assert.equal(new Set(list).size, 4);
    assert.ok(list.includes('a') && list.includes('b') && list.includes('c'));
  }
});

test('a missed sign does not land next to itself', () => {
  const lesson = new Lesson(lessonSteps(['a', 'b', 'c']));
  while (lesson.step.kind !== 'pick') lesson.answer(null);
  lesson.answer(false);
  const at = lesson.steps.flatMap((s, i) => (i >= lesson.at && s.id === 'a' ? [i] : []));
  at.forEach((i, k) => k && assert.ok(i - at[k - 1] > 1));
});
