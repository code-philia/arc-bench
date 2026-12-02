// Minimal persistent workspace for the three official Keep archive scenarios.
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { randomUUID } = require('node:crypto');
module.exports = ({ eventLog }) => {
const sessions = new Map();
return http.createServer(async (req, res) => {
  const route = new URL(req.url, 'http://localhost').pathname;
  if (route === '/app.js') {
    res.setHeader('Content-Type', 'application/javascript'); res.end(fs.readFileSync(path.join(__dirname, 'fixture-app.js'))); return;
  }
  let session = (req.headers.cookie || '').match(/audit_session=([^;]+)/)?.[1];
  if (!session || !sessions.has(session)) {
    session = randomUUID(); sessions.set(session, {});
    res.setHeader('Set-Cookie', `audit_session=${session}; Path=/; HttpOnly; SameSite=Lax`);
  }
  const data = sessions.get(session), mode = req.headers['x-audit-mode'] || 'correct';
  if (route === '/action') {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const { action, id, note } = JSON.parse(raw), before = structuredClone(data);
    let key = id;
    if (action === 'create') { key = randomUUID(); data[key] = { ...note, archived: false }; }
    if (action === 'archive') {
      if (mode === 'delete-on-archive') delete data[id];
      else if (mode !== 'visible-bad-archive') data[id] = { ...note, archived: true, ...(mode === 'corrupt-archived-body' ? { body: 'Lost archived content' } : {}) };
    }
    if (action === 'undo' && mode !== 'undo-not-saved') data[id] = { ...note, archived: false };
    if (action === 'unarchive') {
      data[id] = { ...note, archived: false };
      if (mode === 'delete-other-on-unarchive') for (const key of Object.keys(data)) if (key !== id && data[key].archived) delete data[key];
    }
    if (action !== 'create') fs.appendFileSync(eventLog, JSON.stringify({ session, mode, action, id, submitted: note, before, after: data }) + '\n');
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ id: key })); return;
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Keep archive audit</title>
    <style>body{font:16px sans-serif;margin:24px}button,input,textarea{margin:5px;padding:5px}article{border:1px solid #aaa;padding:10px;margin:8px}label{display:block}</style>
    <nav aria-label="Sidebar"><button onclick="navigate('notes')">Notes</button><button>Reminders</button><button>Edit Labels</button><button onclick="navigate('archived')">Archived</button><button>Trash</button></nav>
    <button onclick="editor()">Take a note</button><main id="main"></main><div id="overlay"></div><div id="notice"></div>
    <script>window.initial=${JSON.stringify({ route, mode, data })}</script><script src="/app.js"></script></html>`);
});
};
