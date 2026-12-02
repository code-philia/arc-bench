const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const cases = require('./cases.cjs');
const createServer = require('./fixture-server.cjs');

const root = path.resolve(__dirname, '../..');
const baseline = '82d4d5ada7e345e2f9346347473c8491ee50934e';
const versions = ['original', 'fixed'];
const repeatEach = 3;

async function main() {
  const output = path.join(root, 'test-results');
  fs.mkdirSync(output, { recursive: true });
  const work = fs.mkdtempSync(path.join(output, `${path.basename(__dirname)}-`));
  for (const version of versions) {
    for (const file of cases.files) {
      const relative = `arc-bench/${cases.app}/tests/${file}`;
      const content = version === 'original'
        ? execFileSync('git', ['show', `${baseline}:${relative}`], { cwd: root })
        : fs.readFileSync(path.join(root, relative));
      const destination = path.join(work, version, file);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, content);
    }
  }
  // Both versions execute the complete official scenarios. Only the patched
  // tests/helpers differ; no assertions are replaced with simplified examples.
  const eventLog = path.join(work, 'server-events.jsonl');
  const server = createServer({ eventLog });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const projects = versions.flatMap(version => cases.modes.map(mode => ({
      name: `${version}-${mode}`,
      testDir: path.join(work, version),
      testMatch: '**/REQ-*.spec.ts',
      use: { extraHTTPHeaders: { 'x-audit-mode': mode } },
    })));
    const config = {
      testDir: work, projects, workers: 1, retries: 0, repeatEach,
      timeout: 15000, expect: { timeout: 1000 },
      outputDir: path.join(work, 'artifacts'),
      reporter: [['json', { outputFile: path.join(work, 'results.json') }]],
      use: {
        baseURL: `http://127.0.0.1:${server.address().port}`,
        screenshot: 'only-on-failure',
        ...(process.env.ARC_CHECK_BROWSER ? {
          launchOptions: { executablePath: process.env.ARC_CHECK_BROWSER },
        } : {}),
      },
    };
    const configFile = path.join(work, 'playwright.config.cjs');
    fs.writeFileSync(configFile, `module.exports = ${JSON.stringify(config)};\n`);
    const total = versions.length * cases.modes.length * cases.titles.length * repeatEach;
    console.log(`Running ${total} browser executions. Reports: ${work}`);
    console.log('Negative controls deliberately fail; the verifier checks each outcome and failure location.');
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
    } finally { fs.closeSync(log); }
    assert.equal(exitCode, 1, 'The inner runner should report the intentionally failing controls');
    const report = JSON.parse(fs.readFileSync(path.join(work, 'results.json'), 'utf8'));
    assert.equal((report.errors || []).length, 0, 'Unexpected runner errors');
    const groups = new Map();
    function visit(suite) {
      for (const spec of suite.specs || []) {
        for (const test of spec.tests || []) {
          const key = `${test.projectName}|${spec.title}`;
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push(...test.results);
        }
      }
      for (const child of suite.suites || []) visit(child);
    }
    for (const suite of report.suites || []) visit(suite);
    assert.equal(groups.size, total / repeatEach, 'Missing or unexpected scenarios');
    const rows = [];
    for (const version of versions) {
      for (const mode of cases.modes) {
        for (const title of cases.titles) {
          const key = `${version}-${mode}|${title}`;
          const runs = groups.get(key);
          assert.ok(runs, `Missing ${key}`);
          assert.equal(runs.length, repeatEach, key);
          const expected = cases.rejects(version, mode, title) ? 'failed' : 'passed';
          for (const result of runs) {
            assert.equal(result.retry, 0, `Unexpected retry: ${key}`);
            assert.equal(result.status, expected, key);
            if (expected === 'failed') {
              assert.equal(result.errors.length, 1, `Unexpected errors: ${key}`);
              const error = result.errors[0];
              const relative = path.relative(path.join(work, version), error.location.file);
              assert.ok(cases.files.includes(relative.split(path.sep).join('/')), `Failure outside copied tests: ${key}`);
              const line = fs.readFileSync(error.location.file, 'utf8').split('\n')[error.location.line - 1];
              cases.verifyFailure({ mode, title, file: relative, line, message: error.message });
              assert.doesNotMatch(error.message, /strict mode violation|browserType\.launch|Target closed/, key);
            }
          }
          rows.push({ project: `${version}-${mode}`, title, expected, observed: runs.map(run => run.status) });
        }
        console.log(`${version.padEnd(8)} ${mode.padEnd(28)} all outcomes verified`);
      }
    }
    if (cases.extraChecks) cases.extraChecks({ root, work, eventLog });
    fs.writeFileSync(path.join(work, 'summary.json'), JSON.stringify({ baseline, executions: total, verified: true, rows }, null, 2) + '\n');
    console.log(`Verified all ${total} browser outcomes. Correct behavior remains accepted.`);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
