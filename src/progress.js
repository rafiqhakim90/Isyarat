// Progress, kept on this device only.

const KEY = 'isyarat';
const empty = { signs: {}, quiz: { best: 0, played: 0 }, settings: { lang: 'ms', leftHanded: false } };

function read() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return {
      signs: saved.signs ?? {},
      quiz: { ...empty.quiz, ...saved.quiz },
      settings: { ...empty.settings, ...saved.settings },
    };
  } catch { return structuredClone(empty); } // private mode or damaged data
}

export const progress = read();

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(progress)); } catch { /* private mode: kept until the page closes */ }
}

export function setting(name, value) {
  progress.settings[name] = value;
  save();
}

export function addAttempt(id, stars) {
  const sign = progress.signs[id] ??= { best: 0, tries: 0 };
  sign.tries += 1;
  sign.best = Math.max(sign.best, stars);
  save();
}

export function addQuiz(score) {
  progress.quiz.played += 1;
  progress.quiz.best = Math.max(progress.quiz.best, score);
  save();
}

export function resetProgress() {
  progress.signs = {};
  progress.quiz = { ...empty.quiz };
  save();
}
