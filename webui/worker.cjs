// Send a JavaScript interrupt so Playwright can close its workers and write the
// report on Windows as well as on platforms with POSIX signals.
function interrupt() {
  if (process.listenerCount('SIGINT')) process.emit('SIGINT');
  else process.exit(130);
}

process.on('message', message => {
  if (message === 'stop') interrupt();
});
process.on('disconnect', interrupt);

require('@playwright/test/cli');
