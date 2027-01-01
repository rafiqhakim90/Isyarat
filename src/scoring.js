// The scoring rules. Everything you may want to tune is in RULES.
//
// An attempt is compared with every recording of the sign, and the closest one counts, so that
// natural differences between signers are not marked wrong. Nothing here uses camera depth for
// positions. A tip is only given for what a flat picture shows reliably.

import { align } from './dtw.js';
import { active, FINGERS, measure, median, mirrorFrames, UP } from './features.js';

export const RULES = {
  // ---- How different are two moments? 0 is the same, 1 is completely different ----
  // The difference at which a part counts as completely different.
  // Positions in shoulder widths (about 37 cm), angles in degrees, movement in shoulder widths per second.
  full: { position: 0.9, fingers: 75, thumb: 0.9, palm: 110, points: 110, movement: 3.5 },
  // How much each part matters. Adds up to 1.
  weight: { position: 0.32, fingers: 0.26, thumb: 0.10, palm: 0.12, points: 0.12, movement: 0.08 },
  missingHand: 1, // one has the hand up, the other does not
  nearlyUp: 0.2, // shoulder widths below the "up" line that still count as up when the other hand is up
  view: { distance: 3.2, x: 0, y: 0.2 }, // camera to assume when comparing motion capture with itself

  // ---- Stars: the average difference along the whole sign ----
  stars: { three: 0.27, two: 0.34 }, // at or under `three`: 3 stars, at or under `two`: 2, else 1
  rival: 0.88, // one star if another sign fits this much better (times the distance)
  nearRival: 1.25, // the quick look may be this far over before a sign is left out
  leftHanded: 0.92, // read as left-handed only if that fits this much better (times the distance)

  // ---- When to say "I could not see" instead of giving a rating ----
  lost: 0.35, // share of the sign in which a needed hand was not recognised
  noBody: 0.5, // share of the time without shoulders
  covered: 0.6, // shoulder widths: a lost hand this close to the other one is hidden behind it
  hold: 0.5, // seconds of holding still at the end that are kept
  minSeconds: 0.4, // a hand must be raised at least this long

  // ---- Tips: how far off before it is worth saying ----
  tip: {
    height: 0.29, // shoulder widths, about 11 cm
    side: 0.32,
    fingers: 32, // degrees, average of all four fingers
    oneFinger: 48, // degrees, a single finger that stands out
    facing: 0.5, // how clearly the palm must show its front (or back) to call it turned away
    pointing: 60, // degrees, in the picture
    small: 0.45, // movement size compared with the signer
    big: 2.4,
    slow: 2.0, // times as long as the slowest signer
    fast: 0.4, // times as long as the quickest signer
    handUse: 0.5, // share of the sign with a hand up that should be down, or the other way round
  },
  maxTips: 2,
  sameVersion: 1.3, // recordings this close to the best one count as the same version of the sign
};

const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]); // in the picture
const turn = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180 / Math.PI;
const cap = (v) => Math.min(1, v);
const SIDES = ['left', 'right'];
const other = { left: 'right', right: 'left' };

/** How different two hands are, part by part, each 0 (same) to 1 (completely different). */
export function compareHands(a, b) {
  const { full } = RULES;
  const bend = a.knuckles.map((_, i) => (Math.abs(a.knuckles[i] - b.knuckles[i]) + Math.abs(a.middles[i] - b.middles[i])) / 2);
  return {
    position: cap(gap(a.pos, b.pos) / full.position),
    fingers: cap(bend.reduce((s, v) => s + v, 0) / 4 / full.fingers),
    thumb: cap(Math.abs(a.thumbOut - b.thumbOut) / full.thumb),
    palm: cap(turn(a.palm, b.palm) / full.palm),
    points: cap(turn(a.points, b.points) / full.points),
    movement: cap(gap(a.move, b.move) / full.movement),
  };
}

/** Up, or so close to it that the line between up and down should not decide. */
const raised = (h) => !!h && h.pos[1] > UP - RULES.nearlyUp;

/** Cost of one hand at one moment, or null when it was lost and nothing fair can be said. */
function handCost(a, b) {
  if (a?.lost || b?.lost) return null;
  if (!a?.up && !b?.up) return 0;
  if (!raised(a) || !raised(b)) return RULES.missingHand;
  const parts = compareHands(a, b);
  let sum = 0;
  for (const k in RULES.weight) sum += RULES.weight[k] * parts[k];
  return sum;
}

const share = (list, test) => (list.length ? list.filter(test).length / list.length : 0);
const usage = (frames, side) => share(frames, (f) => f.hands[side]?.up);

