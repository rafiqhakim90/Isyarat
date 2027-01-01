// Runs the trackers over the pictures from render-person.mjs and saves what they saw.
//   node test/browser/track-person.mjs <pictures> <models> <output> <kind: full|lite|holistic> [GPU|CPU] [part/parts]
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { serve } from './server.mjs';
const { chromium } = createRequire('/')('playwright');
const [pictures, models, out, kind, delegate = 'CPU', share = '0/1', filter = ''] = process.argv.slice(2);
const [part, parts] = share.split('/').map(Number);
mkdirSync(out, { recursive: true });
const { server, url } = await serve(new URL('../../', import.meta.url).pathname, { '/person/': pictures, '/models/': models });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error(e.message));
await page.goto(`${url}/test/browser/bench.html`);
await page.waitForFunction('window.ready');
for (const folder of readdirSync(pictures).filter((f) => f.includes(filter)).filter((_, i) => i % parts === part)) {
  const count = readdirSync(join(pictures, folder)).length;
  const r = await page.evaluate((a) => window.run(...a), [kind, folder, count, delegate]);
  writeFileSync(join(out, `${folder}.json`), JSON.stringify(r));
  const seen = (n) => Math.round(100 * r.frames.filter((f) => f.hands.length >= n).length / count);
  console.log(kind, delegate, folder.padEnd(28), `${r.ms.toFixed(0)} ms`, `pose ${Math.round(100 * r.frames.filter((f) => f.pose).length / count)}%`, `1+ hand ${seen(1)}%  2 hands ${seen(2)}%`);
}
await browser.close();
server.close();
