// Progress, kept on this device only.

import { remember, streak, urgent } from './lesson.js';

const KEY = 'isyarat-2';
const empty = () => ({ signs: {}, lessons: {}, days: [], points: 0, settings: { lang: 'en', leftHanded: false, skeleton: true } });

function read() {
  const fresh = empty();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { ...fresh, ...saved, settings: { ...fresh.settings, ...saved.settings } };
  } catch { return fresh; } // private mode or damaged data
}

export const progress = read();

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(progress)); } catch { /* private mode: kept until the page closes */ }
}

/** Days since 1970 by the clock on the wall, so that a day ends at midnight here. */
export function today(now = new Date()) {
  return Math.floor((now.getTime() - now.getTimezoneOffset() * 60000) / 86400000);
}

export function setting(name, value) {
  progress.settings[name] = value;
  save();
}

/** `memory` is what lesson.js needs: only signs that were met in a lesson have one. */
const memories = () => Object.fromEntries(Object.entries(progress.signs).filter(([, s]) => s.memory).map(([id, s]) => [id, s.memory]));
export const strength = (id) => progress.signs[id]?.memory?.strength ?? 0;
export const met = () => Object.keys(memories());
export const due = (fill = false) => urgent(memories(), today(), fill);
export const currentStreak = () => streak(progress.days, today());
export const practisedToday = () => progress.days.includes(today());

export function addStars(id, stars) {
  const sign = progress.signs[id] ??= {};
  sign.best = Math.max(sign.best ?? 0, stars);
  save();
}

/** `ids`: every sign in the lesson. */
export function finishLesson(lesson, ids) {
  for (const id of ids) {
    const sign = progress.signs[id] ??= {};
    sign.memory = remember(sign.memory, !lesson.missed.has(id), today());
  }
  if (lesson.key) progress.lessons[lesson.key] = (progress.lessons[lesson.key] ?? 0) + 1;
  progress.points += lesson.points;
  if (!practisedToday()) progress.days = [...progress.days, today()].slice(-400);
  save();
}

export function resetProgress() {
  const { settings } = progress;
  Object.assign(progress, empty(), { settings });
  save();
}
