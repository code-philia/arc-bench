const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { readCatalog } = require('./catalog.cjs');
const runs = require('./runs.cjs');

const { apps, errors } = readCatalog();
const publicDirectory = path.join(__dirname, 'public');
const host = '127.0.0.1';
const port = Number(process.env.ARC_BENCH_UI_PORT ?? '4173');
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.zip': 'application/zip',
};
const imageTypes = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);
const mediaTypes = new Set([...imageTypes, '.mp4', '.webm']);

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

function error(response, status, message) {
  return json(response, status, { error: message });
}

function inside(directory, filename) {
  const relative = path.relative(directory, filename);
  return relative !== '' && !relative.startsWith(`..${path.sep}`) &&
    relative !== '..' && !path.isAbsolute(relative);
}

async function file(response, directory, segments, mode) {
  if (!segments.length || segments.some(segment => !segment || /[/\\:\x00]/.test(segment) || segment === '..')) {
    return error(response, 404, 'File not found.');
  }
  try {
    const root = await fs.promises.realpath(directory);
    const filename = await fs.promises.realpath(path.join(root, ...segments));
    const info = await fs.promises.stat(filename);
    const extension = path.extname(filename).toLowerCase();
    if (!inside(root, filename) || !info.isFile() || (mode === 'image' && !imageTypes.has(extension))) {
      return error(response, 404, 'File not found.');
    }
    let contentType = types[extension] ?? 'application/octet-stream';
    if (mode === 'source') contentType = 'text/plain; charset=utf-8';
    if ((mode === 'artifact' || (mode === 'report' && segments[0] === 'data')) && !mediaTypes.has(extension)) {
      contentType = 'application/octet-stream';
      response.setHeader('Content-Disposition', 'attachment');
    }
    if (mode === 'public') {
      response.setHeader('Content-Security-Policy',
        "default-src 'self'; frame-src http: https:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    }
    response.writeHead(200, { 'Content-Type': contentType, 'Content-Length': info.size });
    const stream = fs.createReadStream(filename);
    stream.on('error', reason => response.destroy(reason));
    response.on('close', () => stream.destroy());
    stream.pipe(response);
  } catch (reason) {
    if (['ENOENT', 'ENOTDIR'].includes(reason.code)) return error(response, 404, 'File not found.');
    throw reason;
  }
}

async function body(request) {
  let text = '';
  for await (const chunk of request) {
    text += chunk;
    if (text.length > 8192) throw new Error('Request is too large.');
  }
  return JSON.parse(text);
}

function targetUrl(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Enter an HTTP(S) application URL without embedded credentials.');
  }
  return url.href;
}

async function route(request, response) {
  const authority = `${host}:${server.address().port}`;
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  if (request.headers.host !== authority) return error(response, 403, 'Use the local URL printed at startup.');
  if (request.method === 'POST' && (request.headers.origin !== `http://${authority}` ||
      request.headers['content-type'] !== 'application/json')) {
    return error(response, 403, 'Run requests must come from the local WebUI.');
  }

  const url = new URL(request.url, `http://${authority}`);
  const parts = url.pathname.slice(1).split('/').map(decodeURIComponent);
  if (request.method === 'GET') {
    if (url.pathname === '/api/apps') {
      return json(response, 200, { apps: [...apps.values()].map(app => app.summary), errors });
    }
    if (parts[0] === 'api' && parts[1] === 'apps' && parts.length <= 4) {
      const app = apps.get(parts[2]);
      if (!app) return error(response, 404, 'Application not found.');
      if (parts[3] === 'tests') return json(response, 200, await runs.collect(app));
      if (parts[3] === 'runs') return json(response, 200, runs.history(app.summary.id));
      if (parts.length === 3) return json(response, 200, {
        ...app.summary, root: app.root, images: Object.fromEntries(app.images),
      });
    }
    if (parts[0] === 'api' && parts[1] === 'runs' && parts.length === 4 && parts[3] === 'steps') {
      const steps = runs.readSteps(parts[2], url.searchParams.get('test'));
      return steps ? json(response, 200, steps) : error(response, 404, 'Test not found.');
    }
    if (parts[0] === 'api' && parts[1] === 'runs' && parts.length === 4 && parts[3] === 'preview') {
      const preview = runs.readPreview(parts[2]);
      if (!preview) return response.writeHead(204).end();
      return preview.subscribe(response);
    }
    if (parts[0] === 'api' && parts[1] === 'runs' && parts.length === 3) {
      const run = runs.readRun(parts[2]);
      return run ? json(response, 200, run) : error(response, 404, 'Run not found.');
    }
    const [kind, id, ...segments] = parts;
    if (kind === 'reference' && apps.has(id)) {
      return file(response, apps.get(id).referenceDirectory, segments, 'image');
    }
    if (kind === 'source' && apps.has(id) && /\.spec\.[cm]?[jt]sx?$/.test(segments.at(-1) ?? '')) {
      return file(response, apps.get(id).testDirectory, segments, 'source');
    }
    if (kind === 'runs' && runs.runDirectory(id)) {
      const [folder, ...assets] = segments;
      if (folder === 'report') {
        const filename = assets.length && assets[0] ? assets : ['index.html'];
        return file(response, path.join(runs.runDirectory(id), folder), filename, 'report');
      }
      if (folder === 'artifacts') {
        return file(response, path.join(runs.runDirectory(id), folder), assets, 'artifact');
      }
    }
    if (['/', '/app.js', '/styles.css'].includes(url.pathname)) {
      return file(response, publicDirectory, url.pathname === '/' ? ['index.html'] : parts, 'public');
    }
  }

  if (request.method === 'POST' && url.pathname === '/api/reset-demo') {
    if (!runs.archiveHistory()) return error(response, 409, 'Finish or stop the active run before resetting.');
    return json(response, 200, { ok: true });
  }
  if (request.method === 'POST' && url.pathname === '/api/runs') {
    let input;
    let target;
    try {
      input = await body(request);
      target = targetUrl(input.target);
    } catch {
      return error(response, 400, 'Enter an HTTP(S) application URL without embedded credentials.');
    }
    const app = apps.get(input.appId);
    const requirement = input.requirementId ?? null;
    if (!app || (requirement && !app.nodes.has(requirement))) {
      return error(response, 400, 'Select a valid application and test scope.');
    }
    const tests = await runs.collect(app);
    if (!tests.length) return error(response, 400, 'No Playwright tests were found for this application.');
    const run = runs.start(app, target, requirement, tests);
    return run ? json(response, 201, run) : error(response, 409, 'Another evaluation is running.');
  }
  if (request.method === 'POST' && parts[0] === 'api' && parts[1] === 'runs' &&
      parts[3] === 'stop' && parts.length === 4) {
    if (!runs.cancel(parts[2])) return error(response, 409, 'This run is no longer active.');
    return json(response, 200, runs.readRun(parts[2]));
  }
  return error(response, 404, 'Page not found.');
}

const server = http.createServer((request, response) => {
  route(request, response).catch(reason => {
    if (response.headersSent) response.destroy(reason);
    else error(response, 500, reason.message);
  });
});

server.on('error', reason => {
  console.error(`Unable to start ARC-Bench WebUI: ${reason.message}`);
  process.exitCode = 1;
});
server.listen(port, host, () => {
  console.log(`ARC-Bench WebUI is available at http://${host}:${server.address().port}`);
});