/** Cuts a long motionless ending down to RULES.hold: waiting with the hands up is not part of the sign. */
function dropHold(frames) {
  const end = frames.at(-1);
  if (!end) return frames;
  const still = (f) => SIDES.every((s) => {
    const a = f.hands[s], b = end.hands[s];
    return !!a?.up === !!b?.up && (!a?.up || gap(a.pos, b.pos) < 0.15);
  });
  let i = frames.length - 1;
  while (i > 0 && still(frames[i - 1])) i--;
  return frames.filter((f) => f.t <= frames[i].t + RULES.hold * 1000);
}

/**
 * How much of the sign one hand could not be seen. Hidden behind the other hand counts half:
 * in some signs (HELP) the hands cover each other, and that is not the learner's mistake.
 */
function unseen(frames, side) {
  const lost = frames.map((f) => {
    const hand = f.hands[side], cover = f.hands[other[side]];
    if (!hand?.lost) return 0;
    return cover?.up && !cover.lost && gap(hand.pos, cover.pos) < RULES.covered ? 0.5 : 1;
  });
  return lost.reduce((a, b) => a + b, 0) / frames.length;
}

/** `mine` and `theirs`: lists from active(). Returns { distance, path }. */
export function compare(mine, theirs) {
  if (mine.length < 3 || theirs.length < 3) return { distance: 1, path: [] };
  // A hand counts for as much as the sign uses it.
  const w = Object.fromEntries(SIDES.map((s) => [s, Math.max(usage(mine, s), usage(theirs, s))]));
  return align(mine.length, theirs.length, (i, j) => {
    let sum = 0, total = 0;
    for (const side of SIDES) {
      const cost = handCost(mine[i].hands[side], theirs[j].hands[side]);
      if (cost === null) continue;
      sum += w[side] * cost;
      total += w[side];
    }
    return total ? sum / total : 0.5;
  });
}

/**
 * Rates an attempt.
 *   frames   the attempt, from the tracker
 *   sign     { id, takes: [frames, ...] } with every recording of the sign
 *   rivals   the other signs, in the same form (optional)
 *   view     from viewOf(), so that the recordings are seen from where the camera stands
 * Returns { status, side?, stars, distance, tips, mirrored, take, path, mine, theirs, wrong }.
 * status: 'ok', or why there is no rating: 'noBody', 'nothing', 'lost'.
 */
export function judge(frames, sign, { rivals = [], view = RULES.view } = {}) {
  if (!frames.length || share(frames, (f) => !f.body.left_shoulder || !f.body.right_shoulder) > RULES.noBody) return { status: 'noBody' };
  const seen = frames.filter((f) => f.body.left_shoulder && f.body.right_shoulder);
  const plain = active(measure(seen));
  const seconds = plain.length ? (plain.at(-1).t - plain[0].t) / 1000 : 0;
  if (seconds < RULES.minSeconds) {
    const side = SIDES.find((s) => share(seen, (f) => f.inside && !f.hands[s] && f.inside[s]) > 0.5);
    return { status: 'nothing', side };
  }
  const flipped = active(measure(mirrorFrames(seen)));
  const look = (takes, mine, seenFrom) => takes.map((take) => {
    const theirs = active(measure(take, seenFrom));
    return { theirs, ...compare(mine, theirs) };
  });
  const closest = (results) => results.reduce((best, r, i) => (r.distance < results[best].distance ? i : best), 0);
  const mirrorView = { ...view, x: -view.x };

  const asIs = look(sign.takes, plain, view), swapped = look(sign.takes, flipped, mirrorView);
  const mirrored = swapped[closest(swapped)].distance < RULES.leftHanded * asIs[closest(asIs)].distance;
  const mine = mirrored ? flipped : plain;
  const results = mirrored ? swapped : asIs;
  const take = closest(results);
  const { distance, path, theirs } = results[take];
  // `side` is always the signer's side in the recording; this is the same hand on the learner.
  const yours = (side) => (mirrored ? other[side] : side);

  const signing = dropHold(mine);
  const missing = SIDES.filter((s) => usage(theirs, s) > 0.3)
    .map((s) => ({ s, lost: unseen(signing, s) })).filter(({ lost }) => lost > RULES.lost)
    .sort((a, b) => b.lost - a.lost)[0];
  const base = { mirrored, take, path, mine, theirs, distance };
  if (missing) return { ...base, status: 'lost', side: yours(missing.s) };

  const alike = results.filter((r) => r.distance <= RULES.sameVersion * distance);
  const tips = findTips(mine, alike).map((tip) => ({ ...tip, hand: tip.side && yours(tip.side) }));
  // A missing hand is the more useful thing to say, whatever the rest looks like.
  const rival = tips[0]?.kind === 'useHand' ? null
    : closestRival(rivals, [[plain, view], [flipped, mirrorView]], RULES.rival * distance);

  let stars = distance <= RULES.stars.three ? 3 : distance <= RULES.stars.two ? 2 : 1;
  if (stars === 3 && tips.some((t) => t.kind !== 'slow' && t.kind !== 'fast')) stars = 2;
  if (stars > 1 && tips.some((t) => t.kind === 'useHand' || t.strength > 2.5)) stars = 1;
  if (rival) stars = 1;
  return { ...base, status: 'ok', stars, rival: rival?.id ?? null, tips: rival ? [] : tips.slice(0, RULES.maxTips) };
}

