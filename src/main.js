// The screens: welcome, the path, all signs, a lesson, and the end of a lesson.

import { loadCourse, loadSign } from './data.js';
import { PEOPLE } from './figure.js';
import { LANGS, REVIEWED } from './i18n.js';
import { again, choices, Lesson, lessonSteps, mixSteps, path, RULES, STRONGEST, withoutCamera } from './lesson.js';
import { calm, caption, COLORS, INK, label, stars as paintStars, skeleton, wall } from './paint.js';
import { Player } from './player.js';
import { addStars, currentStreak, due, finishLesson, met, practisedToday, progress, resetProgress, setting, strength } from './progress.js';
import { canRecord, startRecording } from './recorder.js';
import { Replay } from './replay.js';
import { COUNT, engineText, Session } from './session.js';

const PASS = 2; // stars for a right answer
const WALLS = ['#cfe0ff', '#ffe3a3', '#ffd2c7', '#c6ecd6', '#e5d6ff', '#bfe9ef', '#ffd6e4', '#e0e8a8', '#d4dcf7', '#f8d9b0'];

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const ctx = canvas.getContext('2d', { alpha: false });
const player = new Player(); // the signer on the stage
const session = new Session($('camera'), () => { if (screen === 'play') renderCamera(); });

let T = LANGS[progress.settings.lang] ?? LANGS.en;
let units = [];
let signs = {}; // id -> { id, en, ms, camera, unit, color, person }
let nodes = [];
let screen = 'welcome';
let from = 'home'; // the screen to return to after a lesson

const word = (s) => s[progress.settings.lang] ?? s.en;
const other = (s) => (progress.settings.lang === 'ms' ? s.en : s.ms);
const otherLang = () => (progress.settings.lang === 'ms' ? 'en' : 'ms');
const noCamera = (id) => !signs[id].camera;

// ---- Small helpers ----

function element(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}
function icon(name, className = '') {
  const box = document.createElement('template');
  box.innerHTML = `<svg aria-hidden="true" class="${className}"><use href="#i-${name}"/></svg>`;
  return box.content.firstChild;
}
const button = (text, onclick, className = 'plain') => element('button', { type: 'button', className, textContent: text, onclick });
function starRow(n) {
  const row = element('span', { className: 'stars' }, ...[1, 2, 3].map((i) => icon('star', i <= n ? 'on' : '')));
  row.setAttribute('role', 'img');
  row.setAttribute('aria-label', T.starsOf(n));
  return row;
}
function memoryBar(id) {
  const bar = element('span', { className: 'memory' }, element('i'));
  bar.firstChild.style.width = `${(100 * strength(id)) / STRONGEST}%`;
  bar.setAttribute('role', 'img');
  bar.setAttribute('aria-label', T.strength(strength(id), STRONGEST));
  return bar;
}

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 4200);
}

/** A still picture of a sign, drawn when it scrolls into view. */
const pictures = new WeakMap();
const seen = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    seen.unobserve(target);
    const { id, time } = pictures.get(target);
    loadSign(id).then((data) => {
      const w = target.clientWidth, h = target.clientHeight, ratio = Math.min(2, devicePixelRatio || 1);
      if (!w) return;
      target.width = w * ratio;
      target.height = h * ratio;
      const still = signer(id, data, data.model);
      still.hold(time ?? data.facts.moments[1]);
      still.draw(target.getContext('2d'), { x: 0, y: 0, w: target.width, h: target.height });
    }).catch(() => {});
  }
}, { rootMargin: '200px' });
function picture(id, time) {
  const node = element('canvas');
  node.setAttribute('aria-hidden', 'true');
  pictures.set(node, { id, time });
  seen.observe(node);
  return node;
}

/** A player with the right person. Recording and person go together, so that changing signer shows. */
function signer(id, data, take, into = new Player()) {
  into.person = (signs[id].person + take - data.model + PEOPLE * 8) % PEOPLE;
  into.mirror = progress.settings.leftHanded;
  into.load(data.takes[take]);
  return into;
}

// ---- Screens ----

function show(name) {
  screen = name;
  document.body.dataset.screen = name;
  render();
  fitCanvas();
  if (name === 'home' || name === 'signs') { from = name; $(name).focus?.(); }
}

