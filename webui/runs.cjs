const fs = require('node:fs');
const path = require('node:path');
const { fork } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { repository, descendants, linkTests } = require('./catalog.cjs');

const dataDirectory = path.join(__dirname, '.data', 'runs');
const catalogTests = new Map();
let collectionQueue = Promise.resolve();
let active;

function launch(app, url, options = [], directory = '') {
  return fork(path.join(__dirname, 'worker.cjs'), [
    'test', '--config', path.join(__dirname, 'playwright.config.cjs'), ...options,
  ], {
    cwd: repository,
    execArgv: [],
    silent: true,
    env: {
      ...process.env,
      FORCE_COLOR: '0',
      ARC_BENCH_TEST_DIR: app.testDirectory,
      ARC_BENCH_BASE_URL: url,
      ARC_BENCH_UI_RUN_DIR: directory,
    },
  });
}

function collect(app) {
  const id = app.summary.id;
  if (!catalogTests.has(id)) {
    const pending = collectionQueue.then(() => new Promise((resolve, reject) => {
      const child = launch(app, 'http://127.0.0.1:3000', ['--list']);
      let tests;
      let diagnostics = '';
      child.on('message', ({ type, data }) => {
        if (type === 'tests') tests = data;
        if (type === 'error') diagnostics += `${data}\n`;
      });
      for (const stream of [child.stdout, child.stderr]) {
        stream.setEncoding('utf8').on('data', chunk => {
          diagnostics = (diagnostics + chunk).slice(-8000);
        });
      }
      child.on('error', reject);
      child.on('close', code => {
        if (code === 0 && tests) resolve(linkTests(app, tests));
        else reject(new Error(diagnostics.trim() || 'Playwright could not discover tests.'));
      });
    }));
    catalogTests.set(id, pending);
    collectionQueue = pending.catch(() => { catalogTests.delete(id); });
  }
  return catalogTests.get(id);
}

function runDirectory(id) {
  if (!/^[a-f0-9-]{36}$/.test(id)) return null;
  return path.join(dataDirectory, id);
}

function save(run, directory) {
  const destination = path.join(directory, 'run.json');
  const temporary = path.join(directory, 'run.json.tmp');
  fs.writeFileSync(temporary, JSON.stringify(run));
  fs.renameSync(temporary, destination);
}

function readRun(id) {
  if (active?.run.id === id) return active.run;
  const directory = runDirectory(id);
  if (!directory) return null;
  try {
    const run = JSON.parse(fs.readFileSync(path.join(directory, 'run.json'), 'utf8'));
    if (run.status === 'running' || run.status === 'stopping') {
      run.status = 'cancelled';
      run.currentTestId = null;
      for (const test of run.tests) {
        if (test.status === 'running') test.status = 'interrupted';
      }
    }
    return run;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function history(appId) {
  const records = fs.existsSync(dataDirectory)
    ? fs.readdirSync(dataDirectory).map(readRun).filter(run => run?.appId === appId)
    : [];
  return records.sort((a, b) => b.startedAt.localeCompare(a.startedAt)).map(run => ({
    id: run.id, target: run.target, status: run.status, startedAt: run.startedAt,
    requirementId: run.requirementId,
  }));
}

function start(app, target, requirementId, tests) {
  if (active) return null;
  const scope = requirementId && new Set(descendants(app.nodes.get(requirementId)).map(node => node.id));
  const selected = scope ? tests.filter(test => scope.has(test.requirementId)) : tests;
  if (!selected.length) throw new Error('No Playwright tests were found for this scope.');

  const id = randomUUID();
  const directory = runDirectory(id);
  fs.mkdirSync(directory, { recursive: true });
  const options = [];
  if (scope) {
    const list = path.join(directory, 'selection.txt');
    fs.writeFileSync(list, selected.map(test => [test.file, ...test.titlePath].join(' › ')).join('\n'));
    options.push('--test-list', list);
  }

  const run = {
    id, appId: app.summary.id, target, requirementId, status: 'running',
    startedAt: new Date().toISOString(), finishedAt: null,
    currentTestId: null, reportUrl: null, logs: '', errors: [],
    tests: selected.map(test => ({ ...test, status: 'pending' })),
  };
  save(run, directory);
  const child = launch(app, target, options, directory);
  active = { child, run };
  const byId = new Map(run.tests.map(test => [test.id, test]));

  child.on('message', ({ type, data }) => {
    if (type === 'tests' && (data.length !== byId.size || data.some(test => !byId.has(test.id)))) {
      run.errors.push('Discovered tests changed. Restart the WebUI to refresh the test catalog.');
      cancel(id);
    }
    if (type === 'error') run.errors.push(data);
    if (type === 'start' && byId.has(data)) {
      run.currentTestId = data;
      byId.get(data).status = 'running';
    }
    if (type === 'result' && byId.has(data.id)) {
      // Playwright may report tests skipped by an interrupted run as skipped.
      const test = byId.get(data.id);
      if (run.status === 'stopping' && test.status === 'pending' && data.status === 'skipped') return;
      Object.assign(test, data);
      if (run.currentTestId === data.id) run.currentTestId = null;
    }
  });

  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', chunk => {
      run.logs = (run.logs + chunk).slice(-50000);
    });
  }
  child.on('error', error => run.errors.push(error.message));
  child.on('close', code => {
    const stopped = run.status === 'stopping' || code === 130;
    const browserMissing = run.tests.some(test =>
      test.errors?.some(error => /browserType\.launch: Executable doesn't exist/.test(error)));
    if (browserMissing) run.errors.unshift('Chromium is missing. Run npm run setup at the repository root.');
    const failed = run.tests.some(test => test.status === 'failed');
    run.status = run.errors.length ? 'error' : stopped ? 'cancelled' : code === 0 ? 'passed' : failed ? 'failed' : 'error';
    if (run.status === 'error' && !run.errors.length) {
      run.errors.push('Playwright stopped before completing the evaluation. See the run log for details.');
    }
    run.currentTestId = null;
    for (const test of run.tests) {
      if (test.status === 'running') test.status = 'interrupted';
    }
    run.finishedAt = new Date().toISOString();
    if (fs.existsSync(path.join(directory, 'report', 'index.html'))) {
      run.reportUrl = `/runs/${id}/report/`;
    }
    try {
      save(run, directory);
    } catch (error) {
      console.error(`Unable to save run ${id}: ${error.message}`);
    } finally {
      active = null;
    }
  });
  return run;
}

function cancel(id) {
  if (active?.run.id !== id) return false;
  if (active.run.status === 'stopping') return true;
  if (!active.child.connected) return false;
  active.run.status = 'stopping';
  active.child.send('stop', error => {
    if (error && active?.run.id === id) active.run.errors.push(error.message);
  });
  return true;
}

module.exports = { collect, start, cancel, history, readRun, runDirectory };
