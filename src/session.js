// One turn in front of the camera: open it, wait until the person stands right, count down,
// watch the sign, and notice by itself when it is over.

import { loadModels, openCamera } from './camera.js';
import { UP, viewOf } from './features.js';
import { judge } from './scoring.js';
import { Tracker } from './tracker.js';

export const COUNT = 3;
const SETTLE_MS = 1400; // standing right with the hands down this long starts the countdown
const DOWN_MS = 700; // hands down this long ends the attempt
const STILL_MS = 1700; // so does holding still this long
const SHOT_MS = 80; // a picture this often, for the replay
const SHOT_HEIGHT = 360;
const SIDES = ['left', 'right'];

let engine = null, loading = null;
export const engineText = () => (engine ? `${engine.delegate}, ${Math.round(engine.ms)} ms` : '');

export class Session {
  phase = 'idle'; // opening, loading, ready, count, sign, check, problem, over
  problem = '';
  loaded = 0;
  framing = 'stepBack';
  handsUp = false;
  missing = null; // a raised hand that is not recognised right now
  frame = null; // newest tracked frame
  since = 0; // when the phase began
  attempt = [];
  shots = [];
  // The tracked picture is also the one that is shown, so that drawings never trail behind it.
  picture = document.createElement('canvas');
  #ctx = this.picture.getContext('2d', { alpha: false });
  #stream = null;
  #tracker = new Tracker();
  #run = 0; // goes up when a turn is left, so that late answers are ignored
  #pool = [];
  #lastVideo = -1;
  #settled = null;
  #upSince = null; #downSince = null; #stillSince = null; #palms = {};

  /** `changed()` is called whenever phase, problem or download progress change. */
  constructor(video, changed) {
    this.video = video;
    this.changed = changed;
  }

  get live() { return !!this.#stream && this.video.readyState >= 2 && !!this.video.videoWidth; }

  #enter(phase) {
    this.phase = phase;
    this.since = performance.now();
    this.changed();
  }

