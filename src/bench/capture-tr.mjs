// Transitions : capture de la diapositive précédente vers la suivante. usage : capture-tr.mjs <module> <cas.json> <sortie> <1-57>
import { chromium } from '../web/node_modules/playwright-core/index.mjs';
import { readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
const [mod, cas, out, range] = process.argv.slice(2); const [lo, hi] = range.split('-').map(Number);
const cases = JSON.parse(readFileSync(cas, 'utf8')).filter(c => c.slide >= Math.max(2, lo) && c.slide <= hi);
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--disable-gpu', '--force-color-profile=srgb', '--font-render-hinting=none', '--disable-lcd-text', '--allow-file-access-from-files'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); p.on('pageerror', e => console.log('ERR', e.message));
await p.goto('file://' + mod + '/index.html?bench=x'); await p.waitForFunction(() => document.body.dataset.ready === '1');
const cdp = await p.context().newCDPSession(p); const keys = await p.evaluate(() => LRT.get('course').then(c => c.slides.map(s => s.key)));
for (const c of cases) {
  const d = `${out}/${c.case}`; rmSync(d, { recursive: true, force: true }); mkdirSync(d, { recursive: true });
  await p.evaluate(k => LoriotBench.loadCase(k), keys[c.slide - 2]); await p.evaluate(() => LoriotBench.seek(99999));
  await p.evaluate(k => LoriotBench.loadCase(k, { transition: true }), keys[c.slide - 1]);
  for (let f = 0; f * 66 <= 1150; f++) {
    await p.evaluate(t => LoriotBench.seek(t), f * 66);
    writeFileSync(`${d}/${String(f).padStart(4, '0')}.jpg`, Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95, optimizeForSpeed: true })).data, 'base64'));
  }
}
await b.close();
