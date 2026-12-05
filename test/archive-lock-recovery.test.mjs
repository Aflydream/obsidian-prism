import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { acquireProcessFileLock } from '../src/utils/process-file-lock.cjs';
import { restoreArchiveBatch } from '../sidecars/daemon/conversation-archive.mjs';

function deadPid() {
  const pid = Number(execFileSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8', windowsHide: true }));
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  return pid;
}

test('archive restore recovers a dead owner, but never steals a live or unverifiable lock', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-archive-lock-'));
  const convDir = path.join(dir, 'conv'), archiveDir = path.join(dir, 'archive');
  fs.mkdirSync(convDir); fs.mkdirSync(archiveDir);
  const lock = path.join(archiveDir, '.archive.lock');
  const restore = () => restoreArchiveBatch({ convDir, archiveDir, checkRunning: () => false });
  try {
    fs.writeFileSync(lock, JSON.stringify({ pid: deadPid(), startedAt: '2020-01-01T00:00:00Z' }));
    assert.equal(restore().code, 'NO_BATCH');
    assert.equal(fs.existsSync(lock), false);
    for (const raw of ['', '{}', '{bad', JSON.stringify({ pid: process.pid, startedAt: '2020-01-01T00:00:00Z' })]) {
      fs.writeFileSync(lock, raw);
      assert.equal(restore().code, 'ARCHIVE_LOCKED');
      assert.equal(fs.readFileSync(lock, 'utf8'), raw);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('recovery guard can recover after a crash; release does not remove a replacement lock', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-lock-generation-'));
  try {
    const lock = path.join(dir, 'test.lock');
    const raw = JSON.stringify({ pid: deadPid(), startedAt: '2020-01-01T00:00:00Z' });
    const generation = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
    fs.writeFileSync(lock, raw);
    fs.writeFileSync(`${lock}.recover-${generation}`, raw);
    const release = acquireProcessFileLock(lock);
    assert.equal(typeof release, 'function');
    assert.equal(acquireProcessFileLock(lock), null, 'Another contender must not enter');
    assert.deepEqual(fs.readdirSync(dir), ['test.lock']);
    const replacement = JSON.stringify({ pid: process.pid, token: 'other-owner' });
    fs.writeFileSync(lock, replacement);
    release();
    assert.equal(fs.readFileSync(lock, 'utf8'), replacement);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('concurrent stale-lock recovery admits exactly one writer', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-lock-race-'));
  const workers = [];
  try {
    const lock = path.join(dir, 'race.lock');
    fs.writeFileSync(lock, JSON.stringify({ pid: deadPid() }));
    const modulePath = fileURLToPath(new URL('../src/utils/process-file-lock.cjs', import.meta.url));
    for (let i = 0; i < 4; i++) {
      workers.push(new Worker(`
        const { parentPort, workerData } = require('node:worker_threads');
        const { acquireProcessFileLock } = require(workerData.modulePath);
        parentPort.once('message', () => {
          const release = acquireProcessFileLock(workerData.lock);
          parentPort.postMessage(Boolean(release));
          parentPort.once('message', () => { if (release) release(); parentPort.close(); });
        });
        parentPort.postMessage('ready');
      `, { eval: true, workerData: { lock, modulePath } }));
    }
    await Promise.all(workers.map(w => once(w, 'message')));
    const results = workers.map(w => once(w, 'message'));
    workers.forEach(w => w.postMessage('start'));
    assert.equal((await Promise.all(results)).filter(([acquired]) => acquired).length, 1);
    const exits = workers.map(w => once(w, 'exit'));
    workers.forEach(w => w.postMessage('release'));
    await Promise.all(exits);
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally {
    await Promise.all(workers.map(w => w.terminate()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
