// Turns MySign .fbx motion capture into small JSON files for the app. Runs once, on a computer.
//
//   cd tools && npm install && npm run convert
//
// It reads signs.json, downloads only the files those signs need (about 30 MB each), keeps the
// joints, writes ../data, and deletes each .fbx as soon as it is converted. Signs that are
// already in ../data are left alone, so adding one sign only takes about a minute.
//   --all            convert everything again
//   --keep           keep the .fbx files in the cache folder
//   --cache <dir>    use another cache folder (default tools/.cache)
//   --signs <file>   another list, and --out <dir> another place to write (used for testing)
//
// Dataset: MySign, https://huggingface.co/datasets/mysigner/MySign, CC BY-NC-SA 4.0.

import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { BODY, HAND, packFrames } from '../src/format.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = 'https://huggingface.co/datasets/mysigner/MySign/resolve/main/';
const FPS = 30;
const FROZEN = 50; // millimetres: a recording in which no wrist travels this far is broken
const LEAD = 0.3; // seconds of stillness kept before and after the sign

if (isMainThread) await main();
else parentPort.on('message', (job) => convert(job).then(
  (result) => parentPort.postMessage({ result }),
  (error) => parentPort.postMessage({ error: String(error?.stack ?? error) }),
));

// ---- Main thread: what to fetch, and the files to write ----

async function main() {
  const args = process.argv.slice(2);
  const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const keep = args.includes('--keep');
  const cache = option('--cache', join(HERE, '.cache'));
  const out = option('--out', join(HERE, '..', 'data'));
  mkdirSync(cache, { recursive: true });
  mkdirSync(join(out, 'signs'), { recursive: true });

  const units = JSON.parse(readFileSync(option('--signs', join(HERE, 'signs.json')), 'utf8'));
  const signs = units.flatMap((unit) => unit.signs);
  for (const sign of signs) sign.id = slug(sign.gloss);
  const target = (sign) => join(out, 'signs', `${sign.id}.json`);
  const todo = signs.filter((sign) => args.includes('--all') || !existsSync(target(sign)));

  const response = await fetch(SOURCE + 'metadata.csv');
  if (!response.ok) throw new Error(`metadata.csv: ${response.status}`);
  const rows = parseCsv(await response.text());

  // Some "different signers" in MySign are byte-for-byte the same file. Counting a copy as a
  // second opinion would be dishonest, so each recording is kept once, with every label it has.
  // Hugging Face tells the SHA-256 of a file without downloading it.
  const jobs = [];
  await Promise.all(todo.map(async (sign) => {
    const found = rows.filter((row) => row.gloss === sign.gloss);
    if (!found.length) throw new Error(`"${sign.gloss}" is not a gloss in metadata.csv. Copy it exactly as written there.`);
    const hashes = await Promise.all(found.map((row) => fingerprint(row.file_name)));
    found.forEach((row, i) => {
      const same = jobs.find((j) => j.sign === sign && j.hash === hashes[i]);
      if (same) same.signers.push(row.signer_id);
      else jobs.push({ sign, name: row.file_name, hash: hashes[i], signers: [row.signer_id] });
    });
  }));
  console.log(`${signs.length} signs, ${todo.length} to convert, ${jobs.length} files to fetch (copies skipped)`);

  // Written as soon as its last recording is in, so that a broken download loses nothing.
  const write = (sign) => {
    const all = jobs.filter((j) => j.sign === sign).sort((a, b) => a.name.localeCompare(b.name));
    if (!all.every((j) => j.result)) return;
    const takes = all.filter((j) => j.result.travel >= FROZEN);
    for (const j of all) if (!takes.includes(j)) console.log(`note: ${j.name} does not move at all, left out`);
    if (!takes.length) throw new Error(`${sign.gloss} has no usable recording`);
    writeFileSync(target(sign), JSON.stringify({
      id: sign.id, gloss: sign.gloss, fps: FPS,
      source: 'MySign (mysigner/MySign), Shen et al. 2026, CC BY-NC-SA 4.0. Converted: joints only, 30 fps, turned to face the viewer, trimmed.',
      takes: takes.map((j) => ({ signers: j.signers, file: j.name, frames: j.result.frames, data: j.result.data })),
    }));
    if (takes.length < 5) console.log(`note: ${sign.gloss} has ${takes.length} different usable recordings, not 5`);
  };

  let next = 0, done = 0;
  await Promise.all(Array.from({ length: Math.min(4, jobs.length, availableParallelism()) }, async () => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { cache, keep } });
    while (next < jobs.length) {
      const job = jobs[next++];
      worker.postMessage(job);
      const [{ result, error }] = await once(worker, 'message');
      if (error) throw new Error(`${job.name}: ${error}`);
      job.result = result;
      console.log(`${String(++done).padStart(3)}/${jobs.length}  ${job.name}  ${result.frames} frames`);
      write(job.sign);
    }
    await worker.terminate();
  }));

  const wanted = new Set(signs.map((sign) => `${sign.id}.json`));
  for (const file of readdirSync(join(out, 'signs'))) if (!wanted.has(file)) rmSync(join(out, 'signs', file));
  writeFileSync(join(out, 'signs.json'), JSON.stringify(units.map((unit) => ({
    ...unit,
    signs: unit.signs.map(({ id, gloss, ms, en, camera = true }) => ({
      id, gloss, ms, en, camera, recordings: JSON.parse(readFileSync(target({ id }), 'utf8')).takes.length,
    })),
  })), null, 1) + '\n');
  console.log(`${signs.length} signs are ready in ${out}`);
}