/**
 * The other sign that fits best and under `limit`, or null. Tried with either hand leading, because
 * a wrong sign can look left-handed next to the right one. A quick look at every second moment
 * comes first, and only what comes near is compared in full, which keeps old phones fast.
 */
function closestRival(rivals, ways, limit) {
  const thin = (list) => list.filter((_, i) => i % 2 === 0);
  let best = null;
  for (const [mine, view] of ways) {
    const few = thin(mine);
    for (const r of rivals) {
      for (const take of r.takes) {
        const theirs = active(measure(take, view));
        if (compare(few, thin(theirs)).distance > RULES.nearRival * limit) continue;
        const { distance } = compare(mine, theirs);
        if (distance < Math.min(limit, best?.distance ?? Infinity)) best = { id: r.id, distance };
      }
    }
  }
  return best;
}

/** What to fix, most serious first. Only what differs from EVERY recording of the same version. */
function findTips(mine, alike) {
  // A difference counts as the smallest one over the recordings: natural variation is not a mistake.
  const mildest = (values) => {
    const known = values.filter((v) => v !== null && Number.isFinite(v));
    return known.length ? known.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a)) : null;
  };
  const tips = [];
  const add = (kind, side, strength, more) => tips.push({ kind, side, strength, ...more });
  const T = RULES.tip;

  for (const side of SIDES) {
    const need = Math.min(...alike.map((r) => usage(r.theirs, side)));
    const needAtAll = Math.max(...alike.map((r) => usage(r.theirs, side)));
    const have = share(mine, (f) => raised(f.hands[side]));
    if (need > T.handUse && have < need * (1 - T.handUse)) { add('useHand', side, 3); continue; }
    if (needAtAll < 0.2 && usage(mine, side) > T.handUse) { add('restHand', side, 1.5); continue; }

    const each = alike.map(({ path, theirs }) => {
      const both = path.map(([i, j]) => [mine[i].hands[side], theirs[j].hands[side]]).filter(([a, b]) => a?.up && b?.up);
      const pairs = both.filter(([a]) => !a.lost);
      if (pairs.length < 4 || pairs.length < both.length / 2) return null; // too little seen to correct it
      const mid = (fn) => median(pairs.map(([a, b]) => fn(a, b)));
      const flat = (v) => Math.hypot(v[0], v[1]);
      const angle = pairs.filter(([a, b]) => flat(a.points) > 0.55 && flat(b.points) > 0.55).map(([a, b]) => {
        const d = Math.atan2(a.points[1], a.points[0]) - Math.atan2(b.points[1], b.points[0]);
        return Math.atan2(Math.sin(d), Math.cos(d)) * 180 / Math.PI;
      });
      return {
        dy: mid((a, b) => a.pos[1] - b.pos[1]),
        dx: mid((a, b) => a.pos[0] - b.pos[0]),
        y: mid((a, b) => b.pos[1]), // where the signer has it
        x: mid((a, b) => b.pos[0]),
        bend: [0, 1, 2, 3].map((k) => mid((a, b) => (a.knuckles[k] + a.middles[k] - b.knuckles[k] - b.middles[k]) / 2)),
        // +1: my palm is clearly to the camera while theirs is clearly away, -1 the other way round
        facing: pairs.reduce((s, [a, b]) => s + (a.palm[2] > T.facing && b.palm[2] < -T.facing ? 1 : a.palm[2] < -T.facing && b.palm[2] > T.facing ? -1 : 0), 0) / pairs.length,
        pointing: angle.length > pairs.length / 2 ? median(angle) : null,
        aim: [mid((a, b) => b.points[0]), mid((a, b) => b.points[1])],
      };
    }).filter(Boolean);
    if (!each.length) continue;
    const pick = (fn) => mildest(each.map(fn));

    const dy = pick((e) => e.dy);
    if (Math.abs(dy) > T.height) {
      const e = each.find((x) => x.dy === dy);
      add(dy < 0 ? 'raise' : 'lower', side, Math.abs(dy) / T.height, { to: zone(e.y), part: 'position' });
    }
    const dx = pick((e) => e.dx);
    if (Math.abs(dx) > T.side) {
      // "In" and "out" as seen from that hand's own side of the body.
      const outwards = side === 'left' ? dx > 0 : dx < 0;
      add(outwards ? 'inwards' : 'outwards', side, Math.abs(dx) / T.side, { part: 'position' });
    }
    const bends = [0, 1, 2, 3].map((k) => pick((e) => e.bend[k]));
    const all = bends.reduce((s, v) => s + v, 0) / 4;
    if (Math.abs(all) > T.fingers) add(all > 0 ? 'open' : 'close', side, Math.abs(all) / T.fingers, { part: 'fingers', fingers: [0, 1, 2, 3] });
    else {
      const k = bends.reduce((m, v, i) => (Math.abs(v) > Math.abs(bends[m]) ? i : m), 0);
      if (Math.abs(bends[k]) > T.oneFinger) {
        add(bends[k] > 0 ? 'straighten' : 'bend', side, Math.abs(bends[k]) / T.oneFinger, { part: 'fingers', fingers: [k], finger: FINGERS[k + 1] });
      }
    }
    const facing = pick((e) => e.facing);
    if (Math.abs(facing) > 0.6) add(facing > 0 ? 'palmAway' : 'palmToCamera', side, 1.3, { part: 'palm' });
    else {
      const pointing = pick((e) => e.pointing);
      if (pointing !== null && Math.abs(pointing) > T.pointing) {
        const { aim } = each.find((e) => e.pointing === pointing);
        const way = Math.abs(aim[1]) > Math.abs(aim[0]) ? (aim[1] > 0 ? 'up' : 'down')
          : (aim[0] > 0) === (side === 'left') ? 'out' : 'in';
        add('point', side, Math.abs(pointing) / T.pointing, { way, part: 'palm' });
      }
    }
  }

  // Size and speed of the movement, for the hand that moves most.
  const sizes = alike.map(({ theirs }) => travel(theirs));
  const main = sizes[0].left.size > 1.3 * sizes[0].right.size ? 'left' : 'right';
  const own = travel(mine)[main];
  if (Number.isFinite(own.size)) {
    const ratio = mildest(sizes.map((s) => Math.log(own.size / s[main].size)));
    const real = Math.max(...sizes.map((s) => s[main].size)) > 0.45;
    if (ratio !== null && real && Math.exp(ratio) < T.small) add('bigger', main, 1.2, { part: 'movement' });
    if (ratio !== null && own.size > 0.6 && Math.exp(ratio) > T.big) add('smaller', main, 1.1, { part: 'movement' });
  }
  const times = alike.map((r) => tempo(r.theirs));
  const ownTime = tempo(mine);
  if (ownTime > T.slow * Math.max(...times)) add('slow', null, 0.5);
  if (ownTime < T.fast * Math.min(...times)) add('fast', null, 0.5);
  return tips.sort((a, b) => b.strength - a.strength);
}

