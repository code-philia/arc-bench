# PrestaShop monetary sign regression

The original money reader parses `-$24.00` as positive `24`. The full official
REQ-3.1 scenario therefore accepts negative sale and regular prices when the
currency marker separates the minus sign from the digits.

From a Git checkout of this PR, with Node.js 22 or later:

```sh
npm ci
npx playwright install chromium
node curation_tool/prestashop-money-sign/check.cjs
```

The runner reads the original test, helper and data files directly from Git
commit `82d4d5ada7e345e2f9346347473c8491ee50934e`, and compares them with the
working-tree files. It does not modify either version. The baseline commit
must be present in the local Git history; use a regular, non-shallow clone.

| Displayed sale price (regular price uses the same format) | Original | Fixed |
| --- | --- | --- |
| `$24.00`, `USD 24.00`, `24.00 USD`, `24.00` | Accept | Accept |
| `-$24.00`, `-USD 24.00`, `−24.00 USD`, `$- 24.00` | Accept incorrectly | Reject |
| `$-24.00` | Reject | Reject |
| `$24.00 / $99.00` | Reject | Reject |

Ten price variants × two versions × three repetitions give 60 browser
executions, with one worker and no retries. Twenty additional parser inputs
cover labels, zero, explicit signs and malformed multiple amounts. Currency
markers are replaced with spaces so `2$4` cannot become `24`.

The inner Playwright process intentionally reports failures for negative
controls. The outer script returns success only when all outcomes match the
matrix and failures occur in the money reader or its numeric assertion.

Reports, copied inputs, screenshots and the verified summary are retained in
`test-results/prestashop-money-sign-*`. An existing Chromium executable can
be selected with `ARC_CHECK_BROWSER`.

The page is a small fixture for the original product-detail scenario, not a
full store. The check demonstrates the assertion defect, not a leaderboard
score change.