function address(name) {
  return SOURCE + name.split('/').map(encodeURIComponent).join('/');
}

async function fingerprint(name) {
  const response = await fetch(address(name), { method: 'HEAD', redirect: 'manual' });
  const tag = response.headers.get('x-linked-etag')?.replaceAll('"', '');
  if (!/^[0-9a-f]{64}$/.test(tag ?? '')) throw new Error(`${name}: no SHA-256 from Hugging Face (${response.status})`);
  return tag;
}

function slug(gloss) {
  return gloss.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/).map((line) =>
    [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => (m[1] ?? m[2]).replaceAll('""', '"')));
  const head = lines.shift();
  return lines.map((cells) => Object.fromEntries(head.map((key, i) => [key, cells[i]])));
}

// ---- Worker: one .fbx to packed joints ----

async function convert({ name, hash }) {
  const path = join(workerData.cache, name);
  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true });
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(address(name));
        if (!response.ok) throw new Error(`download: ${response.status}`);
        writeFileSync(path + '.part', Buffer.from(await response.arrayBuffer()));
        renameSync(path + '.part', path);
        break;
      } catch (error) {
        if (attempt === 6) throw error;
        await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      }
    }
  }
  const bytes = readFileSync(path);
  if (createHash('sha256').update(bytes).digest('hex') !== hash) {
    rmSync(path);
    throw new Error('the download is damaged, run the script again');
  }
  const result = await joints(bytes);
  if (!workerData.keep) rmSync(path);
  return result;
}

