'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');

function readLock(file) {
  const st = fs.lstatSync(file);
  if (st.isSymbolicLink() || !st.isFile() || st.size > 4096) return null;
  const raw = fs.readFileSync(file, 'utf8');
  try {
    const owner = JSON.parse(raw);
    return Number.isSafeInteger(owner.pid) && owner.pid > 0 ? { raw, owner } : null;
  } catch { return null; }
}

function ownerExited(pid, isOwnerAlive) {
  if (typeof isOwnerAlive === 'function') return !isOwnerAlive(pid);
  try { process.kill(pid, 0); return false; }
  catch (err) { return err.code === 'ESRCH'; }
}

// Publish complete metadata atomically: a crash cannot leave an empty lock file.
function publish(file) {
  const token = crypto.randomBytes(16).toString('hex');
  const raw = JSON.stringify({ pid: process.pid, token, startedAt: new Date().toISOString() });
  const pending = `${file}.${token}.tmp`;
  let created = false;
  let fd = null;
  try {
    fd = fs.openSync(pending, 'wx', 0o600);
    created = true;
    fs.writeFileSync(fd, raw, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd); fd = null;
    fs.linkSync(pending, file);
  } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch {} }
    if (created) { try { fs.unlinkSync(pending); } catch {} }
  }
  return () => {
    try { if (readLock(file)?.raw === raw) fs.unlinkSync(file); } catch {}
  };
}

// Caller must validate the parent directory. Unknown/live owners remain locked.
// Recovery is serialized per stale generation, not by an age-based global guard.
// If a recovering process crashes, its guard can itself be recovered safely.
function acquireProcessFileLock(file, depth = 0, opts = null) {
  const isOwnerAlive = typeof opts?.isOwnerAlive === 'function' ? opts.isOwnerAlive : null;
  try { return publish(file); }
  catch (err) { if (err.code !== 'EEXIST') throw err; }
  let existing;
  try { existing = readLock(file); } catch { return null; }
  if (!existing || !ownerExited(existing.owner.pid, isOwnerAlive) || depth >= 4) return null;
  const generation = crypto.createHash('sha256').update(existing.raw).digest('hex').slice(0, 16);
  const releaseRecovery = acquireProcessFileLock(`${file}.recover-${generation}`, depth + 1, opts);
  if (!releaseRecovery) return null;
  try {
    const current = readLock(file);
    if (!current || current.raw !== existing.raw || !ownerExited(current.owner.pid, isOwnerAlive)) return null;
    fs.unlinkSync(file);
    try { return publish(file); }
    catch (err) { if (err.code === 'EEXIST') return null; throw err; }
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  } finally { releaseRecovery(); }
}

module.exports = { acquireProcessFileLock };
