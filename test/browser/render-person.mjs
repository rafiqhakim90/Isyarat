// Makes webcam-like pictures of a dataset recording, to test the real camera tracking.
//   node test/browser/render-person.mjs <folder with .fbx> <output folder> "Signer001/Good.fbx" ...
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join } from 'node:path';
import { serve } from './server.mjs';
const { chromium } = createRequire('/')('playwright');

const [fbx, out, ...names] = process.argv.slice(2);
const options = JSON.parse(process.env.LOOK ?? '{}');
const { server, url } = await serve(new URL('../../', import.meta.url).pathname, { '/fbx/': fbx });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
for (const name of names) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error(e.message));
  await page.goto(`${url}/test/browser/person.html`);
  await page.waitForFunction('window.ready');
  const seconds = await page.evaluate(([u, o]) => window.load(u, o), [`${url}/fbx/${name.split('/').map(encodeURIComponent).join('/')}`, options]);
  const folder = join(out, name.replace('/', '-').replace(/\.fbx$/, '').replace(/[^\w-]+/g, '_'));
  mkdirSync(folder, { recursive: true });
  let n = 0;
  for (let t = 0; t < seconds; t += 1 / 30) {
    writeFileSync(join(folder, `${String(n++).padStart(3, '0')}.jpg`), Buffer.from(await page.evaluate((s) => window.shot(s), t), 'base64'));
  }
  console.log(basename(folder), n);
  await page.close();
}
await browser.close();
server.close();
