const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

test('requirement path works for deep links, preview, search and browser history', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const node = (id, children = []) => ({
    id, name: 'Feature ' + id, children, scenarios: [], references: [],
    description: 'A long requirement description. '.repeat(150),
  });
  const root = node('ROOT', [
    node('REQ-1', [node('REQ-1.1', [node('REQ-1.1.1'), node('REQ-1.1.2')])]),
    node('REQ-2'),
  ]);
  const data = {
    '/api/apps/demo': { id: 'demo', name: 'Demo', root },
    '/api/apps/demo/tests': [], '/api/apps/demo/runs': [],
  };
  await page.route('**/*', route => {
    const file = new URL(route.request().url()).pathname;
    if (file === '/target') return route.fulfill({ body: 'Preview' });
    if (data[file]) return route.fulfill({ json: data[file] });
    return route.fulfill({ path: path.join(__dirname, '../public', file === '/' ? 'index.html' : file) });
  });
  const trail = page.getByRole('navigation', { name: 'Requirement path' });
  const back = () => trail.getByText('← Back', { exact: true }).click();
  async function check(id) {
    await page.waitForFunction(id => document.querySelector('.requirement-path strong')?.textContent === id, id);
    assert.equal(await page.locator('.tree-link.selected .tree-id').textContent(), id);
  }
  await page.goto('http://127.0.0.1/#app/demo/REQ-1.1.1');
  await check('REQ-1.1.1');
  assert.deepEqual(await trail.locator('div > *').allTextContents(), ['Overview', 'REQ-1', 'REQ-1.1', 'REQ-1.1.1']);
  await back();
  await check('REQ-1.1');
  await back();
  await check('REQ-1');
  await page.locator('.subrequirements a').first().click();
  await check('REQ-1.1');
  await page.locator('.subrequirements a').last().click();
  await check('REQ-1.1.2');
  await back();
  await check('REQ-1.1');
  assert.ok(await page.locator('.detail').evaluate(el => el.scrollTop > 0));
  await page.goForward();
  await check('REQ-1.1.2');
  await page.fill('#target-url', 'http://127.0.0.1/target');
  await page.click('.preview-toggle');
  for (const width of [1600, 1024, 820, 375, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    assert.ok(await page.locator('.requirements').isVisible());
    assert.ok(await page.locator('#target-preview').isVisible());
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (width >= 981) {
      const [tree, detail, preview] = await Promise.all(['.requirements', '.detail', '#target-preview']
        .map(selector => page.locator(selector).boundingBox()));
      assert.ok(tree.x + tree.width <= detail.x && detail.x + detail.width <= preview.x);
    }
  }
  await trail.getByText('Overview').click();
  await check('Overview');
  await back();
  await check('REQ-1.1.2');
  await page.click('.preview-toggle');
  await page.getByRole('searchbox').fill('REQ-2');
  await page.locator('.tree-link[href$="REQ-2"]').click();
  await check('REQ-2');
  await back();
  await check('REQ-1.1.2');
  assert.equal(await page.getByRole('searchbox').inputValue(), '');
  await page.setViewportSize({width: 375, height: 812});
  await trail.getByText('REQ-1', { exact: true }).click();
  await check('REQ-1');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await back();
  await check('REQ-1.1.2');
});