function render() {
  document.documentElement.lang = progress.settings.lang;
  for (const node of document.querySelectorAll('[data-t]')) node.textContent = T[node.dataset.t];
  for (const node of document.querySelectorAll('[data-label]')) node.setAttribute('aria-label', T[node.dataset.label]);
  for (const node of document.querySelectorAll('[data-review]')) node.hidden = REVIEWED;
  for (const node of document.querySelectorAll('[data-points]')) node.replaceChildren(...T.aboutPoints.map((text) => element('li', { textContent: text })));
  for (const node of document.querySelectorAll('[data-setting]')) node.checked = progress.settings[node.dataset.setting];
  for (const node of document.querySelectorAll('.langs')) {
    node.replaceChildren(...[['en', 'English'], ['ms', 'Bahasa Malaysia']].map(([lang, name]) => {
      const b = button(name, () => { setting('lang', lang); T = LANGS[lang]; render(); }, '');
      if (node.closest('#top') && lang === 'ms') { b.textContent = 'BM'; b.setAttribute('aria-label', name); b.title = name; }
      b.lang = lang;
      b.setAttribute('aria-pressed', lang === progress.settings.lang);
      return b;
    }));
  }
  $('how').replaceChildren(...T.how.map((text) => element('li', { textContent: text })));
  $('engine').textContent = engineText();
  const days = currentStreak();
  $('stat-streak').classList.toggle('on', practisedToday());
  for (const [id, n, text] of [['stat-streak', days, T.days(days)], ['stat-points', progress.points, T.points(progress.points)]]) {
    $(id).querySelector('b').textContent = n;
    $(id).title = text;
  }
  for (const tab of $('tabs').children) tab.toggleAttribute('aria-current', tab.dataset.go === screen);
  if (screen === 'home') renderHome();
  if (screen === 'signs') renderSigns();
  if (screen === 'play') renderStep();
  if (screen === 'done') renderDone();
}

function renderHome() {
  const ready = due().length;
  $('review').hidden = !ready;
  $('review-due').textContent = T.reviewDue(ready);
  const current = nodes.findIndex((n) => !progress.lessons[n.key]);
  $('path').replaceChildren(...units.map((unit, u) => {
    const mine = nodes.filter((n) => n.unit === unit.id);
    const box = element('section', { className: 'unit' },
      element('header', {}, element('div', {}, element('p', { textContent: T.unit(u + 1) }), element('h2', { textContent: word(unit) })), picture(unit.signs[0].id)),
      element('ol', { className: 'nodes' }, ...mine.map((node, k) => {
        const at = nodes.indexOf(node), done = !!progress.lessons[node.key], open = done || at === current;
        const go = element('button', { type: 'button', className: 'node', onclick: () => (open ? startLesson(node) : toast(T.locked)) },
          element('i', {}, icon(done ? 'check' : !open ? 'lock' : node.kind === 'mix' ? 'star' : 'play')),
          element('span', {}, element('strong', { textContent: node.kind === 'mix' ? T.mix : T.lesson(k + 1) }),
            element('small', { textContent: node.kind === 'mix' ? '' : node.fresh.map((id) => word(signs[id])).join(', ') })));
        if (!open) go.setAttribute('aria-disabled', 'true');
        return element('li', { className: done ? 'done' : open ? 'now' : 'locked' }, go);
      })));
    box.style.setProperty('--unit', unit.color);
    return box;
  }));
  if (!homeSeen) { homeSeen = true; $('path').querySelector('.now')?.closest(current > 2 ? 'li' : 'section').scrollIntoView({ block: current > 2 ? 'center' : 'start' }); }
}
let homeSeen = false;

function renderSigns() {
  const scroll = $('signs').scrollTop;
  $('signs').replaceChildren(...units.flatMap((unit) => {
    const cards = element('div', { className: 'cards' }, ...unit.signs.map((s) => {
      const known = progress.signs[s.id];
      const card = element('button', { type: 'button', className: 'card', onclick: () => startFree(s.id) },
        picture(s.id), element('strong', { textContent: word(s) }), element('small', { textContent: other(s), lang: otherLang() }),
        s.camera ? null : element('em', { textContent: T.byChoosing }), known?.memory ? memoryBar(s.id) : null);
      card.dataset.id = s.id;
      return card;
    }));
    cards.style.setProperty('--unit', unit.color);
    return [element('h2', { textContent: word(unit) }), cards];
  }));
  $('signs').scrollTop = scroll;
}

// ---- A lesson ----

let lesson = null; // Lesson, plus { ids, key?, free? }
let sign = null; // the sign of this step, with its recordings in `data`
let take = 0;
let shown = null; // { kind, ... } what the feedback says, or null while the step is open
let options = []; // for meaning and pick
let tiles = []; // players of the pictures to pick from
let moment = null;
let result = null, replay = null, tries = 0;
let busy = 0;

