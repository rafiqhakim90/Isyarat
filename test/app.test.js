import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { LANGS } from '../src/i18n.js';
import { ALL, COURSE, SIGNS } from './helpers.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('both languages have the same words', () => {
  const keys = (o, at = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keys(v, `${at}${k}.`) : `${at}${k}:${typeof v}`));
  assert.deepEqual(keys(LANGS.ms), keys(LANGS.en));
});

test('respectful words only', () => {
  for (const file of ['src/i18n.js', 'index.html', 'README.md']) assert.doesNotMatch(read(file), /\bbisu\b|\bmute\b|deaf.?and.?dumb/i, file);
});

test('every sign has both labels and at least three different recordings', () => {
  assert.equal(new Set(ALL.map((s) => s.id)).size, ALL.length, 'no sign twice');
  assert.ok(COURSE.every((u) => u.id && u.en && u.ms && u.signs.length >= 2));
  for (const s of ALL) {
    assert.ok(s.ms && s.en && s.gloss, s.id);
    assert.ok(SIGNS[s.id].takes.length >= 3, s.id);
    assert.equal(SIGNS[s.id].takes.length, s.recordings);
  }
});

test('no motion capture originals in the repository', () => {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
  assert.doesNotMatch(files, /\.fbx/i);
});

test('works under a sub-path: no address starts with a slash, nothing is loaded from elsewhere', () => {
  for (const file of ['index.html', 'style.css', 'src/camera.js', 'src/data.js', 'src/main.js', 'src/session.js', 'src/stage.js']) {
    assert.doesNotMatch(read(file), /(?:src|href)="\/|url\(["']?\/|from '\/|fetch\('\//, file);
  }
  assert.doesNotMatch(read('index.html'), /(?:src|href)="https?:[^"]+"[^>]*(?:rel="stylesheet|as=)|<script[^>]+https?:/);
});

test('English first, Malay one tap away', () => {
  assert.match(read('index.html'), /<html lang="en">/);
  assert.match(read('src/progress.js'), /lang: 'en'/);
});

test('every word used by the app exists', () => {
  const used = ['index.html', 'src/main.js'].flatMap((f) => [...read(f).matchAll(/\bT\.(\w+)|data-(?:t|label)="(\w+)"/g)].map((m) => m[1] ?? m[2]));
  for (const key of new Set(used)) assert.ok(key in LANGS.en, key);
  const spare = Object.keys(LANGS.en).filter((k) => !new RegExp(`\\b${k}\\b`).test(read('index.html') + read('src/main.js') + read('src/session.js')));
  assert.deepEqual(spare, [], 'words nobody uses');
});
