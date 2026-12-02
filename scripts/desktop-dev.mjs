#!/usr/bin/env node
/**
 * Hot-reload desktop development:
 *   1. start the Vite dev server (port 5173)
 *   2. wait until it answers
 *   3. launch Electron pointed at it (ASTRA_DEV_URL)
 *
 * Requires `npm install` to have completed (Electron is a devDependency).
 * For a production launch from the built bundle use `npm run desktop`.
 */
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import process from 'node:process';

const DEV_URL = process.env.ASTRA_DEV_URL || 'http://127.0.0.1:5173';
const children = new Set();

function run(command, args, options = {}) {
  const child = spawn(command, args, { stdio: 'inherit', shell: process.platform === 'win32', ...options });
  children.add(child);
  child.on('exit', () => children.delete(child));
  return child;
}

function shutdown(code = 0) {
  for (const child of children) {
    if (!child.killed) child.kill();
  }
  process.exit(code);
}

async function waitForServer(url, attempts = 60) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const response = await fetch(url, { method: 'GET' });
      if (response.ok) return true;
    } catch {
      /* not up yet */
    }
    await delay(500);
  }
  return false;
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

const vite = run('npx', ['vite', '--host', '0.0.0.0', '--port', '5173']);
vite.on('exit', (code) => shutdown(code ?? 0));

if (!(await waitForServer(DEV_URL))) {
  console.error(`[desktop:dev] Vite did not answer on ${DEV_URL}`);
  shutdown(1);
}

console.log(`[desktop:dev] Vite ready — launching AstraForge desktop shell against ${DEV_URL}`);
const electron = run('npx', ['electron', '.'], {
  env: { ...process.env, ASTRA_DEV_URL: DEV_URL },
});
electron.on('exit', (code) => shutdown(code ?? 0));
