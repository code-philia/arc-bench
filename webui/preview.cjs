const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { randomUUID } = require('node:crypto');

// The worker writes one Chromium JPEG per line to a private local pipe. Keep
// images out of the persisted run, Playwright logs and reporter IPC channel.
class Preview {
  clients = new Map();
  state = {};
  frame = '';

  constructor() {
    const name = `arc-preview-${randomUUID()}`;
    this.pipe = process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : path.join(os.tmpdir(), name);
    this.server = net.createServer(socket => {
      socket.on('error', () => socket.destroy());
      const lines = readline.createInterface({ input: socket });
      lines.on('error', () => socket.destroy());
      lines.on('line', line => {
        const split = line.indexOf(' ');
        if (split < 1 || line.slice(0, split) !== this.state.testId) return;
        this.frame = line.slice(split + 1);
        this.publish(true);
      });
    });
    this.server.on('error', () => {
      this.state.unavailable = true;
      this.publish();
    });
    this.server.listen(this.pipe);
  }

  begin(testId) {
    this.state.testId = testId;
    this.state.step = '';
    this.frame = '';
    this.publish();
  }

  publish(withFrame = false) {
    for (const send of this.clients.values()) send(withFrame);
  }

  subscribe(response) {
    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' });
    // Coalesce updates for slow readers. Always send the final frame on drain.
    let pending = false;
    const send = withFrame => {
      if (response.writableNeedDrain) {
        pending = true;
        return;
      }
      const data = JSON.stringify({ ...this.state, frame: withFrame || pending ? this.frame : undefined });
      pending = false;
      response.write(`data: ${data}\n\n`);
    };
    response.on('drain', () => {
      if (pending) send(true);
    });
    response.on('close', () => this.clients.delete(response));
    this.clients.set(response, send);
    send(true);
  }

  close() {
    this.server.close();
    for (const response of this.clients.keys()) response.end();
    this.clients.clear();
  }
}

module.exports = Preview;
