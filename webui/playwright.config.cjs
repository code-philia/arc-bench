const path = require('node:path');
const base = require('../playwright.config.cjs');

const directory = process.env.ARC_BENCH_UI_RUN_DIR;
const reporter = [[require.resolve('./reporter.cjs')]];
if (directory) {
  reporter.push(
    ['list'],
    ['html', { outputFolder: path.join(directory, 'report'), open: 'never' }],
  );
}

module.exports = {
  ...base,
  reporter,
  outputDir: directory ? path.join(directory, 'artifacts') : base.outputDir,
};