  /** `duration`: of the longest recording, in ms. */
  async begin(duration) {
    const run = ++this.#run;
    Object.assign(this, { frame: null, problem: '', attempt: [], shots: [], framing: 'stepBack', missing: null, duration });
    this.#tracker = new Tracker();
    this.#settled = null;
    this.#enter('opening');
    try {
      if (!this.#stream?.active) {
        const stream = await openCamera(this.video);
        if (run !== this.#run) { stream.getTracks().forEach((t) => t.stop()); return; }
        this.#stream = stream;
        stream.getVideoTracks()[0].addEventListener('ended', () => {
          if (this.#stream !== stream) return;
          this.#stream = null;
          if (['ready', 'count', 'sign', 'loading'].includes(this.phase)) this.#fail('ended');
        });
      }
      this.#stream.getVideoTracks()[0].enabled = true;
      this.video.play().catch(() => {});
      if (!engine) {
        this.#enter('loading');
        loading ??= loadModels((p) => { this.loaded = p; this.changed(); });
        engine = await loading;
      }
      if (run === this.#run) this.#enter('ready');
    } catch (error) {
      console.error(error);
      if (run !== this.#run) return;
      loading = null;
      const same = { SecurityError: 'NotAllowedError', AbortError: 'NotReadableError' };
      const known = ['NotAllowedError', 'NotFoundError', 'NotReadableError', 'InsecureError'];
      this.close();
      const name = same[error.name] ?? error.name;
      this.#fail(known.includes(name) ? name : 'tracker');
    }
  }

  #fail(problem) {
    this.problem = problem;
    this.#enter('problem');
  }

  /** Between two camera steps of a lesson: no picture is taken, but the permission is kept. */
  rest() {
    this.#run++;
    this.phase = 'idle';
    this.frame = null;
    const track = this.#stream?.getVideoTracks()[0];
    if (track) track.enabled = false;
  }

  /** Switches the camera off. */
  close() {
    this.#run++;
    this.phase = 'idle';
    this.#stream?.getTracks().forEach((t) => t.stop());
    this.#stream = null;
    this.video.srcObject = null;
    this.frame = null;
  }

  countdown() {
    if (this.phase === 'ready') this.#enter('count');
  }

  /** Call for every picture on the screen. Returns true at the moment the sign is over. */
  tick(now) {
    if (this.phase === 'count' && now - this.since >= COUNT * 1000) {
      this.attempt = [];
      this.#pool.push(...this.shots.splice(0).map((s) => s.picture));
      this.#upSince = this.#downSince = this.#stillSince = null;
      this.#palms = {};
      this.#enter('sign');
    }
    const { video } = this;
    if (!engine || !this.live || video.currentTime === this.#lastVideo || !['ready', 'count', 'sign'].includes(this.phase)) return false;
    this.#lastVideo = video.currentTime;
    const k = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.round(video.videoWidth * k), h = Math.round(video.videoHeight * k);
    if (this.picture.width !== w || this.picture.height !== h) { this.picture.width = w; this.picture.height = h; }
    this.#ctx.drawImage(video, 0, 0, w, h);
    let raw;
    try { raw = engine.detect(this.picture, performance.now()); } catch (error) {
      console.error(error);
      this.#fail('tracker');
      return false;
    }
    this.frame = this.#tracker.next(raw, w, h, now);
    this.#look(w, h);
    if (this.phase === 'ready') {
      this.#settled = this.framing === 'ready' && !this.handsUp ? this.#settled ?? now : null;
      if (this.#settled !== null && now - this.#settled > SETTLE_MS) this.countdown();
    }
    if (this.phase !== 'sign') return false;
    this.attempt.push(this.frame);
    if (!this.shots.length || now - this.shots.at(-1).t >= SHOT_MS) this.#keep(now, w, h);
    return this.#over(now);
  }

  #keep(t, w, h) {
    const k = Math.min(1, SHOT_HEIGHT / h), picture = this.#pool.pop() ?? document.createElement('canvas');
    const pw = Math.round(w * k), ph = Math.round(h * k);
    if (picture.width !== pw || picture.height !== ph) { picture.width = pw; picture.height = ph; }
    picture.getContext('2d', { alpha: false }).drawImage(this.picture, 0, 0, pw, ph);
    this.shots.push({ t, picture });
  }

  /** Where the person stands and which hands are up. */
  #look(w, h) {
    const f = this.frame, s = shoulders(f), was = [this.framing, this.handsUp, this.missing].join();
    this.framing = !s || !(f.body.nose || f.body.left_eye_smplhf) ? 'stepBack'
      : s.width > 0.5 * w || (h + s.y) / s.width < 0.85 ? 'tooClose'
        : s.width < 0.09 * Math.max(w, h) ? 'tooFar' : 'ready';
    const up = (side) => {
      const p = f.hands[side]?.picture[9] ?? (f.inside[side] ? f.body[`${side}_wrist`] : null);
      return s && p && (p[1] - s.y) / s.width > UP + 0.1;
    };
    this.handsUp = SIDES.some(up);
    this.missing = SIDES.find((side) => !f.shown[side] && up(side)) ?? null;
    if (was !== [this.framing, this.handsUp, this.missing].join()) this.changed();
  }

  /** Hands raised at some point, and now down again or held still. */
  #over(now) {
    const s = shoulders(this.frame);
    if (now - this.since > Math.min(12000, Math.max(6000, 3000 + 2.5 * this.duration))) return true;
    if (!s) return false;
    let up = false, moved = false;
    for (const side of SIDES) {
      const palm = this.frame.hands[side]?.picture[9] ?? (this.frame.inside[side] ? this.frame.body[`${side}_wrist`] : null);
      if (!palm || (palm[1] - s.y) / s.width < UP) continue;
      up = true;
      const last = this.#palms[side];
      if (!last || Math.hypot(palm[0] - last[0], palm[1] - last[1]) > 0.12 * s.width) { this.#palms[side] = palm; moved = true; }
    }
    if (!up) {
      this.#stillSince = null;
      this.#downSince ??= now;
      return this.#upSince !== null && this.#downSince - this.#upSince > 350 && now - this.#downSince > DOWN_MS;
    }
    this.#upSince ??= now;
    this.#downSince = null;
    if (moved || this.#stillSince === null) this.#stillSince = now;
    return now - this.#stillSince > STILL_MS && now - this.#upSince > STILL_MS + 400;
  }

  /** Rates what was seen. `loadRivals()` resolves to the signs it could be mistaken for. */
  async rate(sign, loadRivals) {
    if (this.phase !== 'sign') return null;
    const run = this.#run;
    this.#enter('check');
    await new Promise((r) => setTimeout(r, 30)); // let "Checking" appear
    const rivals = await loadRivals();
    if (run !== this.#run) return null;
    const view = viewOf(this.attempt, this.picture.width, this.picture.height);
    const result = judge(this.attempt, sign, { rivals, view: view ?? undefined });
    this.rest();
    this.phase = 'over';
    return result;
  }
}

function shoulders(f) {
  const { left_shoulder: l, right_shoulder: r } = f.body;
  return l && r && { x: (l[0] + r[0]) / 2, y: (l[1] + r[1]) / 2, width: Math.hypot(l[0] - r[0], l[1] - r[1]) };
}
