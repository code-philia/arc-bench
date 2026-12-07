# Keep archive persistence regression

REQ-2.6 requires archive transitions to preserve the selected note and remain
observable after reload. The original tests inspect some results only before
reload. A stale client-side view can hide lost or corrupted stored notes.

From a Git checkout of this PR, with Node.js 22 or later:

```sh
npm ci
npx playwright install chromium
node curation_tool/keep-archive-persistence/check.cjs
```

The runner compares the complete three official scenarios and unchanged
helpers from Git commit `82d4d5ada7e345e2f9346347473c8491ee50934e` with the
working-tree version. The baseline must be in the local Git history; use
a regular, non-shallow clone. It does not change the benchmark files.

The fixture stores notes on a local HTTP server, isolated by browser session.
Navigation initially uses the client-side copy. Reload reads the server copy.
Fault modes change only the stored transition, leaving the initial UI intact.

| Stored behavior | Original scenarios | Fixed scenarios |
| --- | --- | --- |
| Correct archive, Undo and Unarchive | Accept | Accept |
| Archive deletes the note | Accept incorrectly | Archive/Unarchive reject |
| Archive corrupts the saved body | Accept incorrectly | Archive/Unarchive reject |
| Undo changes the UI but is not saved | Accept incorrectly | Undo rejects |
| Unarchive also deletes the other archived note | Accept incorrectly | Unarchive rejects |
| Archive visibly leaves the note active | Reject | Reject |

Undo restores the submitted original note in the delete/corrupt modes, so
the Undo scenario should still pass there. Likewise, faults affecting only
Undo or Unarchive do not change the other scenarios.

Three scenarios × six variants × two versions × three repetitions give
108 browser executions, with one worker and no retries. The script verifies
the outcome and assertion location, plus all 198 stored-state transition
records. Normal behavior must pass both versions.

Expected negative controls make the inner Playwright process report failures.
The outer script succeeds only after verifying the whole matrix and server
events. Reports, screenshots, copied inputs, the summary and
`server-events.jsonl` are retained in `test-results/keep-archive-persistence-*`.
Set `ARC_CHECK_BROWSER` to use an existing Chromium executable if needed.

This fixture isolates missing persistence checks. It is not a full Keep
reference application or a measured leaderboard score change.
