const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

test('timeline follows real Playwright calls and preserves snippets across reload', { timeout: 50000 }, async t => {
  const ui = path.resolve(__dirname, '..');
  fs.mkdirSync(path.join(ui, '.data'), { recursive: true });
  const root = fs.mkdtempSync(path.join(ui, '.data', 'timeline-test-'));
  const demo = path.join(root, 'arc-bench', 'demo');
  fs.mkdirSync(path.join(demo, 'requirements'), { recursive: true });
  fs.mkdirSync(path.join(demo, 'tests'));
  fs.writeFileSync(path.join(demo, 'requirements/requirements.yaml'), `
id: ROOT
name: Demo
children:
  - id: REQ-1
    name: Form
    scenarios:
      - id: s
        name: Edit
        steps:
          - When: Enter a value
            Then: Show the confirmation
`);
  fs.writeFileSync(path.join(demo, 'tests/actions.ts'), `
    export async function edit(page) {
      await page.getByRole('textbox').fill('private-test-value');
      await page.getByRole('button', {name: 'Save'}).click();
    }
  `);
  fs.writeFileSync(path.join(demo, 'tests/REQ-1.spec.ts'), `
    import { test, expect } from '@playwright/test';
    import { edit } from './actions';
    test('REQ-1: Edit', async ({page}) => {
      await page.setContent('<input><button>Save</button>');
      await test.step('Edit form', async () => {
        await edit(page);
      });
      await expect(
        page.getByRole('button', { name: 'Save' })
      ).toBeVisible();
      await expect(page.getByText('Confirmation')).toBeVisible({timeout: 2800});
    });
  `);
  fs.copyFileSync(path.join(ui, '..', 'playwright.config.cjs'), path.join(root, 'playwright.config.cjs'));
  for (const file of [...fs.readdirSync(ui).filter(name => name.endsWith('.cjs')), 'public']) {
    fs.cpSync(path.join(ui, file), path.join(root, 'webui', file), { recursive: true });
  }
  const server = spawn(process.execPath, [path.join(root, 'webui/server.cjs')], {
    cwd: root, env: { ...process.env, ARC_BENCH_UI_PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  let browser;
  t.after(async () => {
    await browser?.close();
    if (server.kill()) await once(server, 'close');
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const [line] = await once(server.stdout, 'data');
  browser = await chromium.launch();
  const page = await browser.newPage({ permissions: ['clipboard-read', 'clipboard-write'] });
  page.setDefaultTimeout(14000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const url = line.toString().match(/http:\/\/\S+/)[0];
  await page.goto(url + '/#app/demo/REQ-1');
  await page.fill('#target-url', url);
  await page.getByRole('button', { name: 'Run 1 test' }).click();
  assert.deepEqual(await page.locator('.metrics strong').allTextContents(), ['1', '1', '0']);
  await page.getByRole('button', { name: 'Execution timeline' }).click();
  await page.locator('.event.running').first().waitFor();
  await page.locator('.event.failed').waitFor();
  await page.locator('.result-summary .status-failed').waitFor();
  const events = page.locator('.event').filter({ has: page.locator('.cli-code') });
  const recorded = await events.allTextContents();
  assert.equal(recorded.length, 6, JSON.stringify(recorded));
  assert.doesNotMatch(recorded.join(' '), /private-test-value/);
  assert.match(recorded[2], /actions.ts:3:.*fill\(…\)/);
  assert.match(recorded[3], /inside step \d+.*Save.*click\(\)/);
  assert.match(recorded[4], /await expect\([\s\S]+Save[\s\S]+toBeVisible\(\)/);
  assert.match(recorded[5], /Confirmation.*Failed/);
  await events.nth(3).locator('summary').click();
  await events.nth(3).getByText('Copy snippet').click();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /click\(\)/);
  await page.reload();
  await page.getByText('View steps', {exact:true}).click();
  await page.locator('.event.failed').waitFor();
  assert.deepEqual(await events.allTextContents(), recorded);
  await page.setViewportSize({width: 375, height: 812});
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
});
