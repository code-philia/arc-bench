const path = require('node:path');

function send(type, data) {
  if (process.connected) process.send({ type, data });
}

function relative(directory, file) {
  return path.relative(directory, file).split(path.sep).join('/');
}

class WebReporter {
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
    send('start', test.id);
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
