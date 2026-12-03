import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, rename, realpath, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { startServer } from '../src/server.js';

let root;
let server;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'mdview-test-')));
  await mkdir(join(root, 'docs'));
  await writeFile(join(root, 'docs', 'notes.md'), '# Notes\n\n![map](img/map.png)\n');
  await mkdir(join(root, 'docs', 'img'));
  await writeFile(join(root, 'docs', 'img', 'map.png'), 'PNGDATA');
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  await rm(root, { recursive: true, force: true });
});

const start = (options = {}) =>
  startServer({ root, idleMs: 100, startupMs: 5000, ...options }).then((s) => (server = s));

function rawGet(url, path) {
  const { port } = new URL(url);
  return new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path }, (res) => {
      res.resume();
      resolve(res.statusCode);
    })
      .on('error', reject)
      .end();
  });
}

function openEvents(url, path) {
  const controller = new AbortController();
  const events = [];
  const waiters = [];
  const ready = fetch(`${url}/__mdview/events?path=${encodeURIComponent(path)}`, {
    signal: controller.signal,
  }).then(async (res) => {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) return;
          for (const match of decoder.decode(value).matchAll(/^data: (.*)$/gm)) {
            events.push(match[1]);
            waiters.splice(0).forEach((wake) => wake());
          }
        }
      } catch {}
    })();
    return res;
  });
  const next = (timeoutMs = 5000) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no event arrived')), timeoutMs);
      const check = () => {
        if (events.length) {
          clearTimeout(timer);
          resolve(events.shift());
        } else {
          waiters.push(check);
        }
      };
      check();
    });
  return { ready, next, close: () => controller.abort() };
}

const isClosed = (s, withinMs) =>
  Promise.race([
    s.closed.then(() => true),
    new Promise((resolve) => setTimeout(() => resolve(false), withinMs)),
  ]);

test('serves a markdown file as a rendered page titled with its file name', async () => {
  await start();
  const res = await fetch(`${server.url}/docs/notes.md`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  const html = await res.text();
  assert.match(html, /<h1 id="notes">Notes<\/h1>/);
  assert.match(html, /<title>notes\.md<\/title>/);
});

test('follows relative links from one markdown page to another', async () => {
  await mkdir(join(root, 'docs', 'findings'));
  await writeFile(join(root, 'docs', 'index.md'), '[First finding](findings/1A.md#summary)');
  await writeFile(join(root, 'docs', 'findings', '1A.md'), '## Summary\n\nLinked page');
  await start();

  const index = await (await fetch(`${server.url}/docs/index.md`)).text();
  const href = index.match(/<a href="([^"]+)"/)[1];
  const linked = await fetch(new URL(href, `${server.url}/docs/index.md`));
  assert.equal(linked.status, 200);
  const html = await linked.text();
  assert.match(html, /<title>1A\.md<\/title>/);
  assert.match(html, /<h2 id="summary">Summary<\/h2>/);
});

test('serves images and other files next to the markdown', async () => {
  await start();
  const res = await fetch(`${server.url}/docs/img/map.png`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.equal(await res.text(), 'PNGDATA');
});

test('serves file names that contain spaces', async () => {
  await writeFile(join(root, 'docs', 'my notes.md'), '# Spaced');
  await start();
  const res = await fetch(`${server.url}/docs/my%20notes.md`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Spaced/);
});

test('returns 404 for missing files', async () => {
  await start();
  assert.equal((await fetch(`${server.url}/docs/nope.md`)).status, 404);
});

test('returns 404 for folders', async () => {
  await start();
  assert.equal((await fetch(`${server.url}/docs`)).status, 404);
});

test('refuses to serve files outside the root folder', async () => {
  await writeFile(join(root, '..', `${root.split('/').pop()}-secret.txt`), 'SECRET');
  await start({ root: join(root, 'docs') });
  const status = await rawGet(server.url, `/..%2F${root.split('/').pop()}-secret.txt`);
  assert.equal(status, 404);
  assert.equal(await rawGet(server.url, '/../../etc/passwd'), 404);
  await rm(join(root, '..', `${root.split('/').pop()}-secret.txt`));
});

test('serves its own page assets and the offline diagram libraries', async () => {
  await start();
  for (const [path, type] of [
    ['/__mdview/client.js', /javascript/],
    ['/__mdview/page.css', /text\/css/],
    ['/__mdview/github-markdown.css', /text\/css/],
    ['/__mdview/mermaid/mermaid.esm.min.mjs', /javascript/],
    ['/__mdview/elk/mermaid-layout-elk.esm.min.mjs', /javascript/],
  ]) {
    const res = await fetch(`${server.url}${path}`);
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get('content-type'), type, path);
    await res.arrayBuffer();
  }
});

