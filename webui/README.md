# ARC-Bench WebUI

Browse application requirements and reference images, then run the benchmark
against an implementation you have already started. The workbench shows which
scenarios passed and links failures to their Playwright evidence.

## Start the workbench

Requires Node.js 22+, the root project's npm dependencies, and Playwright
Chromium. For a fresh checkout, install the benchmark dependencies from the
repository root with `npm ci` and `npm run setup`.

From the repository root, run:

```sh
cd webui
npm ci
npm start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). If the port is busy, set
`ARC_BENCH_UI_PORT` to an available port before starting the server.

1. Choose an application and open a requirement.
2. Start your implementation with the data specified by the requirement package.
   Enter its HTTP(S) URL in **Target application**. Use **Open in new tab** for
   interactive browsing or **Preview alongside** for a side-by-side view.
3. In **Run scope**, choose the entire application or the selected requirement
   and its descendants. Click **Run tests**.
4. Click **View first failure** to open the relevant requirement. A test's
   **Test report** link opens the Playwright report at that test, where you can
   open its trace. Choose **Past runs** to reopen an earlier evaluation.

The preview is sandboxed and subject to the target site's framing policies. The
new-tab link remains available, and Playwright uses a separate browser session.
Use a disposable instance of your implementation with the benchmark seed data.
Tests can create and edit data through the application.

## How it fits into the repository

- `catalog.cjs` discovers applications from `arc-bench/*/requirements/` and
  loads their YAML and reference images. It links tests to requirements by
  identifier and to scenarios when their titles match uniquely.
- `runs.cjs` lists and launches tests using the root project's Playwright
  installation. The UI config imports the root config and sets per-run output
  paths and reporters.
- `server.cjs` serves the browser interface and evaluation endpoints on
  loopback. The browser uses the static files in `public/`.

Restart the UI server after editing benchmark requirements or tests to refresh
its catalog. The UI saves reports, failure evidence, and run summaries locally
in `webui/.data/runs/`.
