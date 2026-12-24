// Capture du module à horloge virtuelle : une image JPEG 960×540 toutes les 2 images du film par cas. usage : capture.mjs <module> <cas.json> <sortie> [filtre]
import { chromium } from '../web/node_modules/playwright-core/index.mjs';
import { readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
const [mod, cas, out, only] = process.argv.slice(2);
const cases = JSON.parse(readFileSync(cas, 'utf8')).filter(c => !only || only.split(',').includes(c.case));
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--disable-gpu', '--force-color-profile=srgb', '--font-render-hinting=none', '--disable-lcd-text', '--allow-file-access-from-files'] });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 0.75 })).newPage();
p.on('pageerror', e => console.log('ERR', e.message));
await p.goto('file://' + mod + '/index.html?bench=x'); await p.waitForFunction(() => document.body.dataset.ready === '1');
const cdp = await p.context().newCDPSession(p);
const keys = await p.evaluate(() => LRT.get('course').then(c => c.slides.map(s => s.key)));
const diag = {};
for (const c of cases) {
  const d = `${out}/${c.case}`; rmSync(d, { recursive: true, force: true }); mkdirSync(d, { recursive: true });
  await p.evaluate(k => LoriotBench.loadCase(k), keys[c.slide - 1]);
  const total = c.filmMs ?? c.delayMs + c.durMs + 600; const step = 66; // l'export vidéo de PowerPoint compte 33 ms par image (constaté sur les positions)
  for (let f = 0; f * step < total; f++) {
    await p.evaluate(t => LoriotBench.seek(t), f * step);
    const s = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95, optimizeForSpeed: true });
    writeFileSync(`${d}/${String(f).padStart(4, '0')}.jpg`, Buffer.from(s.data, 'base64'));
  }
  diag[c.case] = await p.evaluate(() => LoriotBench.state().diagnostics);
}
writeFileSync(`${out}/diagnostics-${cases[0]?.family}.json`, JSON.stringify(diag));
await b.close();
