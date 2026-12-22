# Stack Overflow tests

The public question index has the exact accessible name `Question feed`, as
specified in REQ-1.1. This applies to anonymous and authenticated views, including
the homepage after login. For example: `<section aria-label="Question feed">`.

REQ-5.4 defaults to `ARC_BENCH_COMMENT_CLOCK=auto`. It first advances Playwright's
browser business time past the five-minute deadline, reloads, and verifies that
the saved comment remains readable. If editing is still available, it waits the
remaining real publication window and reloads again before asserting expiry.
This supports both browser-owned and server-owned deadlines without changing
the application's duration or skipping the expiry assertion. Browser-owned
deadlines take the fast path; server-owned deadlines can require a real wait.

`ARC_BENCH_COMMENT_CLOCK=realtime` always uses elapsed real time.
`ARC_BENCH_COMMENT_CLOCK=browser` explicitly requires the browser override to be
effective and disables the automatic fallback. Browser clock mode does not
advance a server clock. Real-time waits add only their remaining duration to the
test timeout budget. Invalid mode names fail rather than silently changing mode.

Compatibility helpers accept native labelled `time` elements, conventional post
articles containing direct body paragraphs, comment help text, reputation rows
with independently positioned reasons and signed changes, and truncated answer
activity excerpts. Parent identity, local record boundaries, exact scores, extra
comment counts and saved-content checks remain enforced.

Run the focused positive/negative compatibility checks from the benchmark root:

```text
npm run check:stackoverflow
```

These checks live under `curation_tool/stackoverflow-compatibility`, outside the
52 spec files and 66 application scenarios.