function startLesson(node) {
  const older = due(true).filter((id) => !node.fresh.includes(id));
  const steps = node.kind === 'new' ? lessonSteps(node.fresh, older) : mixSteps(node.fresh);
  begin(new Lesson(withoutCamera(steps, noCamera), { key: node.key }));
}

function startReview() {
  begin(new Lesson(withoutCamera(mixSteps(due(true).slice(0, RULES.reviewSession)), noCamera)));
}

/** From the list of signs: watch one and try it, as often as you like. */
function startFree(id) {
  begin(new Lesson([{ kind: 'meet', id }, { kind: 'copy', id }], { free: true }));
}

function begin(next) {
  lesson = next;
  lesson.ids = [...new Set(lesson.steps.map((s) => s.id))];
  for (const id of lesson.ids) loadSign(id).catch(() => {}); // so that the next steps are ready
  openStep();
}

async function openStep() {
  if (lesson.finished) return end();
  const mine = ++busy, { step } = lesson;
  session.rest();
  shown = result = replay = moment = null;
  tries = 0;
  tiles = [];
  options = [];
  if (step.kind === 'meaning' || step.kind === 'pick') {
    const unit = signs[step.id].unit.signs.map((s) => s.id);
    const known = new Set([...met(), ...lesson.steps.slice(0, lesson.at + 1).map((s) => s.id)]);
    const near = [...lesson.ids, ...unit].filter((id) => known.has(id)), far = [...known, ...unit];
    // Words may be new ones, but pictures of signs never seen before would only confuse.
    options = choices(step.id, near, far, step.kind === 'pick' ? Math.min(RULES.choices, Math.max(2, known.size)) : RULES.choices);
  }
  let data, all;
  try {
    [data, ...all] = await Promise.all([step.id, ...(step.kind === 'pick' ? options : [])].map(loadSign));
  } catch (error) {
    console.error(error);
    if (mine === busy) { toast(T.problem.data); leave(); }
    return;
  }
  if (mine !== busy) return;
  sign = { ...signs[step.id], data };
  // A sign that comes back is shown by another signer now and then: you learn the sign, not the person.
  const typical = data.takes.map((_, i) => i).filter((i) => !data.odd.includes(i));
  take = ['meaning', 'pick'].includes(step.kind) ? typical[Math.floor(Math.random() * typical.length)] : data.model;
  player.yaw = 0;
  player.speed = 1;
  signer(sign.id, data, take, player);
  if (step.kind === 'pick') tiles = options.map((id, i) => signer(id, all[i], id === step.id ? take : all[i].model));
  show('play');
  if (isCamera()) openCameraStep();
}

const isCamera = () => ['copy', 'recall'].includes(lesson?.step?.kind);

function next(ok) {
  if (lesson.free) return leave();
  lesson.answer(ok);
  openStep();
}

async function leave() {
  busy += 1;
  if (stopRecording) await toggleRecording();
  session.close();
  lesson = null;
  show(from);
}

function end() {
  busy += 1;
  session.close();
  if (stopRecording) toggleRecording();
  finishLesson(lesson, lesson.ids);
  $('feedback').replaceChildren();
  from = 'home';
  show('done');
}

// ---- The parts of a step ----

function renderStep() {
  const { step } = lesson, play = $('play');
  play.dataset.sign = step.id;
  play.className = [step.kind, lesson.free ? 'free' : '', step.kind === 'meet' ? 'turnable' : ''].join(' ');
  play.style.setProperty('--unit', signs[step.id].color);
  $('bar').firstChild.style.width = `${100 * lesson.progress}%`;
  $('bar').setAttribute('aria-valuenow', Math.round(100 * lesson.progress));
  const title = { meet: lesson.free ? T.askFree : T.askMeet, copy: T.askCopy, recall: T.askRecall, meaning: T.askMeaning, pick: T.askPick }[step.kind];
  const [p, h] = $('ask').children;
  p.textContent = title;
  $('ask').classList.toggle('question', step.kind === 'meaning');
  h.replaceChildren(...(step.kind === 'meaning' ? [] : [word(sign), element('small', { textContent: other(sign), lang: otherLang() })]));
  renderFacts();
  const extra = { meet: meetExtra, meaning: () => [answers()], pick: () => [answers()] }[step.kind];
  $('extra').replaceChildren(...(extra?.() ?? []));
  renderCamera();
  renderFeedback();
}

