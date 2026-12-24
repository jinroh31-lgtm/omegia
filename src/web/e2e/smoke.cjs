const { chromium } = require('playwright-core'); const path = require('path');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--disable-gpu', '--force-color-profile=srgb', '--font-render-hinting=none'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (m.type() === 'error' || m.type()==='warning') errs.push(m.text()); });
  await p.goto('file://' + path.resolve('dist/sample-module/index.html') + '?bench=t');
  await p.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 10000 }).catch(e => errs.push('timeout'));
  for (const k of ['s256','s257','s258','s259','s260','s261']) {
    await p.evaluate(k => window.LoriotBench.loadCase(k), k);
    await p.evaluate(() => window.LoriotBench.step(3)); await p.evaluate(() => window.LoriotBench.seek(5000));
    await p.screenshot({ path: `/tmp/smoke-${k}.png` });
    console.log(k, JSON.stringify(await p.evaluate(() => { const s = window.LoriotBench.state(); return { step: s.step, steps: s.steps, diag: s.diagnostics }; })));
  }
  console.log('errors', errs); await b.close();
})();