/** Size of the area a hand moves through while it is up, leaving out the way up and down. */
function travel(frames) {
  return Object.fromEntries(SIDES.map((side) => {
    const inner = core(frames).map((f) => f.hands[side]).filter((h) => h?.up && !h.lost);
    if (inner.length < 3) return [side, { size: NaN }];
    const range = (k) => { const v = inner.map((h) => h.pos[k]); return Math.max(...v) - Math.min(...v); };
    return [side, { size: Math.hypot(range(0), range(1)) + 0.03 }];
  }));
}

/** Without the first and last sixth: raising and lowering the hand. */
function core(frames) {
  const cut = Math.floor(frames.length / 6);
  return frames.slice(cut, frames.length - cut);
}

/** Seconds in which most of the movement happens. Holding still at the end does not count. */
function tempo(frames) {
  const steps = frames.map((f, i) => (i ? Math.max(0, ...SIDES.map((s) => {
    const a = frames[i - 1].hands[s], b = f.hands[s];
    return a?.up && b?.up ? Math.max(0, gap(a.pos, b.pos) - 0.012) : 0;
  })) : 0));
  const total = steps.reduce((a, b) => a + b, 0);
  let sum = 0, from = null, to = null;
  steps.forEach((s, i) => {
    sum += s;
    if (from === null && sum >= 0.08 * total) from = i;
    if (to === null && sum >= 0.92 * total) to = i;
  });
  return Math.max(0.15, (frames[to ?? 0].t - frames[from ?? 0].t) / 1000);
}

// What is at the height of the palm, in shoulder widths above the shoulders (eyes are at 0.62).
export function zone(y) {
  if (y > 0.74) return 'forehead';
  if (y > 0.52) return 'eyes';
  if (y > 0.4) return 'mouth';
  if (y > 0.2) return 'chin';
  if (y > -0.14) return 'shoulder';
  if (y > -0.5) return 'chest';
  return 'belly';
}