function renderFacts() {
  const { hands, zone } = sign.data.facts;
  const swap = { left: 'right', right: 'left', both: 'both' };
  $('facts').replaceChildren(...(lesson.step.kind === 'meet'
    ? [T.hands[progress.settings.leftHanded ? swap[hands] : hands], T.at[zone]].map((text) => element('span', { textContent: text })) : []));
}

function meetExtra() {
  const press = (b, on) => { b.setAttribute('aria-pressed', on); return b; };
  const all = sign.data.takes.length, turned = Math.abs(player.goal) > 0.5;
  const three = element('div', { id: 'moments' }, ...sign.data.facts.moments.map((_, i) => {
    const time = momentsOf(take)[i];
    return press(element('button', { type: 'button', onclick: () => {
      moment = moment === i ? null : i;
      if (moment === null) player.replay(); else player.hold(time);
      renderStep();
    } }, pictureOf(take, time), element('span', { textContent: T.moments[i] })), moment === i);
  }));
  const notes = [sign.data.odd.length ? T.varies : '', sign.camera ? '' : T.noScore].filter(Boolean).join(' ');
  return [
    element('div', { className: 'row' },
      press(button(T.slow, () => { player.speed = player.speed === 1 ? 0.5 : 1; if (!player.playing) player.replay(); moment = null; renderStep(); }, 'tool'), player.speed < 1),
      press(button(T.side, () => { player.face(turned ? 0 : 1.15); renderStep(); }, 'tool'), turned),
      all > 1 ? button(T.version(take + 1, all), () => { take = (take + 1) % all; moment = null; signer(sign.id, sign.data, take, player); renderStep(); }, 'tool') : null),
    three,
    notes ? element('p', { className: 'note', textContent: notes }) : null,
  ].filter(Boolean);
}

const momentsOf = (i) => (i === sign.data.model ? sign.data.facts.moments : sign.data.momentsOf(i));
function pictureOf(i, time) {
  const node = element('canvas', { width: 300, height: 268 });
  node.setAttribute('aria-hidden', 'true');
  const still = signer(sign.id, sign.data, i);
  still.hold(time);
  still.draw(node.getContext('2d'), { x: 0, y: 0, w: 300, h: 268 });
  return node;
}

function answers() {
  const { step } = lesson;
  return element('div', { className: `answers ${{ 2: 'two', 3: 'three' }[options.length] ?? ''}` }, ...options.map((id, i) => {
    const b = button(step.kind === 'meaning' ? word(signs[id]) : '', () => answer(id), '');
    b.disabled = !!shown;
    if (shown && id === step.id) b.className = 'good';
    else if (shown?.chosen === id) b.className = 'bad';
    b.dataset.id = id;
    if (step.kind === 'pick') {
      b.append(element('canvas'));
      b.style.setProperty('--unit', signs[step.id].color);
      if (shown) b.append(element('span', { textContent: word(signs[id]) }));
      else b.setAttribute('aria-label', T.option(i + 1));
    }
    return b;
  }));
}

function answer(id) {
  if (shown) return;
  const ok = id === lesson.step.id;
  shown = { kind: 'choice', ok, chosen: id };
  navigator.vibrate?.(ok ? 30 : [40, 60, 40]);
  renderStep();
}

function renderFeedback() {
  const box = $('feedback'), dock = $('dock');
  box.className = shown?.tone ?? (shown ? (shown.ok ? 'good' : 'bad') : '');
  if (!shown) {
    box.replaceChildren();
    if (lesson.step.kind === 'meet') {
      dock.replaceChildren(...(lesson.free
        ? (sign.camera ? [button(T.tryIt, tryFree, 'primary')] : [button(T.toHome, leave, 'primary')])
        : [button(T.next, () => next(null), 'primary')]));
    } else if (!isCamera()) dock.replaceChildren();
    if (!isCamera()) dock.dataset.key = '';
    return;
  }
  const { step } = lesson;
  let parts = [];
  if (shown.kind === 'choice') {
    parts = [
      element('h3', { textContent: shown.ok ? T.right : step.kind === 'meaning' ? T.wrongMeaning(word(sign)) : T.wrongPick(word(signs[shown.chosen])) }),
      shown.ok ? null : element('p', { textContent: T.comesBack }),
      element('div', { className: 'row' }, button(T.next, () => next(shown.ok), 'primary')),
    ];
  } else if (shown.kind === 'rated') {
    const passed = result.stars >= PASS || lesson.passed === step;
    const tips = tipTexts().map((textContent) => element('li', { textContent }));
    if (!tips.length) tips.push(element('li', { textContent: T.noTips }));
    if (result.mirrored && !result.rival && !progress.settings.leftHanded) tips.push(element('li', { textContent: T.leftSeen, className: 'info' }));
    const retry = button(T.tryAgain, openCameraStep, passed ? 'plain' : 'primary');
    const on = button(lesson.free ? T.toHome : T.next, () => next(passed), passed ? 'primary' : 'plain');
    parts = [
      element('h3', {}, starRow(result.stars), T.rating[result.stars]),
      element('ol', {}, ...tips),
      element('div', { className: 'row' }, ...(passed ? [retry, on] : [on, retry])),
    ];
  } else {
    parts = [
      element('p', { textContent: result.status === 'lost' ? T.status.lost(T.handName[result.side]) : T.status[result.status] }),
      element('div', { className: 'row' }, button(T.skip, () => next(null)), button(T.tryAgain, openCameraStep, 'primary')),
    ];
  }
  box.replaceChildren(...parts.filter(Boolean));
  box.querySelector('.primary')?.focus({ preventScroll: true });
}

