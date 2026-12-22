# PrestaShop cart-count regression check

The original assertions use `toContainText('0')` and `toContainText('1')`.
Both accept `Cart 10` or `Cart 100`. Hidden expected digits can also make a
wrong visible count pass.

Run from the repository root with Node.js 22 or later:

```sh
npm ci
npx playwright install chromium
node curation_tool/prestashop-cart-count/check.cjs
```

The script copies four current official scenarios and their unchanged helpers
into an ignored `test-results/cart-count-*` directory. One copy uses the revised
assertions; the other restores only the old digit-substring assertions. Both
run against the same small UI fixture, with only its cart badge varied.
No generated application or model API is needed.

| Cart badge variant | Original assertions | Revised assertions |
| --- | --- | --- |
| Correct `Cart 0` / `Cart 1` | Accept | Accept |
| Correct `Cart (0)` / `Cart (1)` | Accept | Accept |
| `Cart 10` | Accept (incorrect) | Reject |
| `Cart 100` | Accept (incorrect) | Reject |
| `Cart 0.5` / `Cart 1.5` | Accept (incorrect) | Reject |
| Visible `Cart 9`, hidden expected digit | Accept (incorrect) | Reject |
| `Cart 9` | Reject | Reject |

For the decimal and hidden-text variants, the button has `aria-label="Cart"`
so the existing locator reaches it. This isolates the text assertion.

Four scenarios × seven variants × two assertion versions × three repetitions
give 168 executions. Retries are disabled. Deliberate negative controls make
the inner Playwright run report failures. The outer script exits successfully
only when every outcome matches the table and every rejection occurs at the
cart-count assertion, rather than another check or a locator error.

The output directory retains the JSON report, failure screenshots, copied
scenarios, configuration and runner log. To use an existing Chromium binary,
set `CART_COUNT_CHECK_BROWSER` to its executable path.

This checks assertion behavior on a controlled UI. It is not a full-store
regression or a measurement of leaderboard scores.
