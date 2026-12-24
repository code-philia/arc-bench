const net = require('node:net');
const playwright = require('playwright');
const { test } = require('@playwright/test');

const socket = net.createConnection(process.env.ARC_BENCH_UI_PIPE);
socket.on('error', () => socket.destroy());
socket.unref();

// Keep a moving background tab from alternating with the newest page.
const pages = [];
let pending = false;
function sendFrame() {
  const current = pages.at(-1);
  if (!current?.data || socket.destroyed) return;
  pending = socket.writableNeedDrain;
  if (!pending) socket.write(`${current.testId} ${current.data}\n`);
}
socket.on('drain', () => {
  if (pending) sendFrame();
});

// Only the WebUI worker installs this Playwright 1.57 lifecycle hook. Internal
// calls stay out of the user's steps, including the per-frame acknowledgements.
playwright._instrumentation?.addListener({
  runAfterCreateBrowserContext(context) {
    context.on('page', page => {
      if (!context._wrapApiCall || socket.destroyed) return;
      const internal = fn => context._wrapApiCall(fn, { internal: true });
      internal(async () => {
        const current = { testId: test.info().testId };
        pages.push(current);
        page.once('close', () => {
          const wasActive = pages.at(-1) === current;
          pages.splice(pages.indexOf(current), 1);
          if (wasActive) sendFrame();
        });
        const session = await context.newCDPSession(page);
        session.on('Page.screencastFrame', ({ data, sessionId }) => {
          if (!socket.destroyed && page.url() !== 'about:blank') {
            current.data = data;
            if (pages.at(-1) === current) sendFrame();
          }
          internal(() => session.send('Page.screencastFrameAck', { sessionId })).catch(() => {});
        });
        await session.send('Page.startScreencast', {
          format: 'jpeg', quality: 75, maxWidth: 1152, maxHeight: 720, everyNthFrame: 1,
        });
      }).catch(() => {}); // A page may close before its session attaches.
    });
  },
});