function tryFree() {
  lesson.answer(null);
  openStep();
}

// ---- In front of the camera ----

function openCameraStep() {
  shown = result = replay = null;
  player.yaw = 0;
  player.speed = 1;
  take = sign.data.model;
  signer(sign.id, sign.data, take, player);
  player.mirror = !progress.settings.leftHanded; // like your own picture in a mirror
  session.begin(sign.data.duration);
  renderStep();
  loadRivals(); // in the background, for the rating
  keepAwake();
}

const loadRivals = () => Promise.all(Object.values(signs).filter((s) => s.camera && s.id !== sign.id).map((s) => loadSign(s.id).catch(() => null))).then((all) => all.filter(Boolean));

async function rate() {
  const mine = busy, judged = await session.rate(sign.data, loadRivals);
  if (!judged || mine !== busy) return;
  result = judged;
  tries += 1;
  if (result.status === 'ok') {
    addStars(sign.id, result.stars);
    if (result.stars >= PASS) lesson.passed = lesson.step;
    replay = new Replay(result, session.shots, session.attempt, { w: session.picture.width, h: session.picture.height }, sign.data, player.person);
    shown = { kind: 'rated', tone: result.stars >= PASS ? 'good' : 'calm' };
  } else shown = { kind: 'unseen', tone: 'calm' };
  navigator.vibrate?.(30);
  renderStep();
}

let lastHint = '';
/** What changes while the camera runs: the hint, the buttons under it, the record button. */
function renderCamera() {
  const on = isCamera() && !shown, { phase } = session;
  let text = '', tone = '';
  if (on) {
    if (phase === 'problem') { text = T.problem[session.problem]; tone = 'problem'; }
    else if (phase === 'opening') text = T.opening;
    else if (phase === 'loading') text = session.loaded < 1 ? T.loading(Math.round(session.loaded * 100)) : T.warming;
    else if (phase === 'ready') {
      text = session.framing !== 'ready' ? T[session.framing] : session.handsUp ? T.lowerFirst : T.ready;
      if (session.framing === 'ready' && !session.handsUp) tone = 'good';
    } else if (phase === 'sign') {
      text = session.missing ? T.noHand(T.handName[session.missing]) : T.lower;
      if (session.missing) tone = 'problem';
    } else if (phase === 'check') text = T.checking;
  }
  if (text + tone !== lastHint || $('hint').childElementCount !== (text ? 1 : 0)) {
    lastHint = text + tone;
    $('hint').replaceChildren(...(text ? [element('span', { textContent: text, className: tone })] : []));
  }
  const record = $('record');
  record.hidden = !(canRecord() && (isCamera() || stopRecording));
  record.lastElementChild.textContent = stopRecording ? T.stop : T.record;
  if (!on) return;
  const main = phase === 'problem' ? button(T.retry, openCameraStep, 'primary')
    : phase === 'sign' ? button(T.done, rate, 'primary')
      : Object.assign(button(T.go, () => session.countdown(), 'primary'), { disabled: phase !== 'ready' });
  const waiting = ['opening', 'loading', 'ready', 'problem'].includes(phase);
  const peek = lesson.step.kind === 'recall' && waiting && phase !== 'problem'
    ? button(T.showMe, () => { // help is fine, but then the sign is not known yet
      lesson.missed.set(sign.id, lesson.missed.get(sign.id) ?? 1);
      lesson.steps[lesson.at] = { ...again(lesson.step), again: false };
      renderStep();
    }) : null;
  const key = [phase, lesson.step.kind, progress.settings.lang].join();
  if ($('dock').dataset.key === key && $('dock').childElementCount) return;
  $('dock').dataset.key = key;
  $('dock').replaceChildren(...[peek, main,
    waiting && !lesson.free ? button(T.noCamera, () => { lesson.dropCamera(() => true); $('dock').dataset.key = ''; openStep(); }, 'quiet') : null].filter(Boolean));
}

