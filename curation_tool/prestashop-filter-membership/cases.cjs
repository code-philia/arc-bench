const assert = require('node:assert/strict');

module.exports = {
  app: 'prestashop',
  files: ['REQ-2.7.spec.ts', 'REQ-2.8.spec.ts', 'REQ-2.9.spec.ts', 'helpers.ts', 'fixtures/data.ts'],
  titles: ['REQ-2.7: Filter product size', 'REQ-2.8: Filter product composition', 'REQ-2.9: Filter product brand'],
  modes: ['correct', 'correct-reordered', 'wrong-membership', 'wrong-count', 'extra-product', 'missing-witness'],
  rejects: (version, mode) => mode === 'missing-witness'
    || version === 'fixed' && ['wrong-membership', 'wrong-count', 'extra-product'].includes(mode),
  verifyFailure({ mode, title, file, line, message }) {
    if (mode === 'wrong-count' || mode === 'extra-product') {
      assert.equal(file, 'helpers.ts');
      assert.match(line, /await expect\.poll/);
      assert.match(message, /catalog result count agrees with the active filters/);
    } else {
      assert.equal(file, title.split(':')[0] + '.spec.ts');
      assert.match(line, mode === 'missing-witness' ? /expect\(card/ : /listingNames/);
    }
  },
};
