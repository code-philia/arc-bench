The ARC-Bench WebUI lets you browse requirements and reference images, run Playwright tests against a running application by URL, and inspect results by requirement. With Node.js 22+, run `npm ci` and `npm run setup` from the repository root, then run `cd webui`, `npm ci`, and `npm start`. Open [http://127.0.0.1:4173](http://127.0.0.1:4173).

During a run, the target panel automatically shows the current test, the latest Playwright step, and a read-only live view of Chromium. The newest page stays visible until it closes. After the run, **Preview alongside** returns to its separate, interactive session.

The WebUI worker uses Playwright 1.57's internal context hook to start a separate Chromium screencast. Frames travel through a local pipe and a server-sent event stream to a fixed canvas. Slow viewers may skip intermediate frames to stay current. Test recording and failure traces remain independent. Run `node --test webui/test/live-preview.test.cjs` from the repository root to verify the preview after a Playwright upgrade.

## Inspecting an evaluation

**Assessment overview** counts scenarios, linked tests and distinct reference images across the selected requirement and its descendants. The results line refers to the displayed run. The run scope at the bottom controls the next evaluation.

Open **Execution timeline** during or after a run. At Overview, the picker includes every test in that run, including tests without a linked requirement. Select a test to keep it in view or choose **Follow live** to resume tracking the active test in this branch. **View steps** opens the timeline for a specific linked test.

Steps appear in start order. Expand one to inspect its Playwright call, source location and snippet. The WebUI uses TypeScript to read local test and helper code. An ellipsis indicates an omitted value or code block. Snippets may require surrounding fixtures and variables. Browser setup and other calls without a matching location have no snippet. These events do not establish a one-to-one mapping to YAML steps or change how tests are scored.

New runs store per-test timelines alongside the run summary under `webui/.data/runs/`. Older runs retain their original results. Run `node --test webui/test/*.test.cjs` from the repository root to check the WebUI.
