#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../src/server.js';

const usage = `Usage: mdview <file.md>

Opens the markdown file, rendered, in your browser. The page reloads when
you save the file. The background server stops a few seconds after you
close the tab.

Environment:
  MDVIEW_OPENER  Command that opens the page (default: open)
                 Example: MDVIEW_OPENER="open -a Firefox"
`;

function fail(message) {
  process.stderr.write(`mdview: ${message}\n`);
  process.exit(1);
}

function findRoot(file) {
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return dir;
    if (dir === dirname(dir)) return dirname(file);
  }
}

function pageUrl(serverUrl, root, file) {
  const path = relative(root, file).split(sep).map(encodeURIComponent).join('/');
  return `${serverUrl}/${path}`;
}

function startBackgroundServer(root) {
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--serve', root], {
    detached: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return new Promise((ready, failed) => {
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
      if (!output.includes('\n')) return;
      child.stdout.destroy();
      child.unref();
      ready(output.trim());
    });
    child.on('exit', (code) => failed(new Error(`the server stopped before it started (exit code ${code})`)));
  });
}

function openInBrowser(url) {
  const [command, ...args] = (process.env.MDVIEW_OPENER || 'open').split(/\s+/);
  return new Promise((done, failed) => {
    spawn(command, [...args, url], { stdio: 'inherit' })
      .on('error', failed)
      .on('exit', (code) => (code === 0 ? done() : failed(new Error(`${command} exited with code ${code}`))));
  });
}

async function serve(root) {
  const server = await startServer({
    root,
    idleMs: Number(process.env.MDVIEW_IDLE_MS) || undefined,
    startupMs: Number(process.env.MDVIEW_STARTUP_MS) || undefined,
  });
  process.stdout.write(`${server.url}\n`);
  await server.closed;
  process.exit(0);
}

async function main(args) {
  if (args[0] === '--serve') return serve(args[1]);
  if (args[0] === '--help' || args[0] === '-h') return process.stdout.write(usage);
  if (args.length !== 1) {
    process.stderr.write(usage);
    process.exit(1);
  }

  const given = args[0];
  if (!existsSync(given)) fail(`can't find ${given}`);
  if (!statSync(given).isFile()) fail(`${given} is not a file`);

  const file = realpathSync(resolve(given));
  const root = findRoot(file);
  const serverUrl = await startBackgroundServer(root);
  await openInBrowser(pageUrl(serverUrl, root, file));
}

main(process.argv.slice(2)).catch((error) => fail(error.message));
