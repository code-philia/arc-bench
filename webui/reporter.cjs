const path = require('node:path');
const { sourceReader } = require('./step-source.cjs');

function send(type, data) {
  if (process.connected) process.send({ type, data });
}

function relative(directory, file) {
  return path.relative(directory, file).split(path.sep).join('/');
}

class WebReporter {
  steps = new WeakMap();
  source = sourceReader(process.env.ARC_BENCH_TEST_DIR);

  printsToStdio() {
    return true; // Events are sent over IPC. Listing never needs a terminal reporter.
  }

  onBegin(config, suite) {
    const testDirectory = process.env.ARC_BENCH_TEST_DIR;
    send('tests', suite.allTests().map(test => ({
      id: test.id,
      title: test.title,
      titlePath: test.titlePath().slice(3),
      file: relative(testDirectory, test.location.file),
      line: test.location.line,
    })));
  }

  onTestBegin(test) {
    this.sequence = 0;
    send('start', test.id);
  }

  onStepBegin(test, result, step) {
    if (!['test.step', 'pw:api', 'expect'].includes(step.category)) return;
    const index = this.sequence++;
    this.steps.set(step, index);
    const source = this.source(step.location, step.category);
    // Use static call names and labels. Raw titles may include runtime credentials.
    const internal = !step.location && step.category === 'pw:api';
    const action = source.method ?? step.title.match(/^(?:Launch|Create|Close|Open|Start|Stop)(?: (?:browser|context|page|new|Chromium))*/i)?.[0] ?? step.category;
    const title = ({ goto: 'Navigate', toBeVisible: 'Check visibility', toBeEnabled: 'Check enabled state',
      toHaveCount: 'Check element count', step: 'Group' })[action] ??
      action.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase());
    const labels = [...(source.code ?? '').matchAll(/['"]([^'"]+)['"]/g)]
      .map(match => match[1]).filter(label => label !== '…');
    send('step', { id: test.id, index, step: {
      title: [title, ...labels].join(' · ').slice(0, 220), category: internal ? 'browser' : step.category,
      parent: this.steps.get(step.parent), status: 'running', source,
    } });
  }

  onStepEnd(test, result, step) {
    const index = this.steps.get(step);
    if (index === undefined) return;
    const skipped = step.annotations?.some(item => item.type === 'skip');
    send('stepEnd', { id: test.id, index, duration: step.duration,
      status: skipped ? 'skipped' : step.duration < 0 ? 'interrupted' : step.error ? 'failed' : 'passed' });
  }

  onTestEnd(test, result) {
    const runDirectory = process.env.ARC_BENCH_UI_RUN_DIR;
    if (!runDirectory) return;
    const interrupted = result.status === 'interrupted';
    const expected = result.status === test.expectedStatus;
    const status = interrupted || result.status === 'skipped'
      ? result.status
      : expected ? 'passed' : 'failed';
    send('result', {
      id: test.id,
      status,
      actualStatus: result.status,
      duration: result.duration,
      errors: result.errors.map(error => (error.message ?? error.stack ?? error.value ?? '').slice(0, 8000)),
      attachments: result.attachments.filter(attachment => attachment.path).map(attachment => ({
        name: attachment.name,
        path: relative(runDirectory, attachment.path),
      })),
    });
  }

  onError(error) {
    send('error', error.message ?? error.stack ?? String(error.value));
  }
}

module.exports = WebReporter;