test('tells the open page to reload when its markdown file is saved', async () => {
  await start();
  const events = openEvents(server.url, '/docs/notes.md');
  await events.ready;
  await writeFile(join(root, 'docs', 'notes.md'), '# Changed');
  assert.equal(await events.next(), 'reload');
  events.close();
});

test('reloads when an editor saves by replacing the file', async () => {
  await start();
  const events = openEvents(server.url, '/docs/notes.md');
  await events.ready;
  await writeFile(join(root, 'docs', 'notes.md.tmp'), '# Swapped');
  await rename(join(root, 'docs', 'notes.md.tmp'), join(root, 'docs', 'notes.md'));
  assert.equal(await events.next(), 'reload');
  events.close();
});

test('reloads when a save keeps the file the same size', async () => {
  await writeFile(join(root, 'docs', 'notes.md'), '# Notes');
  await start();
  const events = openEvents(server.url, '/docs/notes.md');
  await events.ready;
  await writeFile(join(root, 'docs', 'notes.md'), '# Nopes');
  assert.equal(await events.next(), 'reload');
  events.close();
});

test('does not reload the page when a different file changes', async () => {
  await start();
  const events = openEvents(server.url, '/docs/notes.md');
  await events.ready;
  await writeFile(join(root, 'docs', 'other.md'), '# Other');
  await assert.rejects(events.next(1000), /no event arrived/);
  events.close();
});

test('does not reload when the file system reports a change but the file is the same', async () => {
  await start();
  const file = join(root, 'docs', 'notes.md');
  const events = openEvents(server.url, '/docs/notes.md');
  await events.ready;
  await chmod(file, 0o644);
  await assert.rejects(events.next(1000), /no event arrived/);
  events.close();
});

function manualClock() {
  const pending = new Map();
  const listeners = new Set();
  let nextId = 1;
  return {
    setTimeout(callback, ms) {
      const id = nextId++;
      pending.set(id, { callback, ms });
      listeners.forEach((listener) => listener());
      return id;
    },
    clearTimeout(id) {
      pending.delete(id);
    },
    scheduled: () => [...pending.values()].map(({ ms }) => ms),
    fireAll() {
      const due = [...pending.values()];
      pending.clear();
      due.forEach(({ callback }) => callback());
    },
    waitUntilScheduled(ms) {
      return new Promise((resolve, reject) => {
        const timer = globalThis.setTimeout(() => reject(new Error(`nothing was scheduled for ${ms}ms`)), 5000);
        const check = () => {
          if (!this.scheduled().includes(ms)) return;
          globalThis.clearTimeout(timer);
          listeners.delete(check);
          resolve();
        };
        listeners.add(check);
        check();
      });
    },
  };
}

test('stays running while a page is open', async () => {
  const clock = manualClock();
  await start({ timers: clock });
  const events = openEvents(server.url, '/docs/notes.md');
  await events.ready;
  assert.deepEqual(clock.scheduled(), []);
  clock.fireAll();
  assert.equal(await isClosed(server, 200), false);
  events.close();
});

test('shuts down after the last page closes', async () => {
  const clock = manualClock();
  await start({ timers: clock, idleMs: 4321 });
  const events = openEvents(server.url, '/docs/notes.md');
  await events.ready;
  events.close();
  await clock.waitUntilScheduled(4321);
  clock.fireAll();
  assert.equal(await isClosed(server, 5000), true);
});

test('keeps running if the page reconnects quickly, as it does on reload', async () => {
  const clock = manualClock();
  await start({ timers: clock, idleMs: 4321 });
  const first = openEvents(server.url, '/docs/notes.md');
  await first.ready;
  first.close();
  await clock.waitUntilScheduled(4321);
  const second = openEvents(server.url, '/docs/notes.md');
  await second.ready;
  assert.deepEqual(clock.scheduled(), []);
  clock.fireAll();
  assert.equal(await isClosed(server, 200), false);
  second.close();
});

test('shuts down if no page ever connects', async () => {
  const clock = manualClock();
  await start({ timers: clock, startupMs: 1234 });
  assert.deepEqual(clock.scheduled(), [1234]);
  clock.fireAll();
  assert.equal(await isClosed(server, 5000), true);
});