function tipTexts() {
  const list = result.rival ? [T.tip.rival({ sign: word(signs[result.rival]) })] : [];
  for (const t of result.tips) {
    if (list.length >= 2) break;
    list.push(T.tip[t.kind]({ hand: t.hand && T.handName[t.hand], zone: T.zones[t.to], finger: T.fingers[t.finger], way: T.ways[t.way] }));
  }
  if (!list.length && result.stars < 3) list.push(T.tip.general());
  return list;
}

// ---- The end of a lesson ----

function renderDone() {
  const sums = [[`+${lesson.points}`, T.earned], [`${lesson.right}/${lesson.asked}`, T.score], [currentStreak(), T.streak]];
  $('done').firstElementChild.replaceChildren(
    element('h1', { textContent: T.lessonDone }),
    element('p', { className: 'lead', textContent: lesson.perfect ? T.perfect : '' }),
    element('div', { className: 'sums' }, ...sums.map(([n, text]) => element('div', {}, element('b', { textContent: n }), text))),
    element('h2', { textContent: T.learned }),
    element('ul', {}, ...lesson.ids.map((id) => element('li', {}, word(signs[id]), memoryBar(id)))),
    element('p', { textContent: T.comeBack }),
    button(T.toHome, () => { homeSeen = false; show('home'); }, 'primary'),
  );
}

// ---- Drawing ----

function fitCanvas() {
  if (stopRecording) return; // a recording keeps its size
  const box = $('stage-box'), ratio = Math.min(devicePixelRatio || 1, 2, 1700 / Math.max(box.clientWidth, box.clientHeight, 1));
  const w = 2 * Math.round(box.clientWidth * ratio / 2), h = 2 * Math.round(box.clientHeight * ratio / 2);
  if (w && h && (canvas.width !== w || canvas.height !== h)) { canvas.width = w; canvas.height = h; }
}
new ResizeObserver(fitCanvas).observe($('stage-box'));

function loop(now) {
  requestAnimationFrame(loop);
  if (document.hidden) return;
  if (screen === 'welcome') return drawWelcome(now);
  if (screen !== 'play' || !sign || !lesson?.step) return;
  const full = { x: 0, y: 0, w: canvas.width, h: canvas.height };
  player.tick(now);
  if (lesson.step.kind === 'pick') return drawTiles(now);
  if (!isCamera()) player.draw(ctx, full, sign.color, bones());
  else {
    if (!shown && session.tick(now)) rate();
    if (replay) drawResult(now, full);
    else if (shown) player.draw(ctx, full, sign.color, bones());
    else drawCamera(now, full);
  }
  if (stopRecording) credit(full);
}

function size(node, limit = 2) {
  const ratio = Math.min(devicePixelRatio || 1, limit), w = Math.round(node.clientWidth * ratio), h = Math.round(node.clientHeight * ratio);
  if (node.width !== w || node.height !== h) { node.width = w; node.height = h; }
  return { x: 0, y: 0, w, h };
}

/** The skeleton over the signer, if it is switched on. */
const bones = () => (progress.settings.skeleton ? {} : null);

function drawTiles(now) {
  document.querySelectorAll('.answers canvas').forEach((node, i) => {
    const box = size(node), c = node.getContext('2d');
    if (!tiles[i] || !box.w || !box.h) return;
    c.clearRect(0, 0, box.w, box.h);
    tiles[i].tick(now);
    tiles[i].draw(c, box);
  });
}

const hero = new Player();
let heroAt = 0, heroIndex = -1;
function drawWelcome(now) {
  const box = size($('hero')), c = $('hero').getContext('2d'), all = Object.values(signs).filter((s) => s.camera);
  if (all.length && now > heroAt) {
    heroAt = Infinity;
    const s = all[(heroIndex = (heroIndex + 1) % all.length)];
    loadSign(s.id).then((data) => { signer(s.id, data, data.model, hero); heroAt = performance.now() + data.takes[data.model].at(-1).t + 500; })
      .catch(() => { heroAt = performance.now() + 5000; });
  }
  hero.tick(now);
  wall(c, box, '#ffc93c');
  hero.draw(c, { ...box, y: box.h * 0.1, h: box.h * 0.9 });
}

