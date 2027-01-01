import { loadModels, openCamera } from './camera.js';
import { loadList, loadSign } from './data.js';
import { UP, viewOf } from './features.js';
import { backdrop, calm, caption, COLORS, drawBody, drawHand, FONT, rgba, Trails } from './glow.js';
import { LANGS, REVIEWED } from './i18n.js';
import { Overlay } from './overlay.js';
import { Player } from './player.js';
import { addAttempt, addQuiz, progress, resetProgress, setting } from './progress.js';
import { canRecord, startRecording } from './recorder.js';
import { judge } from './scoring.js';
import { Tracker } from './tracker.js';

const QUIZ_LENGTH = 5;
const QUIZ_PASS = 2; // stars for a right answer
const COUNT = 3;
const DOWN_MS = 700; // hands down this long ends the attempt
const STILL_MS = 1700; // so does holding still this long
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.200l2.7 5.6 6.1.8-4.5 4.2 1.1 6.100L12 17l-5.4 2.9 1.1-6.100L3.2 9.600l6.1-.8z"/></svg>';

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const ctx = canvas.getContext('2d', { alpha: false });
const video = $('camera');
const player = new Player(); // the sign, large
const small = new Player(); // the sign, in the corner while you practise

let T = LANGS[progress.settings.lang] ?? LANGS.ms;
let signs = [];
let sign = null; // { id, ms, en, ... , data }
let take = 0;
let screen = 'start';
let quiz = null; // { order, at, right, answered }
const word = (s) => s[progress.settings.lang] ?? s.ms;
const other = (s) => (progress.settings.lang === 'ms' ? s.en : s.ms);

// ---- Screens ----

function show(name) {
  screen = name;
  document.body.dataset.screen = name;
  render();
  fitCanvas();
}

/** Puts the words, buttons and states of the current screen in place. */
function render() {
  document.documentElement.lang = progress.settings.lang;
  for (const node of document.querySelectorAll('[data-t]')) node.textContent = T[node.dataset.t];
  for (const node of document.querySelectorAll('[data-label]')) node.setAttribute('aria-label', T[node.dataset.label]);
  for (const node of document.querySelectorAll('[data-review]')) node.hidden = REVIEWED;
  for (const node of document.querySelectorAll('[data-points]')) {
    node.replaceChildren(...T.aboutPoints.map((text) => element('li', { textContent: text })));
  }
  $('lang').textContent = progress.settings.lang === 'ms' ? 'English' : 'Bahasa Melayu';
  $('lang').lang = progress.settings.lang === 'ms' ? 'en' : 'ms';
  $('left-handed').checked = progress.settings.leftHanded;
  $('engine').textContent = engine ? `${engine.delegate}, ${Math.round(engine.ms)} ms` : '';

  const title = $('title');
  title.textContent = screen === 'list' ? 'ISYARAT' : quiz && screen !== 'start' ? T.quiz : '';
  if (sign && !quiz && ['learn', 'practice', 'result'].includes(screen)) {
    title.append(word(sign), element('small', { textContent: other(sign), lang: progress.settings.lang === 'ms' ? 'en' : 'ms' }));
  }
  if (quiz && quiz.at < quiz.order.length) title.append(element('small', { textContent: T.question(quiz.at + 1, quiz.order.length) }));

  if (screen === 'list') renderList();
  if (screen === 'learn') renderControls();
  if (screen === 'result') renderResult();
  if (screen === 'score') renderScore();
  renderDock();
  renderHint();
}

