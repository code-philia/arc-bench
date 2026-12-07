const assert = require('node:assert/strict');
const fs = require('node:fs');

module.exports = {
  app: 'keep',
  files: ['REQ-2.6.spec.ts', 'helpers.ts', 'visual.ts', 'fixtures/data.ts'],
  titles: ['REQ-2.6: Archive a note into its separate list', 'REQ-2.6: Undo archiving', 'REQ-2.6: Unarchive the selected note'],
  modes: ['correct', 'delete-on-archive', 'corrupt-archived-body', 'undo-not-saved', 'delete-other-on-unarchive', 'visible-bad-archive'],
  rejects(version, mode, title) {
    const undo = title.includes(': Undo '), unarchive = title.includes(': Unarchive ');
    return mode === 'visible-bad-archive' || version === 'fixed' && (
      ['delete-on-archive', 'corrupt-archived-body'].includes(mode) && !undo
      || mode === 'undo-not-saved' && undo
      || mode === 'delete-other-on-unarchive' && unarchive);
  },
  verifyFailure({ mode, file, line }) {
    assert.equal(file, mode === 'undo-not-saved' ? 'REQ-2.6.spec.ts' : 'helpers.ts');
    if (mode === 'visible-bad-archive' || mode === 'undo-not-saved') assert.match(line, /expect\(note.*toBeHidden/);
    else if (mode === 'corrupt-archived-body') assert.match(line, /getByText\(content/);
    else assert.match(line, /expect\(record\)\.toHaveCount\(1\)/);
  },
  extraChecks({ eventLog }) {
    const events = fs.readFileSync(eventLog, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.equal(events.length, 198);
    for (const mode of this.modes) {
      assert.equal(events.filter(event => event.mode === mode).length, mode === 'visible-bad-archive' ? 18 : 36, mode);
    }
    for (const event of events) {
      let expected = { ...event.before };
      const { id, mode, action, submitted: note } = event;
      if (action === 'archive') {
        if (mode === 'delete-on-archive') delete expected[id];
        else if (mode !== 'visible-bad-archive') expected[id] = {
          ...note, archived: true, ...(mode === 'corrupt-archived-body' ? { body: 'Lost archived content' } : {}),
        };
      } else if (action === 'undo') {
        if (mode !== 'undo-not-saved') expected[id] = { ...note, archived: false };
      } else {
        assert.equal(action, 'unarchive');
        expected[id] = { ...note, archived: false };
        if (mode === 'delete-other-on-unarchive') {
          expected = Object.fromEntries(Object.entries(expected).filter(([key, value]) => key === id || !value.archived));
        }
      }
      assert.deepEqual(event.after, expected, `Unexpected stored state after ${mode}/${action}`);
    }
    console.log('Verified all 198 server-side state transitions.');
  },
};
