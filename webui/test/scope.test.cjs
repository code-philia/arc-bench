const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

test('scope, CLI selection and recursive results stay consistent', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ permissions: ['clipboard-read', 'clipboard-write'] });
  page.setDefaultTimeout(5000);
  const node = (id, children = []) => ({ id, name: id, children, scenarios: [], references: [] });
  const leaf = node('REQ-1.1');
  leaf.scenarios.push({ id: 's', name: 'Browse', steps: [{ Given: 'Ready', When: 'Click', Then: 'Visible' }] });
  const root = node('ROOT', [node('REQ-1', [leaf, node('REQ-1.2')]), node('REQ-2')]);
  const tests = ['REQ-1.1', 'REQ-1.2'].map(id => ({
    id, requirementId: id, file: id + '.spec.ts', titlePath: ['Browse'], title: 'Browse', line: 1,
  }));
  const api = {
    '/api/apps/demo': { id: 'demo', name: 'Demo', root },
    '/api/apps/demo/tests': tests, '/api/apps/demo/runs': [],
  };
  await page.route('**/*', route => {
    const file = new URL(route.request().url()).pathname;
    if (api[file]) return route.fulfill({ json: api[file] });
    return route.fulfill({ path: path.join(__dirname, '../public', file === '/' ? 'index.html' : file) });
  });
  await page.goto('http://127.0.0.1/#app/demo/REQ-1.1');
  const marks = page.locator('.tree-result');
  await marks.first().waitFor();
  assert.deepEqual(await marks.allTextContents(), ['○', '○', '○', '○', '—']);
  assert.deepEqual(await page.locator('.steps small').allTextContents(), ['Starting conditions', 'Actions', 'Expected results']);
  assert.match(await page.innerText('.assessment'), /What is tested\? Browse/);
  await page.getByText('Execution timeline', { exact: true }).click();
  assert.match(await page.innerText('.timeline'), /Run tests/);
  await page.getByRole('button', { name: 'Requirement', exact: true }).click();
  const command = page.getByRole('button', { name: 'View command' });
  assert.ok(await command.isDisabled());
  await page.fill('#target-url', 'http://localhost:3000/?a=1&b=2');
  await command.click();
  const cli = page.locator('.cli-code');
  assert.equal(await cli.textContent(), "node run-tests.cjs ./arc-bench/demo/tests 'http://localhost:3000/?a=1&b=2'");
  await page.click('.cli-dialog .primary');
  await page.getByText('Copied', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), await cli.textContent());
  await page.keyboard.press('Escape');
  await page.selectOption('#run-scope', 'requirement');
  assert.match(await page.innerText('.run-inputs'), /REQ-1.1 only/);
  await command.click();
  assert.match(await cli.textContent(), /--test-list .+REQ-1\.1\.txt$/);
  assert.equal(await page.locator('a[download]').evaluate(a => fetch(a.href).then(r => r.text())), 'REQ-1.1.spec.ts › Browse');
  await page.keyboard.press('Escape');
  for (const partial of [true, false]) {
    api['/api/apps/demo/runs'] = [{ id: 'last', status: 'passed' }];
    api['/api/runs/last'] = { id: 'last', status: 'passed', errors: [],
      tests: tests.slice(0, partial ? 1 : 2).map(test => ({ ...test, status: 'passed' })) };
    await page.reload();
    await page.locator('.run-results').waitFor();
    assert.equal(await marks.nth(1).textContent(), partial ? '1/1 partial' : '✓ 2/2');
  }
  await page.setViewportSize({ width: 375, height: 812 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.locator('.tree-link').nth(1).click();
  await page.getByText('Execution timeline', { exact: true }).click();
  assert.match(await page.innerText('.timeline'), /predates step recording/);
  await page.getByRole('button', { name: 'Requirement', exact: true }).click();
  assert.deepEqual(await page.locator('.metrics strong').allTextContents(), ['2', '1', '2', '0']);
  api['/api/runs/last'] = { id: 'last', status: 'failed', errors: [], timeline: { revision: 2 },
    tests: tests.map(test => ({ ...test, status: 'failed', errors: ['Missing target ' + test.id] })) };
  api['/api/runs/last/steps'] = [{ category: 'pw:api', title: 'Count', source: {}, status: 'passed', duration: 4 }];
  await page.reload();
  await page.locator('.run-results').waitFor();
  await page.getByText('Execution timeline', { exact: true }).click();
  await page.getByText('Completed', { exact: true }).waitFor();
  assert.match(await page.innerText('.timeline-outcome'), /0\/2 tests passed/);
  assert.match(await page.innerText('.timeline-outcome'), /No recorded step reported/);
  await page.selectOption('.timeline-picker select', { index: 1 });
  assert.equal(await page.innerText('.timeline-outcome .test-error'), 'Missing target REQ-1.2');
});