const ease = (u) => 1 - (1 - Math.min(1, Math.max(0, u))) ** 3;

function drawCamera(now, { w, h }) {
  const { phase, since } = session, unit = Math.min(w, h);
  ctx.fillStyle = sign.color;
  ctx.fillRect(0, 0, w, h);
  const showSigner = lesson.step.kind === 'copy' && phase !== 'problem';
  // Side by side if there is room, otherwise the signer sits in a corner of your picture.
  const wide = w > h * 1.25;
  const you = wide && showSigner ? { x: w * 0.44, y: 0, w: w * 0.56, h } : { x: 0, y: 0, w, h };
  drawYou(you, wide && showSigner);
  if (showSigner) {
    const side = Math.min(w * 0.34, h * 0.36), pad = unit * 0.03;
    const box = wide ? { x: 0, y: 0, w: w * 0.44, h } : { x: pad, y: pad, w: side, h: side * 1.05 };
    if (wide) player.draw(ctx, box, sign.color, bones());
    else {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(box.x, box.y, box.w, box.h, unit * 0.045);
      ctx.lineWidth = unit * 0.02;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.clip();
      player.draw(ctx, box, sign.color, bones());
      ctx.restore();
    }
  }
  const cx = you.x + you.w / 2, cy = you.y + you.h / 2;
  if (stopRecording) label(ctx, word(sign), w / 2, h * 0.86, unit * 0.07, { max: w * 0.9 });
  if (phase === 'count') {
    const left = COUNT - (now - since) / 1000, u = 1 - (left % 1 || 1);
    if (left <= 0) return;
    const r = unit * 0.2 * (calm() ? 1 : 1.25 - 0.25 * ease(u * 2.5));
    ctx.fillStyle = COLORS.go;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, 7);
    ctx.fill();
    caption(ctx, String(Math.ceil(left)), cx, cy + r * 0.06, r * 1.25, { color: INK });
  } else if (phase === 'sign') {
    const u = (now - since) / 800;
    if (u < 1) {
      ctx.save();
      ctx.globalAlpha = 1 - u ** 3;
      label(ctx, T.now, cx, cy, unit * 0.13, { back: COLORS.go, color: INK, max: you.w * 0.9 });
      ctx.restore();
    }
    ctx.lineWidth = unit * 0.022; // a frame: now you are being watched
    ctx.strokeStyle = session.missing ? COLORS.wrong : COLORS.go;
    ctx.strokeRect(you.x + ctx.lineWidth / 2, you.y + ctx.lineWidth / 2, you.w - ctx.lineWidth, you.h - ctx.lineWidth);
  }
}

/** Your own picture, as in a mirror, filling the box around your shoulders. */
function drawYou(box, tight) {
  const { frame, video } = session, source = frame ? session.picture : video;
  const vw = frame ? source.width : video.videoWidth, vh = frame ? source.height : video.videoHeight;
  if (!session.live || !vw) return;
  const fit = Math.min(box.w / vw, box.h / vh), fill = Math.max(box.w / vw, box.h / vh);
  const k = tight ? fill : Math.min(fill, fit * 1.3); // hands at the edge must stay visible
  const w = Math.min(box.w, vw * k), h = Math.min(box.h, vh * k), x = box.x + (box.w - w) / 2, y = box.y + (box.h - h) / 2;
  const sx = (vw - w / k) / 2, sy = (vh - h / k) / 2;
  ctx.save();
  ctx.translate(x + w, y);
  ctx.scale(-1, 1);
  ctx.drawImage(source, sx, sy, w / k, h / k, 0, 0, w, h);
  ctx.restore();
  if (!progress.settings.skeleton || !frame) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  skeleton(ctx, frame, (p) => [x + w - (p[0] - sx) * k, y + (-p[1] - sy) * k], Math.max(2.5, Math.min(w, h) * 0.008));
  ctx.restore();
}

