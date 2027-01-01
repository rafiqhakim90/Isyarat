// Runs the real app in Chromium with a fake webcam and saves pictures of every step.
//   node test/browser/app.mjs <pictures from render-person.mjs> <output folder> [phone|land|mac] [what...]
// what: screens, lesson[:<number>], quick (a lesson without a camera), blocked, missing, busy, none,
//       practice:<sign>:<picture folder>, flip:<sign>:<folder> (left-handed), record:<sign>:<folder>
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

const FOLDERS = { name: 'Name', good: 'Good', understand: 'Understand', happy: 'Happy', water: 'Water', 'help-assist': 'Help__Assist', 'pain-painful': 'Pain__Painful', doctor: 'Doctor', where: 'Where', rain: 'Rain', sleep: 'Sleep' };

for (const job of jobs) {
  const [what, id, folder] = job.split(':');
  const context = await browser.newContext({ ...look, acceptDownloads: true });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.stack));
  page.on('requestfailed', (r) => console.log('FAILED', r.url(), r.failure()?.errorText));
  page.on('response', (r) => r.status() >= 400 && console.log(r.status(), r.url()));
  page.on('dialog', (d) => d.accept());
  const outside = [];
  page.on('request', (r) => { if (!/^(blob|data):/.test(r.url()) && !r.url().startsWith(url)) outside.push(r.url()); });
  const sizes = Object.fromEntries(readdirSync(pictures).map((f) => [f, readdirSync(join(pictures, f)).length]));
  await page.addInitScript(([what, sizes, portrait]) => {
    // cam.load(folder) puts a person in front of the camera, cam.at = now lets them sign.
    let shots = [];
    window.cam = {
      at: null,
      leave() { shots = []; },
      async load(folder) {
        cam.at = null;
        shots = await Promise.all(Array.from({ length: sizes[folder] }, async (_, i) => createImageBitmap(await (await fetch(`/person/${folder}/${String(i).padStart(3, '0')}.jpg`)).blob())));
      },
    };
    const fail = { blocked: 'NotAllowedError', missing: 'NotFoundError', busy: 'NotReadableError' }[what];
    navigator.mediaDevices.getUserMedia = async () => {
      if (fail) throw new DOMException('test', fail);
      const c = Object.assign(document.createElement('canvas'), portrait ? { width: 480, height: 640 } : { width: 640, height: 480 });
      const g = c.getContext('2d');
      const draw = () => {
        const i = cam.at === null ? 0 : Math.min(shots.length - 1, Math.floor((performance.now() - cam.at) / 1000 * 30));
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
  }, [what, sizes, view === 'phone']);
  const snap = (name) => page.screenshot({ path: join(out, `${view}-${what}-${id ?? 'x'}-${name}.png`) });
  const dock = (text) => page.locator('#dock button', { hasText: text });
  const more = (text) => page.locator('#feedback button', { hasText: text });
  const verdict = () => page.evaluate(() => [...document.querySelectorAll('#feedback h3, #feedback li, #feedback p')].map((n) => n.textContent).join(' | '));
  const perform = async (folder, name) => {
    await page.evaluate((f) => cam.load(f), folder);
    await page.waitForFunction(() => /starts by itself|sendiri/.test(document.querySelector('#hint').textContent), null, { timeout: 60000, polling: 20 });
    if (name) await snap(`${name}ready`);
    await page.waitForFunction(() => document.querySelector('#hint').textContent === '', null, { timeout: 20000, polling: 20 }); // it starts by itself
    await page.waitForTimeout(1200);
    if (name) await snap(`${name}count`);
    await page.waitForFunction(() => /when you finish|bila siap/.test(document.querySelector('#hint').textContent), null, { timeout: 20000, polling: 20 });
    await page.evaluate(() => { cam.at = performance.now(); });
    await page.waitForTimeout(Math.min(1500, sizes[folder] * 20));
    if (name) await snap(`${name}sign`);
    await page.waitForFunction(() => document.querySelector('#feedback').childElementCount, null, { timeout: 40000 });
  };
  await page.goto(`${url}/ISYARAT/`);
  await page.waitForTimeout(1600);
  if (what === 'screens') await snap('1welcome');
  await page.click('#begin');
  await page.waitForSelector('.now .node');
  const openSign = async (sign) => {
    await page.click('[data-go="signs"]');
    await page.click(`[data-id="${sign}"]`);
    await page.waitForSelector('#moments');
  };

  if (what === 'screens') {
    await page.waitForTimeout(900);
    await snap('2home');
    await page.click('[data-go="signs"]');
    await page.waitForTimeout(1500);
    await snap('3signs');
    await openSign('doctor');
    await page.waitForTimeout(1300);
    await snap('4sign');
    await page.click('#quit');
    await page.click('.langs button[lang="ms"]');
    await page.click('[data-go="home"]');
    await page.waitForTimeout(600);
    await snap('5malay');
    await page.click('.open-about');
    await snap('6about');
  } else if (what === 'lesson' || what === 'quick') {
    for (let n = 0; n < (id ?? 1); n++) {
      await page.click('.now .node');
      let steps = '', wrong = n === 0;
      for (let i = 0; i < 40; i++) {
        await page.waitForFunction(() => ['done', 'play'].includes(document.body.dataset.screen) && !document.querySelector('#feedback').childElementCount);
        await page.waitForTimeout(150);
        if (await page.evaluate(() => document.body.dataset.screen === 'done')) break;
        const kind = await page.evaluate(() => document.querySelector('#play').classList[0]);
        const sign = await page.evaluate(() => document.querySelector('#play').dataset.sign);
        steps += `${kind}:${sign} `;
        if (kind === 'meet') { await page.waitForTimeout(700); if (i < 3) await snap(`${n}-${i}-meet`); await dock('Continue').click(); continue; }
        if (kind === 'meaning' || kind === 'pick') {
          await page.waitForTimeout(700);
          if (i < 14) await snap(`${n}-${i}-${kind}`);
          const choice = wrong ? `.answers button:not([data-id="${sign}"])` : `.answers button[data-id="${sign}"]`;
          await page.locator(choice).first().click();
          await page.waitForTimeout(350);
          if (wrong || i < 9) await snap(`${n}-${i}-${kind}-${wrong ? 'wrong' : 'right'}`);
          wrong = false;
          await more('Continue').click();
          continue;
        }
        if (what === 'quick' || !FOLDERS[sign]) { await page.evaluate(() => cam.leave()); await dock('use the camera').click(); continue; }
        if (kind === 'recall') await page.evaluate(() => cam.leave());
        await perform(`Signer003-${FOLDERS[sign]}`, `${n}-${i}-${kind}-`);
        await page.waitForTimeout(900);
        await snap(`${n}-${i}-${kind}-result`);
        console.log('  ', sign, await verdict());
        await more('Continue').click();
      }
      await page.waitForTimeout(1200);
      await snap(`${n}-done`);
      console.log(job, n + 1, steps, '=>', await page.evaluate(() => document.querySelector('.sums').innerText.replace(/\n/g, ' ')));
      await page.locator('#done .primary').click();
      await page.waitForTimeout(700);
      await snap(`${n}-home`);
    }
    console.log(await page.evaluate(() => localStorage['isyarat-2']));
  } else if (what === 'none' || ['blocked', 'missing', 'busy'].includes(what)) {
    await openSign('water');
    await dock('Try it').click();
    await page.waitForTimeout(what === 'none' ? 9000 : 1200);
    await snap('screen');
    console.log(job, await page.textContent('#hint'));
  } else {
    await openSign(id);
    await dock('Try it').click();
    if (what === 'record') await page.click('#record');
    await perform(folder, '1');
    await page.waitForTimeout(1500);
    await snap('3result');
    console.log(job, '=>', await verdict(), '|', await page.textContent('#engine'), '| stars', await page.evaluate((id) => JSON.parse(localStorage['isyarat-2'] ?? '{}').signs?.[id]?.best, id));
    if (what === 'record') {
      await page.waitForTimeout(3500);
      await snap('4recording');
      await page.click('#record');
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
