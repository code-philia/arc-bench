// Run the four official scenarios before/after the cart-count assertion change.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const createServer = require('./fixture-server.cjs');

const root = path.resolve(__dirname, '../..');
const source = path.join(root, 'arc-bench/prestashop/tests');
const cases = [
  ['REQ-1.1', 0, 'Discover homepage'],
  ['REQ-1.7', 0, 'Preview popular product without leaving home'],
  ['REQ-3.3', 1, 'Add default product'],
  ['REQ-4.3', 1, 'Return to browsing'],
];
const modes = ['correct', 'parentheses', 'ten', 'hundred', 'decimal', 'hidden', 'wrong'];
const versions = ['original', 'fixed'];
const repeats = 3;

async function main() {
  const resultsDir = path.join(root, 'test-results');
  fs.mkdirSync(resultsDir, { recursive: true });
  const work = fs.mkdtempSync(path.join(resultsDir, 'cart-count-'));
  const assertionLines = new Map();
  for (const version of versions) {
    const dir = path.join(work, version);
    fs.mkdirSync(path.join(dir, 'fixtures'), { recursive: true });
    for (const file of ['helpers.ts', 'fixtures/data.ts']) {
      fs.copyFileSync(path.join(source, file), path.join(dir, file));
    }
    for (const [id, count] of cases) {
      const file = `${id}.spec.ts`;
      const current = fs.readFileSync(path.join(source, file), 'utf8');
      const fixed = String.raw`await expect(action(nav(page), 'Cart')).toContainText(/(?<![\d.,+\-−])${count}(?![\d.,])/, { useInnerText: true });`;
      const original = `await expect(action(nav(page), 'Cart')).toContainText('${count}');`;
      assert.equal(current.split(fixed).length, 2, `Expected one revised cart assertion in ${file}`);
      assertionLines.set(file, current.slice(0, current.indexOf(fixed)).split('\n').length);
      fs.writeFileSync(path.join(dir, file), version === 'original' ? current.replace(fixed, original) : current);
    }
  }

  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const projects = versions.flatMap(version => modes.map(mode => ({
      name: `${version}-${mode}`,
      testMatch: `**/${version}/REQ-*.spec.ts`,
      use: { extraHTTPHeaders: { 'x-audit-mode': mode } },
    })));
    const config = {
      testDir: work, projects, workers: 1, retries: 0, repeatEach: repeats,
      timeout: 10000, expect: { timeout: 1000 },
      outputDir: path.join(work, 'artifacts'),
      reporter: [['json', { outputFile: path.join(work, 'results.json') }]],
      use: {
        baseURL: `http://127.0.0.1:${server.address().port}`,
        screenshot: 'only-on-failure',
        ...(process.env.CART_COUNT_CHECK_BROWSER ? {
          launchOptions: { executablePath: process.env.CART_COUNT_CHECK_BROWSER },
        } : {}),
      },
    };
    const grep = `: (${cases.map(([, , title]) => title).join('|')})$`;
    const configFile = path.join(work, 'playwright.config.cjs');
    fs.writeFileSync(configFile, `module.exports = { ...${JSON.stringify(config)}, grep: new RegExp(${JSON.stringify(grep)}) };\n`);
    console.log(`Running ${cases.length * modes.length * versions.length * repeats} executions. Reports: ${work}`);
    console.log('Invalid-count scenarios are expected to fail; the matrix verifier checks the reason.');
    const cli = path.join(path.dirname(require.resolve('@playwright/test/package.json')), 'cli.js');
    const log = fs.openSync(path.join(work, 'playwright.log'), 'w');
    let exitCode;
    try {
      exitCode = await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [cli, 'test', '--config', configFile], {
          cwd: root, stdio: ['ignore', log, log],
        });
        child.once('error', reject);
        child.once('close', resolve);
      });
    } finally {
      fs.closeSync(log);
    }
    assert.equal(exitCode, 1, 'Playwright should report the intentionally failing negative controls');
    const report = JSON.parse(fs.readFileSync(path.join(work, 'results.json'), 'utf8'));
    assert.equal((report.errors || []).length, 0, 'Unexpected runner errors');
    const groups = new Map();
    function visit(suite) {
      for (const spec of suite.specs || []) {
        for (const test of spec.tests || []) {
          const key = `${test.projectName}|${spec.title}`;
          if (!groups.has(key)) groups.set(key, []);
          for (const result of test.results || []) groups.get(key).push(result);
        }
      }
      for (const child of suite.suites || []) visit(child);
    }
    for (const suite of report.suites || []) visit(suite);
    assert.equal(groups.size, cases.length * modes.length * versions.length, 'Missing or unexpected scenarios');
    for (const version of versions) {
      for (const mode of modes) {
        const rejected = mode === 'wrong' || (version === 'fixed' && !['correct', 'parentheses'].includes(mode));
        for (const [id, , title] of cases) {
          const key = `${version}-${mode}|${id}: ${title}`;
          const runs = groups.get(key);
          assert.ok(runs, `Missing ${key}`);
          assert.equal(runs.length, repeats, key);
          for (const result of runs) {
            assert.equal(result.retry, 0, `Unexpected retry: ${key}`);
            assert.equal(result.status, rejected ? 'failed' : 'passed', key);
            if (rejected) {
              const errors = result.errors || [];
              assert.equal(errors.length, 1, `Unexpected errors: ${key}`);
              const error = errors[0];
              assert.equal(path.resolve(error.location.file), path.join(work, version, `${id}.spec.ts`), key);
              assert.equal(error.location.line, assertionLines.get(`${id}.spec.ts`), `Failure outside cart assertion: ${key}`);
              assert.match(error.message, /toContainText/, key);
              assert.doesNotMatch(error.message, /element\(s\) not found|strict mode violation/, `Locator failed instead of count check: ${key}`);
            }
          }
        }
        console.log(`${version.padEnd(8)} ${mode.padEnd(12)} ${rejected ? 'reject' : 'accept'}  (12/12 as expected)`);
      }
    }
    console.log('Verified all 168 outcomes: correct counts accepted, revised assertions reject wrong counts.');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