function drawResult(now, { w, h }) {
  // In a recording the words go into the picture too: the panel next to it is not in the video.
  const talk = !!stopRecording, unit = Math.min(w, h), foot = talk ? unit * 0.44 : 0;
  replay.draw(ctx, { x: 0, y: 0, w, h: h - foot }, now, sign.color, { you: T.you, signer: T.signer }, progress.settings.skeleton);
  if (!talk) return;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, h - foot, w, foot);
  const s = unit * 0.075;
  let y = h - foot + s * 0.95;
  caption(ctx, word(sign), w / 2, y, s, { max: w * 0.9, color: INK });
  paintStars(ctx, result.stars, w / 2, y += s * 1.15, s * 0.5);
  caption(ctx, T.rating[result.stars], w / 2, y += s * 1.05, s * 0.75, { max: w * 0.9, color: INK });
  y += s * 0.9;
  for (const line of wrap(tipTexts()[0] ?? T.noTips, s * 0.55, w * 0.9).slice(0, 2)) { caption(ctx, line, w / 2, y, s * 0.55, { weight: 500, color: INK }); y += s * 0.66; }
}

function wrap(text, px, max) {
  ctx.font = `500 ${px}px "Instrument Sans", system-ui, sans-serif`;
  const lines = [''];
  for (const part of text.split(' ')) {
    const longer = `${lines.at(-1)} ${part}`.trim();
    if (ctx.measureText(longer).width > max && lines.at(-1)) lines.push(part);
    else lines[lines.length - 1] = longer;
  }
  return lines;
}

/** The licence asks for credit wherever the signs go, so it travels inside the video. */
function credit({ w, h }) {
  const s = Math.min(w, h) * 0.023;
  label(ctx, 'ISYARAT · MySign dataset (Shen et al. 2026), CC BY-NC-SA 4.0', w / 2, h - s * 1.1, s, { back: 'rgba(255,255,255,0.85)', color: INK, max: w });
}

// ---- Recording ----

let stopRecording = null;
let clip = null;

async function toggleRecording() {
  if (!stopRecording) {
    const box = $('stage-box');
    // One size for the whole video, whatever the screen does meanwhile.
    [canvas.width, canvas.height] = box.clientWidth > box.clientHeight && innerWidth > innerHeight ? [1280, 720] : [720, 1280];
    stopRecording = startRecording(canvas);
    document.body.classList.add('recording');
    renderCamera();
    return;
  }
  const stop = stopRecording;
  stopRecording = null;
  document.body.classList.remove('recording');
  renderCamera();
  clip = await stop();
  fitCanvas();
  const url = URL.createObjectURL(clip);
  $('clip').src = url;
  $('save').href = url;
  $('save').download = clip.name;
  $('share').hidden = !navigator.canShare?.({ files: [clip] });
  $('result').showModal();
}

// ---- Events ----

$('begin').addEventListener('click', () => show('home'));
$('review').addEventListener('click', startReview);
$('record').addEventListener('click', toggleRecording);
$('quit').addEventListener('click', () => { if (lesson.free || lesson.at === 0 || confirm(T.quitAsk)) leave(); });
for (const tab of $('tabs').children) tab.addEventListener('click', () => show(tab.dataset.go));
for (const b of document.querySelectorAll('.open-about')) b.addEventListener('click', () => {
  $('about').showModal();
  $('about').scrollTop = 0; // the browser jumps to the first link
});
for (const box of document.querySelectorAll('[data-setting]')) box.addEventListener('change', () => setting(box.dataset.setting, box.checked));
$('reset').addEventListener('click', () => { if (confirm(T.resetAsk)) { resetProgress(); render(); } });
$('share').addEventListener('click', () => navigator.share({ files: [clip] }).catch(() => {}));
$('result').addEventListener('close', () => {
  $('clip').pause();
  URL.revokeObjectURL($('clip').src);
  $('clip').removeAttribute('src');
});
for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  if (lesson?.step?.kind !== 'meet') return;
  drag = e.clientX;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (drag === null) return;
  player.turn((e.clientX - drag) / 130);
  drag = e.clientX;
});
for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => { drag = null; });

/** The phone is propped up and nobody touches it, so stop the screen from sleeping. */
async function keepAwake() {
  try { await navigator.wakeLock?.request('screen'); } catch { /* low battery mode: nothing to do */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && session.live) { keepAwake(); $('camera').play().catch(() => {}); }
});

// ---- Start ----

render();
requestAnimationFrame(loop);
try {
  units = await loadCourse();
  let n = 0;
  units.forEach((unit, u) => {
    unit.color = WALLS[u % WALLS.length];
    for (const s of unit.signs) signs[s.id] = Object.assign(s, { unit, color: unit.color, person: n++ % PEOPLE });
  });
  nodes = path(units);
  if (progress.days.length) show('home'); // been here before
} catch (error) {
  console.error(error);
  $('begin').disabled = true;
  document.querySelector('#welcome .lead').textContent = T.problem.data;
}
