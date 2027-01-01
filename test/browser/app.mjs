// Runs the real app in Chromium with a fake webcam and saves pictures of every step.
//   node test/browser/app.mjs <pictures from render-person.mjs> <output folder> [phone|land|mac] [what]
// what: practice:<sign>:<picture folder>, flip:<sign>:<folder> (left-handed), quiz, blocked, missing, busy, none, record:<sign>:<folder>
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { serve } from './server.mjs';
const { chromium, devices } = createRequire('/')('playwright');

const [pictures, out, view = 'phone', ...jobs] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const root = new URL('../../', import.meta.url).pathname;
// Served under /ISYARAT/, as on GitHub Pages.
const { server, url } = await serve('/nonexistent', { '/ISYARAT/': root, '/person/': pictures });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const views = { phone: devices['iPhone 13'], land: devices['iPhone 13 landscape'], mac: { viewport: { width: 1280, height: 760 } } };
const { defaultBrowserType, ...look } = views[view];

for (const job of jobs) {
  const [what, id, folder] = job.split(':');
  const context = await browser.newContext({ ...look, acceptDownloads: true });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.stack));
  page.on('requestfailed', (r) => console.log('FAILED', r.url(), r.failure()?.errorText));
  page.on('response', (r) => r.status() >= 400 && console.log(r.status(), r.url()));
  const outside = [];
  page.on('request', (r) => { if (!/^(blob|data):/.test(r.url()) && !r.url().startsWith(url)) outside.push(r.url()); });
  const count = folder ? readdirSync(join(pictures, folder)).length : 0;
  await page.addInitScript(([what, folder, count, portrait]) => {
    window.cam = { at: null };
    const fail = { blocked: 'NotAllowedError', missing: 'NotFoundError', busy: 'NotReadableError' }[what];
    navigator.mediaDevices.getUserMedia = async () => {
      if (fail) throw new DOMException('test', fail);
      const c = Object.assign(document.createElement('canvas'), portrait ? { width: 480, height: 640 } : { width: 640, height: 480 });
      const g = c.getContext('2d');
      const shots = await Promise.all(Array.from({ length: count }, async (_, i) => createImageBitmap(await (await fetch(`/person/${folder}/${String(i).padStart(3, '0')}.jpg`)).blob())));
      const draw = () => {
        const i = cam.at === null ? 0 : Math.min(count - 1, Math.floor((performance.now() - cam.at) / 1000 * 30));
        g.fillStyle = '#8a8578'; g.fillRect(0, 0, c.width, c.height);
        if (shots[i]) {
          g.save();
          if (what === 'flip') { g.translate(c.width, 0); g.scale(-1, 1); }
          const k = c.height / 480; g.drawImage(shots[i], (c.width - 640 * k) / 2, 0, 640 * k, 480 * k);
          g.restore();
        }
        setTimeout(draw, 33);
      };
      draw();
      return c.captureStream(30);
    };
  }, [what, folder, count, view === 'phone']);
  const snap = (name) => page.screenshot({ path: join(out, `${view}-${what}-${id ?? 'x'}-${name}.png`) });
  const dock = (text) => page.locator('#dock button', { hasText: text });
  await page.goto(`${url}/ISYARAT/`);
  await page.click('#begin');
  await page.waitForSelector('.card');
  const perform = async (name) => {
    await dock('Mula').and(page.locator(':enabled')).click({ timeout: 60000 });
    await page.waitForTimeout(1300);
    if (name) await snap(`${name}count`);
    await page.waitForFunction(() => document.querySelector('#hint').textContent.startsWith('Turunkan tangan bila'), null, { timeout: 20000, polling: 30 });
    await page.evaluate(() => { cam.at = performance.now(); });
    await page.waitForTimeout(Math.min(1500, count * 20));
    if (name) await snap(`${name}sign`);
    await page.waitForFunction(() => document.body.dataset.screen === 'result', null, { timeout: 40000 });
  };
  const verdict = () => page.evaluate(() => [...document.querySelectorAll('#verdict, #tips li')].map((n) => n.textContent).join(' | '));
  if (what === 'quiz') {
    await page.click('#open-quiz');
    for (let i = 0; i < 5; i++) {
      await dock('Tunjuk jawapan').click({ timeout: 60000 });
      await page.waitForFunction(() => document.body.dataset.screen === 'result');
      if (i === 0) { await page.waitForTimeout(900); await snap('answer'); }
      await dock('Seterusnya').click();
      await page.waitForTimeout(300);
    }
    await page.waitForFunction(() => document.body.dataset.screen === 'score');
    await page.waitForTimeout(900);
    await snap('score');
    console.log(job, await verdict(), await page.evaluate(() => localStorage.isyarat));
  } else if (what === 'none' || ['blocked', 'missing', 'busy'].includes(what)) {
    await page.click('[data-id="water"]');
    await dock('Giliran saya').click();
    await page.waitForTimeout(what === 'none' ? 9000 : 1200);
    await snap('screen');
    console.log(job, await page.textContent('#hint'));
  } else {
    await page.click(`[data-id="${id}"]`);
    await dock('Giliran saya').click();
    await dock('Mula').and(page.locator(':enabled')).waitFor({ timeout: 60000 });
    await page.waitForTimeout(900);
    await snap('1ready');
    if (what === 'record') await dock('Rakam').click();
    await perform('2');
    await page.waitForTimeout(1500);
    await snap('3result');
    console.log(job, '=>', await verdict(), '|', await page.textContent('#engine'), '| stored', await page.evaluate(() => JSON.stringify(JSON.parse(localStorage.isyarat ?? '{}').signs)));
    if (what === 'record') {
      await page.waitForTimeout(3500);
      await snap('4recording');
      await dock('Henti').click();
      await page.waitForSelector('#result[open]');
      await page.waitForTimeout(700);
      await snap('5clip');
      const bytes = await page.evaluate(async () => Array.from(new Uint8Array(await (await fetch(document.querySelector('#save').href)).arrayBuffer())));
      const name = await page.getAttribute('#save', 'download');
      writeFileSync(join(out, name.replace(/-\d+/, '')), Buffer.from(bytes));
      console.log('clip', name, bytes.length);
    }
  }
  if (outside.length) console.log('ASKED OUTSIDE', outside);
  await context.close();
}
await browser.close();
server.close();
