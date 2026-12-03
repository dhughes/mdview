import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'mdview.js');

let dir;
let openerLog;
let opener;

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), 'mdview-cli-')));
  openerLog = join(dir, 'opened.txt');
  opener = join(dir, 'fake-open.mjs');
  await writeFile(opener, `import { appendFileSync } from 'node:fs';\nappendFileSync(${JSON.stringify(openerLog)}, process.argv[2] + '\\n');\n`);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function run(args, { cwd = dir } = {}) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [cli, ...args],
      {
        cwd,
        env: { ...process.env, MDVIEW_OPENER: `${process.execPath} ${opener}`, MDVIEW_STARTUP_MS: '3000', MDVIEW_IDLE_MS: '200' },
      },
      (error, stdout, stderr) => resolve({ code: error?.code ?? 0, stdout, stderr }),
    );
  });
}

const openedUrls = async () => (await readFile(openerLog, 'utf8')).trim().split('\n');

async function stopServer(url) {
  const events = new AbortController();
  const res = await fetch(new URL('/__mdview/events', url), { signal: events.signal });
  await res.body.getReader().read();
  events.abort();
}

test('opens the rendered file in the browser and returns right away', async () => {
  await writeFile(join(dir, 'notes.md'), '# From the CLI');
  const result = await run(['notes.md']);
  assert.equal(result.code, 0, result.stderr);

  const [url] = await openedUrls();
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/notes\.md$/);
  const html = await (await fetch(url)).text();
  assert.match(html, /From the CLI/);
  await stopServer(url);
});

test('serves from the git repository root so links to sibling folders work', async () => {
  await mkdir(join(dir, '.git'));
  await mkdir(join(dir, 'docs', 'findings'), { recursive: true });
  await mkdir(join(dir, 'images'));
  await writeFile(join(dir, 'docs', 'findings', '1A.md'), '![x](../../images/x.png)');
  await writeFile(join(dir, 'images', 'x.png'), 'IMG');

  const result = await run(['findings/1A.md'], { cwd: join(dir, 'docs') });
  assert.equal(result.code, 0, result.stderr);

  const [url] = await openedUrls();
  assert.match(url, /\/docs\/findings\/1A\.md$/);
  assert.equal(await (await fetch(new URL('../../images/x.png', url))).text(), 'IMG');
  await stopServer(url);
});

test('encodes file names with spaces in the opened address', async () => {
  await writeFile(join(dir, 'my notes.md'), '# Spaced');
  const result = await run(['my notes.md']);
  assert.equal(result.code, 0, result.stderr);

  const [url] = await openedUrls();
  assert.match(url, /\/my%20notes\.md$/);
  assert.match(await (await fetch(url)).text(), /Spaced/);
  await stopServer(url);
});

test('fails with a clear message when the file does not exist', async () => {
  const result = await run(['missing.md']);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /mdview: can't find missing\.md/);
});

test('fails with a clear message when given a folder', async () => {
  const result = await run(['.']);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /is not a file/);
});

test('prints usage when no file is given', async () => {
  const result = await run([]);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /Usage: mdview <file\.md>/);
});

test('prints usage and succeeds with --help', async () => {
  const result = await run(['--help']);
  assert.equal(result.code, 0);
  assert.match(result.stdout, /Usage: mdview <file\.md>/);
});
