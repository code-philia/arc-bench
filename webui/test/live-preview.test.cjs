const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

test('the running preview follows a Playwright click in the test browser', { timeout: 45000 }, async t => {
  // Run the real WebUI against an isolated catalog and run history.
  const ui = path.resolve(__dirname, '..');
  fs.mkdirSync(path.join(ui, '.data'), { recursive: true });
  const root = fs.mkdtempSync(path.join(ui, '.data', 'preview-test-'));
  const app = path.join(root, 'arc-bench', 'demo');
  fs.mkdirSync(path.join(app, 'requirements'), { recursive: true });
  fs.mkdirSync(path.join(app, 'tests'));
  fs.writeFileSync(path.join(app, 'requirements', 'requirements.yaml'), 'id: ROOT\nname: Demo\n');
  fs.writeFileSync(path.join(app, 'tests', 'demo.spec.ts'), `
    import { test } from '@playwright/test';
    test('change color', async ({ page }) => {
      await page.goto('/');
      await page.request.get('/next/red');
      const tab = await page.context().newPage();
      await tab.goto('/green');
      await page.request.get('/next/tab');
      await tab.close();
      await page.request.get('/next/back');
      await page.getByRole('button').click();
      await page.request.get('/next/blue');
    });
    test('second page', async ({ page }) => {
      await page.goto('/green');
      await page.request.get('/next/green');
    });
  `);
  fs.copyFileSync(path.join(ui, '..', 'playwright.config.cjs'), path.join(root, 'playwright.config.cjs'));
  for (const file of [...fs.readdirSync(ui).filter(name => name.endsWith('.cjs')), 'public']) {
    fs.cpSync(path.join(ui, file), path.join(root, 'webui', file), { recursive: true });
  }
  // Advance the test only after the corresponding frame is visible in the UI.
  const gates = new Map(['red', 'tab', 'back', 'blue', 'green'].map(key => [key, Promise.withResolvers()]));
  const target = http.createServer(async (request, response) => {
    if (request.url.startsWith('/next/')) {
      await gates.get(request.url.slice(6)).promise;
      return response.end('ok');
    }
    response.setHeader('Content-Type', 'text/html');
    if (request.url === '/green') return response.end('<body style="background:lime">Second test');
    response.end(`<body style="background:red;height:5000px">
      <button style="position:fixed" onclick="document.body.style.background='blue'">Go</button>
      <div style="position:absolute;top:0;right:0;width:12%;height:5000px;background:repeating-linear-gradient(#000,#fff 180px)"></div>
      <script>
        function scroll(time) {
          if (document.body.style.background === 'blue') return;
          window.scrollTo(0, (time * .36) % 4000);
          requestAnimationFrame(scroll);
        }
        requestAnimationFrame(scroll);
      </script>`);
  });
  target.listen(0, '127.0.0.1');
  await once(target, 'listening');
  const server = spawn(process.execPath, [path.join(root, 'webui', 'server.cjs')], {
    cwd: root,
    env: { ...process.env, ARC_BENCH_UI_PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(async () => {
    for (const gate of gates.values()) gate.resolve();
    target.closeAllConnections();
    target.close();
    if (server.kill()) await once(server, 'close');
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const [message] = await once(server.stdout, 'data');
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(message.toString().match(/http:\/\/\S+/)[0] + '/#app/demo');
  await page.fill('#target-url', `http://127.0.0.1:${target.address().port}`);
  await page.click('.preview-toggle');
  const run = page.getByRole('button', { name: 'Run 2 tests' });
  await run.click();
  async function waitForColor(channel) {
    await page.waitForFunction(channel => {
      const image = document.querySelector('.live-image canvas');
      if (!image?.offsetWidth || !image.width) return false;
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.drawImage(image, 0, 0, 1, 1);
      const rgb = ctx.getImageData(0, 0, 1, 1).data;
      return rgb[channel] > 200 && rgb[(channel + 1) % 3] < 50 && rgb[(channel + 2) % 3] < 50;
    }, channel, { timeout: 12000 });
  }
  await waitForColor(0);
  assert.ok(await page.isVisible('.requirements'));
  assert.equal(await page.evaluate(async () => (await fetch('/api/reset-demo', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
  })).status), 409);
  assert.equal(await page.innerText('.live-preview strong'), 'change color');
  assert.ok(await page.innerText('.live-preview > .muted'));
  assert.ok(await page.isHidden('#target-preview'));
  const motion = await page.evaluate(async () => {
    const surface = () => document.querySelector('.live-image canvas');
    const first = surface();
    const ctx = document.createElement('canvas').getContext('2d');
    const start = performance.now();
    let frames = 0;
    let previous;
    while (performance.now() - start < 1800) {
      await new Promise(requestAnimationFrame);
      const image = surface();
      if (!image) continue;
      ctx.drawImage(image, 0, 0, 100, 100);
      const pixel = ctx.getImageData(95, 20, 1, 1).data[0];
      if (pixel !== previous) frames++;
      previous = pixel;
    }
    return { frames, stable: surface() === first };
  });
  t.diagnostic(JSON.stringify(motion));
  assert.ok(motion.frames >= 22, 'continuous scroll should show at least 22 changes over 1.8s');
  assert.ok(motion.stable, 'keep the same embedded surface during playback');
  gates.get('red').resolve();
  await waitForColor(1);
  gates.get('tab').resolve();
  await waitForColor(0);
  gates.get('back').resolve();
  await waitForColor(2);
  gates.get('blue').resolve();
  await waitForColor(1);
  assert.equal(await page.innerText('.live-preview strong'), 'second page');
  gates.get('green').resolve();
  await run.waitFor();
  assert.match(await page.innerText('.result-summary'), /2 passed/);
  assert.ok(await page.isVisible('#target-preview'));

  gates.set('red', Promise.withResolvers());
  await page.click('.preview-toggle');
  await run.click();
  await waitForColor(0);
  await page.reload();
  await waitForColor(0);
  await page.getByRole('button', { name: 'Stop run' }).click();
  await run.waitFor();
  assert.match(await page.innerText('.result-summary'), /Stopped/);
  assert.equal(await page.locator('.live-image canvas').evaluate(canvas => canvas.width), 0);
  assert.ok(await page.isHidden('#target-preview'));
  await page.click('#catalog-link');
  await page.getByRole('button', { name: 'Clear history' }).click();
  await page.waitForSelector('button:enabled:has-text("Clear history")');
  assert.equal(await page.locator('.reset-status').textContent(), '');
  const archive = path.join(root, 'webui', '.data', 'archive');
  assert.equal(fs.readdirSync(path.join(archive, fs.readdirSync(archive)[0])).length, 2);
  await page.click('.app-card');
  await page.waitForSelector('#target-url');
  assert.equal(await page.inputValue('#target-url'), '');
  assert.deepEqual(await page.evaluate(async () => (await fetch('/api/apps/demo/runs')).json()), []);
  assert.ok(await page.isHidden('.run-results'));
  assert.ok(await page.isHidden('.past-runs'));
});