async function joints(bytes) {
  const THREE = await import('three');
  const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
  globalThis.window ??= globalThis;
  const { warn } = console;
  console.warn = () => {}; // "more than 4 skinning weights": only matters for the skin
  const model = new FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  console.warn = warn;

  const bones = {};
  let mesh = null;
  model.traverse((node) => {
    if (node.isBone) bones[node.name] = node;
    if (node.isSkinnedMesh) mesh = node;
  });
  const tips = fingertips(THREE, mesh);

  const at = (name) => bones[name].getWorldPosition(new THREE.Vector3());
  const point = (name) => {
    if (!name.endsWith('_tip')) return at(name);
    return tips[name].clone().applyMatrix4(bones[name.replace('_tip', '3')].matrixWorld);
  };
  const names = [...BODY, ...HAND.map((n) => `left_${n}`), ...HAND.map((n) => `right_${n}`)];

  const clip = model.animations[0];
  const mixer = new THREE.AnimationMixer(model);
  const action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce);
  action.clampWhenFinished = true;
  action.play();
  const start = Math.min(...clip.tracks.map((t) => t.times[0]));
  let frames = [];
  for (let i = 0; start + i / FPS < clip.duration; i++) {
    mixer.setTime(start + i / FPS);
    model.updateMatrixWorld(true);
    frames.push(names.map((n) => point(n)));
  }

  // Put the middle of the shoulders at the origin and turn the signer to face the viewer.
  const median = (list) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const L = names.indexOf('left_shoulder'), R = names.indexOf('right_shoulder');
  const mid = new THREE.Vector3(...['x', 'y', 'z'].map((k) => median(frames.map((f) => (f[L][k] + f[R][k]) / 2))));
  const yaw = median(frames.map((f) => Math.atan2(-(f[L].z - f[R].z), f[L].x - f[R].x)));
  const turn = new THREE.Matrix4().makeRotationY(-yaw);
  frames = trim(frames.map((f) => f.map((p) => p.sub(mid).applyMatrix4(turn))), names);

  const travel = Math.max(...['left_wrist', 'right_wrist'].map((n) => names.indexOf(n))
    .map((w) => frames.reduce((sum, f, i) => sum + (i ? f[w].distanceTo(frames[i - 1][w]) * 10 : 0), 0)));
  // Centimetres to whole millimetres.
  return { frames: frames.length, travel, data: packFrames(frames.map((f) => f.flatMap((p) => [p.x, p.y, p.z].map((v) => Math.round(v * 10))))) };
}

/** Cuts the stillness before and after the movement. */
function trim(frames, names) {
  const wrists = ['left_wrist', 'right_wrist'].map((n) => names.indexOf(n));
  const moving = frames.map((f, i) => i > 0 && wrists.some((w) => f[w].distanceTo(frames[i - 1][w]) * FPS > 12)); // cm/s
  const raised = frames.map((f) => wrists.some((w) => f[w].y > -35));
  const on = frames.map((_, i) => moving[i] || raised[i]);
  const from = Math.max(0, on.indexOf(true) - Math.round(LEAD * FPS));
  const to = Math.min(frames.length, on.lastIndexOf(true) + 1 + Math.round(LEAD * FPS));
  return frames.slice(from, to);
}

/**
 * The rig has no fingertip joints, but the body model's skin does end somewhere: the tip is the
 * end of the skin that moves with the last joint of each finger. It is used for drawing only.
 */
function fingertips(THREE, mesh) {
  mesh.updateWorldMatrix(true, false);
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
  const inverse = Object.fromEntries(mesh.skeleton.bones.map((b, i) => [b.name, mesh.skeleton.boneInverses[i]]));
  const origin = (name) => new THREE.Vector3().setFromMatrixPosition(inverse[name].clone().invert());
  const ends = {};
  for (const bone of mesh.skeleton.bones) {
    if (!/_(thumb|index|middle|ring|pinky)3$/.test(bone.name)) continue;
    const joint = origin(bone.name);
    ends[bone.name] = { joint, along: joint.clone().sub(origin(bone.name.replace('3', '2'))).normalize(), points: [] };
  }
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    for (let k = 0; k < 4; k++) {
      const end = ends[mesh.skeleton.bones[skinIndex.getComponent(i, k)].name];
      if (!end || skinWeight.getComponent(i, k) < 0.8) continue;
      v.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix);
      end.points.push({ p: v.clone(), d: v.clone().sub(end.joint).dot(end.along) });
    }
  }
  return Object.fromEntries(Object.entries(ends).map(([name, { joint, points }]) => {
    const far = Math.max(...points.map((q) => q.d));
    const near = points.filter((q) => q.d > far * 0.8);
    const tip = near.reduce((sum, q) => sum.add(q.p), new THREE.Vector3()).divideScalar(near.length);
    if (!(tip.distanceTo(joint) > 0)) throw new Error(`no skin found for ${name}`);
    return [name.replace('3', '_tip'), tip.applyMatrix4(inverse[name])];
  }));
}
