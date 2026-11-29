import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const cdp = require('../cdp.js');

function makeHandoff(expression, mode, { heldMs, released = false }) {
  const timers = new Map();
  const listeners = new Map();
  const opens = [];
  let now = 10000;
  let nextId = 0;
  const trigger = {};
  const inst = {
    __prismCodeHash: JSON.parse(expression.match(/const targetHash = (.*);/)[1]),
    __prismPickerMode: mode,
    getStatus: () => ({ status: 'active', mode: 'on' }),
    open: (el) => opens.push(el),
  };
  const sandbox = {
    Date: { now: () => now },
    setTimeout(fn, delay) { const id = ++nextId; timers.set(id, { fn, at: now + delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
    document: {
      documentElement: { getAttribute: () => '1' },
      getElementById: () => null,
      addEventListener(type, fn) { listeners.set(type, fn); },
      removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type); },
    },
    __agPrismPeriodicPicker: inst,
    __agPeriodicPendingOpen: {
      trigger, autoOpen: true, pointerDownAt: now - heldMs,
      ...(released ? { releasedAt: now } : {}),
    },
  };
  sandbox.window = sandbox;
  assert.equal(vm.runInNewContext(expression, sandbox).reused, true);
  return {
    opens, timers, listeners, trigger,
    advance(ms) {
      now += ms;
      for (const [id, timer] of timers) {
        if (timer.at <= now) { timers.delete(id); timer.fn(); }
      }
    },
    release() { listeners.get('pointerup')?.(); },
  };
}

for (const mode of ['standard', 'keyboard3d']) {
  test(`compiled ${mode} handoff keeps released taps below 420ms out of the picker`, () => {
    const expression = cdp.buildPeriodicPickerExpression({ ...cdp.DEFAULT_CONFIG, periodicModelPicker: mode });
    for (const heldMs of [300, 419, 420]) {
      const env = makeHandoff(expression, mode, { heldMs, released: true });
      assert.equal(env.opens.length, heldMs >= 420 ? 1 : 0);
      assert.equal(env.timers.size, 0);
      assert.equal(env.listeners.size, 0);
    }
  });

  test(`compiled ${mode} handoff waits for 420ms and cancels on release`, () => {
    const expression = cdp.buildPeriodicPickerExpression({ ...cdp.DEFAULT_CONFIG, periodicModelPicker: mode });
    const env = makeHandoff(expression, mode, { heldMs: 300 });
    env.advance(119);
    assert.equal(env.opens.length, 0);
    env.advance(1);
    assert.deepEqual(env.opens, [env.trigger]);
    assert.equal(env.timers.size, 0);
    assert.equal(env.listeners.size, 0);
    const cancelled = makeHandoff(expression, mode, { heldMs: 300 });
    cancelled.advance(50);
    cancelled.release();
    cancelled.advance(1000);
    assert.equal(cancelled.opens.length, 0);
    assert.equal(cancelled.timers.size, 0);
    assert.equal(cancelled.listeners.size, 0);
  });
}
