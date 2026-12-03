import { createServer } from 'node:http';
import { createReadStream, watch } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderPage } from './render.js';

const projectDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const modulesDir = join(projectDir, 'node_modules');

const assetRoutes = [
  ['/__mdview/mermaid/', join(modulesDir, 'mermaid', 'dist')],
  ['/__mdview/elk/', join(modulesDir, '@mermaid-js', 'layout-elk', 'dist')],
  ['/__mdview/github-markdown.css', join(modulesDir, 'github-markdown-css', 'github-markdown.css')],
  ['/__mdview/', join(projectDir, 'src', 'client')],
];

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
};

const isMarkdown = (path) => ['.md', '.markdown'].includes(extname(path).toLowerCase());

function resolveInside(base, urlPath) {
  const target = resolve(base, `.${sep}${urlPath}`);
  return target === base || target.startsWith(base + sep) ? target : null;
}

function resolveRequest(root, pathname) {
  for (const [prefix, dir] of assetRoutes) {
    if (pathname === prefix && extname(dir)) return dir;
    if (pathname.startsWith(prefix) && prefix.endsWith('/')) {
      return resolveInside(dir, pathname.slice(prefix.length));
    }
  }
  return resolveInside(root, pathname);
}

async function isFile(path) {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

async function fileVersion(path) {
  try {
    const { mtimeMs, size } = await stat(path);
    return `${mtimeMs}:${size}`;
  } catch {
    return 'missing';
  }
}

function watchFile(path, onChange) {
  const name = basename(path);
  let timer;
  let lastVersion = fileVersion(path);
  const checkForChange = async () => {
    const [before, now] = await Promise.all([lastVersion, fileVersion(path)]);
    lastVersion = Promise.resolve(now);
    if (now !== before) onChange();
  };
  const watcher = watch(dirname(path), (_event, changed) => {
    if (changed !== name) return;
    clearTimeout(timer);
    timer = setTimeout(checkForChange, 50);
  });
  return () => {
    clearTimeout(timer);
    watcher.close();
  };
}

export function startServer({ root, idleMs = 5000, startupMs = 30000 }) {
  const openPages = new Set();
  let shutdownTimer = setTimeout(() => close(), startupMs);
  let resolveClosed;
  const closed = new Promise((r) => (resolveClosed = r));

  function subscribe(req, res, pagePath) {
    clearTimeout(shutdownTimer);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    });
    res.write('retry: 500\n\n');

    const stopWatching = pagePath ? watchFile(pagePath, () => res.writableEnded || res.write('data: reload\n\n')) : () => {};
    const page = { res, stopWatching };
    openPages.add(page);

    req.on('close', () => {
      stopWatching();
      openPages.delete(page);
      if (openPages.size === 0 && !closing) {
        clearTimeout(shutdownTimer);
        shutdownTimer = setTimeout(() => close(), idleMs);
      }
    });
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return notFound(res);
    }

    if (pathname === '/__mdview/events') {
      const requested = url.searchParams.get('path') ?? '';
      const pagePath = resolveInside(root, requested);
      return subscribe(req, res, pagePath && (await isFile(pagePath)) ? pagePath : null);
    }

    const filePath = resolveRequest(root, pathname);
    if (!filePath || !(await isFile(filePath))) return notFound(res);

    if (isMarkdown(filePath) && !pathname.startsWith('/__mdview/')) {
      const markdown = await readFile(filePath, 'utf8');
      res.writeHead(200, { 'Content-Type': contentTypes['.html'], 'Cache-Control': 'no-store' });
      return res.end(renderPage({ markdown, title: basename(filePath) }));
    }

    res.writeHead(200, {
      'Content-Type': contentTypes[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    createReadStream(filePath).pipe(res);
  }

  function notFound(res) {
    res.writeHead(404, { 'Content-Type': contentTypes['.txt'] });
    res.end('Not found\n');
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': contentTypes['.txt'] });
      res.end(`${error.message}\n`);
    });
  });

  let closing;
  function close() {
    closing ??= new Promise((done) => {
      clearTimeout(shutdownTimer);
      for (const page of openPages) {
        page.stopWatching();
        page.res.end();
      }
      openPages.clear();
      server.close(() => {
        resolveClosed();
        done();
      });
      server.closeAllConnections();
    });
    return closing;
  }

  return new Promise((ready, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      ready({ url: `http://127.0.0.1:${port}`, port, close, closed });
    });
  });
}
