const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

module.exports = {
  app: 'prestashop',
  files: ['REQ-3.1.spec.ts', 'helpers.ts', 'fixtures/data.ts'],
  titles: ['REQ-3.1: Inspect selected product'],
  modes: ['dollar', 'usd', 'suffix', 'bare', 'negative-dollar', 'negative-usd', 'unicode-minus', 'spaced-minus', 'ascii-negative-control', 'multiple-values-control'],
  rejects: (version, mode) => ['ascii-negative-control', 'multiple-values-control'].includes(mode)
    || version === 'fixed' && ['negative-dollar', 'negative-usd', 'unicode-minus', 'spaced-minus'].includes(mode),
  verifyFailure({ mode, file, line }) {
    assert.equal(file, 'helpers.ts');
    assert.match(line, mode === 'multiple-values-control' ? /Expected one monetary amount/ : /monetaryValue.*toBeCloseTo/);
  },
  extraChecks({ work }) {
    // Exercise the same exported function with labels and invalid multi-amount strings.
    const parsers = {};
    for (const version of ['original', 'fixed']) {
      const source = fs.readFileSync(path.join(work, version, 'helpers.ts'), 'utf8');
      const start = source.indexOf('export function monetaryValue(');
      const end = source.indexOf('export async function expectMoney(', start);
      assert.ok(start >= 0 && end > start);
      const snippet = source.slice(start, end).replace('export ', '');
      const js = ts.transpileModule(snippet, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
      parsers[version] = new Function(js + '; return monetaryValue;')();
    }
    const samples = [
      ['$24.00', 24], ['USD 24.00', 24], ['24.00 USD', 24], ['24', 24],
      ['Sale price: $24.00', 24], ['Total: USD 31.00', 31], ['Discount: 5 USD', 5],
      ['+$24.00', 24], ['USD +24.00', 24], ['0.00', 0],
      ['$-24.00', -24], ['-24.00 USD', -24], ['-$24.00', -24],
      ['-USD 24.00', -24], ['USD −24.00', -24], ['$- 24.00', -24],
      ['$24.00 / $30.00', null], ['2$4', null], ['2USD4', null], ['Free', null],
    ];
    for (const [text, expected] of samples) {
      if (expected === null) {
        assert.throws(() => parsers.original(text), text);
        assert.throws(() => parsers.fixed(text), text);
      } else {
        assert.equal(parsers.fixed(text), expected, text);
        const losesSign = ['-$24.00', '-USD 24.00', 'USD −24.00', '$- 24.00'].includes(text);
        assert.equal(parsers.original(text), losesSign ? -expected : expected, text);
      }
    }
    console.log('Verified 20 additional parser inputs against both versions.');
  },
};
