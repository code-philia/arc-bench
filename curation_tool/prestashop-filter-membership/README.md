# PrestaShop filter membership regression

The original size, composition and brand tests check one included product,
one excluded product and a changed count label. They can accept other wrong
products or an incorrect count such as `999 products`.

From a Git checkout of this PR, with Node.js 22 or later:

```sh
npm ci
npx playwright install chromium
node curation_tool/prestashop-filter-membership/check.cjs
```

The runner reads the original three official scenarios and their helpers
from Git commit `82d4d5ada7e345e2f9346347473c8491ee50934e`, then compares them
with the working-tree files. The commit must be available locally; use a
regular, non-shallow clone. No benchmark files are changed by the runner.

| Catalog behavior after filtering | Original | Fixed |
| --- | --- | --- |
| Correct results and count | Accept | Accept |
| Correct results in reverse order, ordinary article markup | Accept | Accept |
| Replace a matching product with a nonmatching product | Accept incorrectly | Reject |
| Correct results, count label says 999 | Accept incorrectly | Reject |
| Add another nonmatching product | Accept incorrectly | Reject |
| Remove the product explicitly checked by the original test | Reject | Reject |

For Cotton, the replacement swaps the cotton detail t-shirt for the polyester
cart t-shirt while leaving White t-shirt visible. The expected lists come
from the published catalog: 8 size-M products, 2 cotton products and
7 Hummingbird products. Assertions compare names without imposing an order.

Three scenarios × six variants × two versions × three repetitions give
108 browser executions, with one worker and no retries. The script checks
both the outcome and the location of each expected failure: product presence,
complete membership or exact count. Locator errors do not count as success.

The inner Playwright run deliberately reports failed negative controls.
The outer script returns success when the entire matrix matches. Reports,
screenshots, copied inputs and the summary are saved under
`test-results/prestashop-filter-membership-*`. Use `ARC_CHECK_BROWSER` to
select an existing Chromium executable if needed.

This is a controlled catalog fixture, not a full store or a measured
leaderboard improvement.
