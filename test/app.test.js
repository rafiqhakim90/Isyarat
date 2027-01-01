import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { LANGS } from '../src/i18n.js';
import { LIST, SIGNS } from './helpers.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('both languages have the same words', () => {
  const keys = (o, at = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keys(v, `${at}${k}.`) : `${at}${k}:${typeof v}`));
  assert.deepEqual(keys(LANGS.ms), keys(LANGS.en));
});

test('respectful words only', () => {
  for (const file of ['src/i18n.js', 'index.html', 'README.md']) assert.doesNotMatch(read(file), /\bbisu\b|\bmute\b|deaf.?and.?dumb/i, file);
});

test('every sign has both labels and at least three different recordings', () => {
  assert.equal(LIST.length, 12);
  for (const s of LIST) {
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
  for (const file of ['index.html', 'style.css', 'src/camera.js', 'src/data.js', 'src/main.js']) {
    assert.doesNotMatch(read(file), /(?:src|href)="\/|url\(["']?\/|from '\/|fetch\('\//, file);
  }
  assert.doesNotMatch(read('index.html'), /(?:src|href)="https?:[^"]+"[^>]*(?:rel="stylesheet|as=)|<script[^>]+https?:/);
});