function element(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function button(text, onclick, className = 'plain') {
  return element('button', { type: 'button', className, textContent: text, onclick });
}

function starsHtml(n) {
  return [1, 2, 3].map((i) => (i <= n ? STAR.replace('<svg', '<svg class="on"') : STAR)).join('');
}

function renderList() {
  const box = $('signs');
  if (box.childElementCount !== signs.length) {
    box.replaceChildren(...signs.map((s) => {
      const picture = element('canvas', { width: 340, height: 340 });
      picture.setAttribute('aria-hidden', 'true');
      loadSign(s.id).then((data) => {
        const still = new Player();
        still.load(data.takes[data.model]);
        still.progress = 0.56;
        still.draw(picture.getContext('2d'), { x: 0, y: 0, w: 340, h: 340 });
      }).catch(() => {});
      const card = element('button', { type: 'button', className: 'card', onclick: () => openSign(s) },
        picture, element('strong'), element('small'), element('span', { className: 'stars' }));
      card.dataset.id = s.id;
      return card;
    }));
  }
  signs.forEach((s, i) => {
    const card = box.children[i], best = progress.signs[s.id]?.best;
    card.querySelector('strong').textContent = word(s);
    card.querySelector('small').textContent = other(s);
    const stars = card.querySelector('.stars');
    stars.innerHTML = starsHtml(best ?? 0);
    stars.setAttribute('role', 'img');
    stars.setAttribute('aria-label', best === undefined ? T.notTried : T.starsOf(best));
  });
  $('quiz-best').textContent = progress.quiz.played ? T.quizBest(progress.quiz.best) : '';
}

function renderControls() {
  $('pause').classList.toggle('off', !player.playing);
  $('pause').querySelector('span').textContent = player.playing ? T.pause : T.play;
  choices('speeds', [[1, '1×'], [0.5, '½×'], [0.25, '¼×']], player.speed, (v) => { player.speed = v; small.speed = v; });
  choices('views', [[0, T.front], [Math.PI / 2.4, T.side], [Math.PI, T.behind]], null, (v) => player.face(v));
  const all = sign.data.takes.length;
  $('take').querySelector('span').textContent = T.version(take + 1, all);
  $('take').hidden = all < 2;
}

function choices(id, options, current, pick) {
  $(id).replaceChildren(...options.map(([value, label]) => {
    const b = button(label, () => { pick(value); renderControls(); }, '');
    if (current !== null) b.setAttribute('aria-pressed', current === value);
    return b;
  }));
}

function renderDock() {
  const record = canRecord() && (screen === 'practice' || screen === 'result') ? recordButton() : null;
  const sets = {
    learn: () => [button(T.myTurn, () => practise(), 'primary')],
    practice: () => [
      record,
      quiz && phase !== 'problem' ? button(T.skip, skip) : null,
      phase === 'problem' ? button(T.retry, () => practise(), 'primary')
        : phase === 'sign' ? button(T.done, finish, 'primary')
          : Object.assign(button(T.go, countdown, 'primary'), { disabled: phase !== 'ready' }),
    ],
    result: () => (quiz
      ? [record, button(T.next, nextQuestion, 'primary')]
      : [record, button(T.watch, () => openSign(sign)), button(T.again, () => practise(), 'primary')]),
    score: () => [button(T.toList, goList), button(T.quizAgain, startQuiz, 'primary')],
  };
  $('dock').replaceChildren(...(sets[screen]?.() ?? []).filter(Boolean));
}

function recordButton() {
  const b = button('', toggleRecording, 'plain record');
  b.append(element('i'), stopRecording ? T.stop : T.record);
  return b;
}

let lastHint = '';
function renderHint() {
  let text = '', problemText = false;
  if (screen === 'learn') text = T.turnHint;
  if (screen === 'practice') {
    if (phase === 'problem') { text = T.problem[problem] ?? T.problem.tracker; problemText = true; }
    else if (phase === 'opening') text = T.opening;
    else if (phase === 'loading') text = loaded < 1 ? T.loading(Math.round(loaded * 100)) : T.warming;
    else if (phase === 'ready') text = T[framing];
    else if (phase === 'sign') text = T.lower;
    else if (phase === 'check') text = T.checking;
  }
  if (text === lastHint && $('hint').childElementCount === (text ? 1 : 0)) return;
  lastHint = text;
  $('hint').replaceChildren(...(text ? [element('span', { textContent: text, className: problemText ? 'problem' : '' })] : []));
}

// ---- List and sign ----

function goList() {
  if (stopRecording) toggleRecording();
  quiz = null;
  releaseCamera();
  show('list');
}

async function openSign(s) {
  if (stopRecording) toggleRecording();
  releaseCamera();
  const data = await loadOrTell(s);
  if (!data) return;
  sign = { ...s, data };
  take = data.model;
  player.yaw = 0;
  player.pitch = 0.04;
  playTake();
  show('learn');
}

async function loadOrTell(s) {
  try { return await loadSign(s.id); } catch (error) {
    console.error(error);
    alert(T.problem.data);
    return null;
  }
}

function playTake() {
  const lefty = progress.settings.leftHanded;
  player.mirror = player.leftHanded = lefty; // facing you
  small.mirror = !lefty; // like your own picture in a mirror
  small.leftHanded = lefty;
  player.load(sign.data.takes[take]);
  small.load(sign.data.takes[take]);
}

// ---- Practice ----

let engine = null; // the tracking models, once loaded
let loadingEngine = null;
let stream = null;
let phase = 'idle'; // opening, loading, ready, count, sign, check, problem
let problem = '';
let loaded = 0;
let framing = 'stepBack';
let tracker = new Tracker();
let frame = null; // newest tracked frame
let attempt = [];
let since = 0; // when the current phase began
let run = 0; // goes up when a practice is left, so that late answers are ignored
const trails = new Trails();

function setPhase(name) {
  phase = name;
  since = performance.now();
  renderDock();
  renderHint();
}

async function practise() {
  const mine = ++run;
  frame = null;
  tracker = new Tracker();
  trails.clear();
  if (!quiz) small.replay();
  problem = '';
  phase = 'opening';
  show('practice');
  try {
    if (!stream?.active) {
      const opened = await openCamera(video);
      if (mine !== run) { opened.getTracks().forEach((t) => t.stop()); return; }
      stream = opened;
      stream.getVideoTracks()[0].addEventListener('ended', () => {
        if (screen === 'practice') { problem = 'ended'; setPhase('problem'); }
      });
    }
    keepAwake();
    if (!engine) {
      setPhase('loading');
      loadingEngine ??= loadModels((p) => { loaded = p; renderHint(); });
      engine = await loadingEngine;
    }
    if (mine !== run) return;
    setPhase('ready');
  } catch (error) {
    console.error(error);
    if (mine !== run) return;
    loadingEngine = null;
    problem = T.problem[error.name] ? error.name : 'tracker';
    if (error.name === 'SecurityError') problem = 'NotAllowedError';
    if (error.name === 'AbortError') problem = 'NotReadableError';
    releaseCamera(false);
    setPhase('problem');
  }
}

function releaseCamera(leave = true) {
  if (leave) { run++; phase = 'idle'; }
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
  frame = null;
}

function countdown() {
  if (phase !== 'ready') return;
  trails.clear();
  setPhase('count');
}

let lastVideoTime = -1;
// The picture that was tracked is also the one that is shown, so the skeleton never trails behind it.
const shot = document.createElement('canvas');
const shotCtx = shot.getContext('2d', { alpha: false });
function track(now) {
  if (!engine || !stream || video.readyState < 2 || video.currentTime === lastVideoTime) return;
  if (!['ready', 'count', 'sign'].includes(phase)) return;
  lastVideoTime = video.currentTime;
  const k = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
  const w = Math.round(video.videoWidth * k), h = Math.round(video.videoHeight * k);
  if (shot.width !== w || shot.height !== h) { shot.width = w; shot.height = h; }
  shotCtx.drawImage(video, 0, 0, w, h);
  let raw;
  try { raw = engine.detect(shot, performance.now()); } catch (error) {
    console.error(error);
    problem = 'tracker';
    setPhase('problem');
    return;
  }
  frame = tracker.next(raw, w, h, now);
  for (const side of ['left', 'right']) if (frame.hands[side]) trails.add(side, frame.hands[side].picture[9], now);
  if (phase === 'ready') {
    framing = framed(frame, w, h);
    renderHint();
  }
  if (phase === 'sign') {
    attempt.push(frame);
    if (finished(now)) finish();
  }
}

function shoulders(f) {
  const { left_shoulder: l, right_shoulder: r } = f.body;
  return l && r && { x: (l[0] + r[0]) / 2, y: (l[1] + r[1]) / 2, width: Math.hypot(l[0] - r[0], l[1] - r[1]) };
}

function framed(f, w, h) {
  const s = shoulders(f);
  if (!s || !(f.body.nose || f.body.left_eye_smplhf)) return 'stepBack';
  if (s.width > 0.5 * w || (h + s.y) / s.width < 0.85) return 'tooClose';
  if (s.width < 0.09 * Math.max(w, h)) return 'tooFar';
  return 'ready';
}

/** Hands raised at some point, and now down again or held still. */
let upSince = null, downSince = null, stillSince = null, lastPalms = {};
function finished(now) {
  const s = shoulders(frame);
  const limit = 3000 + 2.5 * small.frames.at(-1).t;
  if (now - since > Math.min(12000, Math.max(6000, limit))) return true;
  if (!s) return false;
  let up = false, moved = 0;
  for (const side of ['left', 'right']) {
    const palm = frame.hands[side]?.picture[9] ?? (frame.inside[side] ? frame.body[`${side}_wrist`] : null);
    if (!palm || (palm[1] - s.y) / s.width < UP) continue;
    up = true;
    const last = lastPalms[side];
    if (!last || Math.hypot(palm[0] - last[0], palm[1] - last[1]) > 0.12 * s.width) { lastPalms[side] = palm; moved = 1; }
  }
  if (!up) {
    stillSince = null;
    downSince ??= now;
    return upSince !== null && downSince - upSince > 350 && now - downSince > DOWN_MS;
  }
  upSince ??= now;
  downSince = null;
  if (moved || stillSince === null) stillSince = now;
  return now - stillSince > STILL_MS && now - upSince > STILL_MS + 400;
}

function beginSign(now) {
  attempt = [];
  upSince = downSince = stillSince = null;
  lastPalms = {};
  setPhase('sign');
  since = now;
}

let result = null;
let overlay = null;

async function finish() {
  if (phase !== 'sign') return;
  const mine = run;
  setPhase('check');
  await new Promise((r) => setTimeout(r, 30)); // let "Checking" appear
  const view = viewOf(attempt, shot.width, shot.height);
  const rivals = (await Promise.all(signs.filter((s) => s.id !== sign.id).map((s) => loadSign(s.id).catch(() => null)))).filter(Boolean);
  if (mine !== run) return;
  result = judge(attempt, sign.data, { rivals, view: view ?? undefined });
  overlay = result.status === 'ok' ? new Overlay(result, view) : null;
  if (!overlay) { player.yaw = 0; player.replay(); }
  if (result.status === 'ok') {
    addAttempt(sign.id, result.stars);
    if (quiz && result.stars >= QUIZ_PASS) quiz.right += 1;
  }
  releaseCamera();
  show('result');
}

// ---- Result ----

function tipTexts() {
  if (result.status !== 'ok') return [];
  const list = result.rival ? [T.tip.rival({ sign: word(signs.find((s) => s.id === result.rival)) })] : [];
  for (const t of result.tips) {
    if (list.length >= 2) break;
    list.push(T.tip[t.kind]({
      hand: t.hand && T.handName[t.hand], zone: T.zones[t.to], finger: T.fingers[t.finger], way: T.ways[t.way],
    }));
  }
  if (!list.length && result.stars < 3) list.push(T.tip.general());
  return list;
}

function renderResult() {
  const rated = result.status === 'ok';
  $('stars').innerHTML = rated ? starsHtml(result.stars) : '';
  $('stars').setAttribute('aria-label', rated ? T.starsOf(result.stars) : '');
  if (rated) $('verdict').textContent = T.rating[result.stars];
  else if (result.status === 'skipped') $('verdict').textContent = word(sign);
  else $('verdict').textContent = result.status === 'lost' ? T.status.lost(T.handName[result.side]) : T.status[result.status];
  $('verdict-note').textContent = rated ? T.ratingNote : result.status === 'skipped' ? other(sign) : '';
  const tips = tipTexts().map((text) => element('li', { textContent: text }));
  if (rated && !tips.length) tips.push(element('li', { textContent: T.noTips, className: 'fine' }));
  if (rated && result.mirrored && !result.rival) tips.push(element('li', { textContent: T.leftSeen, className: 'info' }));
  $('tips').replaceChildren(...tips);
  $('legend').hidden = !overlay;
}

// ---- Quiz ----

async function startQuiz() {
  // Signs with the fewest stars come first, in a different order every time.
  const order = signs.map((s) => ({ s, key: (progress.signs[s.id]?.best ?? 0) + Math.random() * 2.5 }))
    .sort((a, b) => a.key - b.key).slice(0, QUIZ_LENGTH).map(({ s }) => s).sort(() => Math.random() - 0.5);
  quiz = { order, at: 0, right: 0 };
  await ask();
}

async function ask() {
  const s = quiz.order[quiz.at];
  const data = await loadOrTell(s);
  if (!data || !quiz) return goList();
  sign = { ...s, data };
  take = data.model;
  playTake();
  practise();
}

function skip() {
  releaseCamera();
  result = { status: 'skipped', tips: [] };
  overlay = null;
  player.yaw = 0;
  player.replay();
  show('result');
}

function nextQuestion() {
  quiz.at += 1;
  if (quiz.at < quiz.order.length) return ask();
  if (stopRecording) toggleRecording();
  addQuiz(quiz.right);
  player.replay();
  show('score');
}

function renderScore() {
  $('stars').innerHTML = '';
  $('verdict').textContent = T.quizScore(quiz.right, quiz.order.length);
  $('verdict-note').textContent = T.quizBest(progress.quiz.best);
  $('tips').replaceChildren();
}

// ---- Drawing ----

function fitCanvas() {
  if (stopRecording) return; // a recording keeps its size
  const box = $('stage-box');
  const wide = screen === 'start' && matchMedia('(min-width: 700px) and (min-aspect-ratio: 1/1)').matches ? 0.6 : 1;
  const ratio = Math.min(devicePixelRatio || 1, 2, 1800 / Math.max(box.clientWidth, box.clientHeight, 1));
  const w = 2 * Math.round(box.clientWidth * wide * ratio / 2), h = 2 * Math.round(box.clientHeight * ratio / 2);
  if (w && h && (canvas.width !== w || canvas.height !== h)) { canvas.width = w; canvas.height = h; }
}
new ResizeObserver(fitCanvas).observe($('stage-box'));

function loop(now) {
  requestAnimationFrame(loop);
  if (document.hidden) return;
  const w = canvas.width, h = canvas.height, full = { x: 0, y: 0, w, h };
  if (screen === 'start') drawStart(now, w, h);
  else if (screen === 'learn' || screen === 'score') {
    player.tick(now);
    player.draw(ctx, full, now);
  } else if (screen === 'practice') {
    track(now);
    if (screen === 'practice') drawPractice(now, w, h);
  } else if (screen === 'result') drawResult(now, w, h);
  if (stopRecording) credit(w, h);
}

let startAt = 0, startIndex = -1;
function drawStart(now, w, h) {
  const upright = h > w;
  const box = upright ? { x: 0, y: h * 0.07, w, h: h * 0.5 } : { x: 0, y: h * 0.06, w, h: h * 0.9 };
  backdrop(ctx, w, h);
  if (signs.length && now > startAt) {
    startIndex = (startIndex + 1) % signs.length;
    startAt = Infinity;
    const at = startIndex;
    loadSign(signs[at].id).then((data) => {
      const frames = data.takes[data.model];
      player.load(frames);
      player.mirror = player.leftHanded = false;
      startAt = performance.now() + frames.at(-1).t + 600;
    }).catch(() => { startAt = performance.now() + 5000; });
  }
  if (!calm()) player.yaw = 0.42 * Math.sin(now / 2600);
  player.tick(now);
  player.draw(ctx, box, now, { plain: true });
}

const ease = (u) => 1 - (1 - Math.min(1, Math.max(0, u))) ** 3;

function drawPractice(now, w, h) {
  backdrop(ctx, w, h);
  const picture = frame ? shot : video; // until the tracking runs, the camera itself
  const vw = frame ? shot.width : video.videoWidth, vh = frame ? shot.height : video.videoHeight;
  const live = stream && video.readyState >= 2 && vw;
  const unit = Math.min(w, h);
  let box = { x: 0, y: 0, w, h };
  if (live) {
    // The whole camera picture, or up to an eighth cropped to fill the screen better.
    const fit = Math.min(w / vw, h / vh), fill = Math.max(w / vw, h / vh);
    const k = h - vh * fit > 0.16 * h ? fit : Math.min(fill, fit * 1.14);
    box = { w: vw * k, h: vh * k, x: (w - vw * k) / 2, y: 0, k };
    box.y = h - box.h > 0.14 * h ? 0 : (h - box.h) / 2;
    ctx.save();
    ctx.translate(w, 0);
    ctx.scale(-1, 1); // like a mirror
    ctx.drawImage(picture, w - box.x - box.w, box.y, box.w, box.h);
    ctx.restore();
    ctx.fillStyle = 'rgba(7, 9, 18, 0.34)'; // so that the light reads in a bright room
    ctx.fillRect(box.x, box.y, box.w, box.h);
    if (frame) drawYou(now, box, vw);
  }
  const foot = stopRecording ? unit * 0.05 : 0; // for the credit line
  const strip = h - box.h - box.y > 0.14 * h ? { y: box.y + box.h, h: h - box.h - box.y - foot } : null;
  const pad = unit * 0.035;
  const showSign = !quiz && ['ready', 'count', 'sign'].includes(phase);
  let pip = null;
  if (showSign) {
    // A corner at the top: the head is in the middle, and the words are at the bottom.
    const side = strip ? Math.min(strip.h, w * 0.42) : unit * 0.32;
    pip = { x: strip ? 0 : Math.max(pad, box.x + pad), y: strip ? strip.y + (strip.h - side) / 2 : pad, w: side, h: side };
    if (!strip) {
      ctx.fillStyle = 'rgba(9, 11, 20, 0.74)';
      ctx.beginPath();
      ctx.roundRect(pip.x, pip.y, pip.w, pip.h, unit * 0.03);
      ctx.fill();
    }
    small.tick(now);
    ctx.save();
    ctx.beginPath();
    ctx.rect(pip.x, pip.y, pip.w, pip.h);
    ctx.clip();
    small.draw(ctx, pip, now, { plain: true });
    ctx.restore();
  }
  // The word: in the strip under the picture, or at the top of it.
  const big = unit * (quiz ? 0.13 : 0.085);
  if (strip) {
    const x = pip ? pip.x + pip.w + (w - pip.x - pip.w) / 2 : w / 2, max = (pip ? w - pip.w : w) - 2 * pad;
    caption(ctx, word(sign), x, strip.y + strip.h * 0.36, big, { max });
    caption(ctx, other(sign), x, strip.y + strip.h * 0.36 + big * 0.95, big * 0.5, { max, color: '#b4bcd8', weight: 500 });
  } else {
    const from = pip && w < h * 1.2 ? pip.x + pip.w : 0;
    caption(ctx, word(sign), (from + w) / 2, pad + big * 0.6, big, { max: w - from - 2 * pad });
  }

  const cx = w / 2, cy = box.y + box.h / 2;
  if (phase === 'count') {
    const left = COUNT - (now - since) / 1000;
    if (left <= 0) beginSign(now);
    else {
      const u = 1 - (left % 1 || 1);
      ctx.save();
      ctx.globalAlpha = 1 - 0.6 * u ** 3;
      const size = unit * (calm() ? 0.42 : 0.56 - 0.16 * ease(u * 2));
      caption(ctx, String(Math.ceil(left)), cx, cy, size, { edge: 0.05 });
      ctx.restore();
      ctx.beginPath();
      ctx.arc(cx, cy, unit * 0.3, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * (1 - u));
      ctx.lineWidth = unit * 0.012;
      ctx.lineCap = 'round';
      ctx.strokeStyle = rgba(COLORS.right, 0.95);
      ctx.stroke();
    }
  } else if (phase === 'sign') {
    const u = (now - since) / 700;
    if (u < 1) {
      ctx.save();
      ctx.globalAlpha = 1 - u ** 2;
      caption(ctx, T.now, cx, cy, unit * 0.16, { max: w * 0.9, color: '#ffd08a' });
      ctx.restore();
    }
    ctx.lineWidth = unit * 0.012; // a glowing frame: you are being watched
    ctx.strokeStyle = rgba(COLORS.right, 0.55 + 0.35 * Math.sin(now / 200));
    ctx.strokeRect(box.x + unit * 0.006, box.y + unit * 0.006, box.w - unit * 0.012, box.h - unit * 0.012);
  }
}

function drawYou(now, box, vw) {
  const px = (p) => p && [box.x + (vw - p[0]) * box.k, box.y - p[1] * box.k];
  const s = shoulders(frame);
  const size = Math.max(2, (s ? s.width : vw * 0.25) * box.k * 0.013);
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.w, box.h);
  ctx.clip();
  ctx.save();
  ctx.translate(box.x + vw * box.k, box.y);
  ctx.scale(-box.k, -box.k);
  trails.draw(ctx, now, size / box.k);
  ctx.restore();
  const hands = { left: frame.shown.left?.map(px), right: frame.shown.right?.map(px) };
  const body = Object.fromEntries(Object.entries(frame.body).map(([n, p]) => [n, px(p)]));
  drawBody(ctx, body, size * 1.3, { wrists: { left: hands.left?.[0], right: hands.right?.[0] } });
  for (const side of ['left', 'right']) {
    const wrist = body[`${side}_wrist`];
    if (hands[side]) drawHand(ctx, hands[side], COLORS[side], size * 1.05);
    else if (s && frame.inside[side] && wrist && (frame.body[`${side}_wrist`][1] - s.y) / s.width > UP + 0.2) {
      // The arm is up but the hand is not recognised: show that it is not being read.
      ctx.beginPath();
      ctx.arc(wrist[0], wrist[1], size * 9, 0, 7);
      ctx.setLineDash([size * 3, size * 3]);
      ctx.lineWidth = size * 1.2;
      ctx.strokeStyle = rgba(COLORS.wrong, 0.9);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  ctx.restore();
}

function drawResult(now, w, h) {
  // While recording, the words go into the picture too: the panel next to it is not in the video.
  const talk = !!stopRecording;
  const unit = Math.min(w, h), foot = talk ? unit * 0.36 : 0;
  const box = { x: 0, y: 0, w, h: h - foot };
  if (overlay) overlay.draw(ctx, box, now);
  else {
    player.tick(now);
    player.draw(ctx, box, now);
  }
  if (!talk) return;
  ctx.fillStyle = COLORS.ground;
  ctx.fillRect(0, h - foot, w, foot);
  const size = unit * 0.07, tips = tipTexts();
  caption(ctx, word(sign), w / 2, size * 0.9, size, { max: w * 0.9 });
  if (result.status !== 'ok') return;
  let y = h - foot + size * 0.7;
  drawStars(result.stars, w / 2, y, size * 0.62);
  y += size * 1.35;
  caption(ctx, T.rating[result.stars], w / 2, y, size * 0.95, { max: w * 0.9 });
  y += size * 1.1;
  const lines = wrap(tips[0] ?? T.noTips, size * 0.56, w * 0.9);
  for (const line of lines.slice(0, 2)) { caption(ctx, line, w / 2, y, size * 0.56, { weight: 500, color: '#dfe5ff' }); y += size * 0.72; }
}

function wrap(text, size, max) {
  ctx.font = `500 ${size}px ${FONT}`;
  const lines = [''];
  for (const part of text.split(' ')) {
    const longer = `${lines.at(-1)} ${part}`.trim();
    if (ctx.measureText(longer).width > max && lines.at(-1)) lines.push(part);
    else lines[lines.length - 1] = longer;
  }
  return lines;
}

function drawStars(n, x, y, r) {
  for (let i = 0; i < 3; i++) {
    const cx = x + (i - 1) * r * 2.4;
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 5, q = k % 2 ? r * 0.45 : r;
      ctx[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * q, y + Math.sin(a) * q);
    }
    ctx.closePath();
    ctx.lineWidth = r * 0.12;
    ctx.strokeStyle = i < n ? '#ffb24d' : '#66709a';
    if (i < n) { ctx.fillStyle = '#ffb24d'; ctx.fill(); }
    ctx.stroke();
  }
}

/** The licence asks for credit wherever the signs go, so it travels inside the video. */
function credit(w, h) {
  const size = Math.min(w, h) * 0.023;
  caption(ctx, 'ISYARAT · MySign dataset (Shen et al. 2026), CC BY-NC-SA 4.0', w / 2, h - size * 1.1, size, { max: w * 0.94, weight: 500, color: '#c3cae6' });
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
    renderDock();
    return;
  }
  const stop = stopRecording;
  stopRecording = null;
  document.body.classList.remove('recording');
  renderDock();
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

$('begin').addEventListener('click', goList);
$('back').addEventListener('click', () => {
  if (screen === 'list') { player.pitch = 0.04; startAt = 0; show('start'); }
  else if ((screen === 'practice' || screen === 'result') && !quiz) openSign(sign);
  else goList();
});
$('lang').addEventListener('click', () => {
  setting('lang', progress.settings.lang === 'ms' ? 'en' : 'ms');
  T = LANGS[progress.settings.lang];
  render();
});
$('open-about').addEventListener('click', () => $('about').showModal());
$('open-quiz').addEventListener('click', startQuiz);
$('replay').addEventListener('click', () => { player.replay(); renderControls(); });
$('pause').addEventListener('click', () => { player.playing = !player.playing; renderControls(); });
$('take').addEventListener('click', () => { take = (take + 1) % sign.data.takes.length; playTake(); renderControls(); });
$('left-handed').addEventListener('change', (e) => {
  setting('leftHanded', e.target.checked);
  if (sign) playTake();
});
$('reset').addEventListener('click', () => { if (confirm(T.resetAsk)) { resetProgress(); render(); } });
$('share').addEventListener('click', () => navigator.share({ files: [clip] }).catch(() => {}));
$('result').addEventListener('close', () => {
  $('clip').pause();
  URL.revokeObjectURL($('clip').src);
  $('clip').removeAttribute('src');
});
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
}

let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  if (screen !== 'learn') return;
  drag = { x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  player.turn((e.clientX - drag.x) / 130, e.pointerType === 'mouse' ? (e.clientY - drag.y) / 260 : 0);
  drag = { x: e.clientX, y: e.clientY };
});
for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, () => { drag = null; });

/** The phone is propped up and nobody touches it, so stop the screen from sleeping. */
async function keepAwake() {
  try { await navigator.wakeLock?.request('screen'); } catch { /* low battery mode: nothing to do */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && stream) { keepAwake(); video.play().catch(() => {}); }
});

// ---- Start ----

show('start');
requestAnimationFrame(loop);
try {
  signs = await loadList();
  render();
} catch (error) {
  console.error(error);
  $('begin').disabled = true;
  document.querySelector('#start .lead').textContent = T.problem.data;
}
