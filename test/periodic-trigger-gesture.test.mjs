import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createTriggerGesture } = require('../vendor/periodic-picker/trigger-gesture.js');
const modelContext = require('../vendor/periodic-picker/host-model-context.js');

test('menu setter resolution preserves outer provider precedence and never caches stale React props', () => {
  const innerSetter = () => {}, outerSetter = () => {}, nextSetter = () => {};
  const outer = { memoizedProps: { modelOptions: [], setSelectedModel() {}, setIsOpen: outerSetter } };
  const inner = { return: outer, memoizedProps: { modelOptions: [], setSelectedModel() {}, setIsOpen: innerSetter } };
  Object.defineProperty(outer.memoizedProps, 'selectedModel', { get() { assert.fail('Opening needs no selected-model read'); } });
  assert.equal(modelContext.readOpenSetter(inner), outerSetter);
  outer.memoizedProps = { modelOptions: [], setSelectedModel() {}, setIsOpen: nextSetter };
  assert.equal(modelContext.readOpenSetter(inner), nextSetter);
  assert.equal(modelContext.readOpenSetter({ memoizedProps: { value: { setIsOpen: innerSetter } } }), null, 'Ignore unrelated popover providers');
});

function fixture(t, completeRing = false) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10000 });
  const stats = { rings: 0, completed: 0, removed: 0, prewarms: 0, queries: 0, layouts: 0, lockChecks: 0, native: [], holds: 0 };
  const button = {
    isConnected: true, locked: false, getAttribute: () => 'false', contains: node => node === button,
    getBoundingClientRect: () => { stats.layouts++; return { width: 140, height: 26 }; },
  };
  const root = { setTimeout, clearTimeout };
  const doc = { querySelectorAll: () => { stats.queries++; return []; } };
  const bridge = { readHostModelContext: () => ({ setIsOpen: value => stats.native.push(value) }) };
  let open = false;
  const gesture = createTriggerGesture({
    root, doc, bridge, isEnabled: () => true, isOpen: () => open,
    isLocked: b => { stats.lockChecks++; return b.locked; },
    open: () => { open = true; stats.holds++; }, closeForTap: () => { open = false; }, closeForHold: () => { open = false; },
    createRing: () => { stats.rings++; return { complete: completeRing ? () => stats.completed++ : undefined, remove: () => stats.removed++ }; }, prewarm: () => stats.prewarms++,
  });
  const event = (type, props = {}) => ({
    type, target: button, button: 0, pointerId: 1, detail: 1, clientX: 0, clientY: 0,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...props,
  });
  return { gesture, stats, button, bridge, event, advance: ms => t.mock.timers.tick(ms) };
}

test('native taps use the narrow menu setter without rebuilding model/effort context', t => {
  const f = fixture(t);
  f.bridge.readHostOpenSetter = () => value => f.stats.native.push(value);
  f.bridge.readHostModelContext = () => assert.fail('Tap must not resolve the full model catalog');
  f.gesture.onDown(f.event('pointerdown'), f.button); f.advance(80); f.gesture.onUp(f.event('pointerup'));
  assert.deepEqual(f.stats.native, [true]);
});

test('normal taps through 300ms create no feedback, decode work, layout reads or synthetic events', t => {
  const f = fixture(t);
  for (const duration of [0, 40, 110, 200, 300, 319]) {
    f.gesture.onDown(f.event('pointerdown'), f.button);
    f.advance(duration);
    f.gesture.onUp(f.event('pointerup'));
    assert.equal(f.stats.native.length, [0, 40, 110, 200, 300, 319].indexOf(duration) + 1, 'Toggle in the release handler');
    f.advance(1000);
  }
  assert.equal(f.stats.rings, 0);
  assert.equal(f.stats.prewarms, 0);
  assert.equal(f.stats.queries, 0, 'Explicit aria state avoids a document menu scan');
  assert.equal(f.stats.layouts, 0);
  assert.equal(f.stats.holds, 0);
});

test('hold feedback begins at 320ms and commits once at 420ms', t => {
  const f = fixture(t);
  f.gesture.onDown(f.event('pointerdown'), f.button);
  f.advance(319); assert.equal(f.stats.rings, 0);
  f.advance(1); assert.equal(f.stats.rings, 1); assert.equal(f.stats.prewarms, 1);
  f.advance(99); assert.equal(f.stats.holds, 0);
  f.advance(1); assert.equal(f.stats.holds, 1); assert.equal(f.stats.removed, 1);
  f.gesture.onUp(f.event('pointerup'));
  assert.equal(f.gesture.onClick(f.event('click')), true);
  f.advance(2000);
  assert.equal(f.stats.native.length, 0);
  assert.equal(f.stats.holds, 1);
});

test('hold commits without waiting for its completed ring to fade and teardown cancels the tail', t => {
  const f = fixture(t, true);
  f.gesture.onDown(f.event('pointerdown'), f.button); f.advance(320); f.advance(100);
  assert.equal(f.stats.holds, 1);
  assert.equal(f.stats.completed, 1);
  assert.equal(f.stats.removed, 0, 'Do not cut off the full stroke at the hold deadline');
  f.gesture.onUp(f.event('pointerup'));
  assert.equal(f.stats.removed, 0, 'Release preserves the completion fade');
  f.gesture.reset();
  assert.equal(f.stats.removed, 1, 'Teardown owns the remaining feedback');
});

test('pointer bursts perform no locking scans or layout reads; drift removes feedback and cancels opening', t => {
  const f = fixture(t);
  f.gesture.onDown(f.event('pointerdown'), f.button); f.advance(320);
  const checks = f.stats.lockChecks;
  for (let i = 0; i < 1000; i++) f.gesture.onMove(f.event('pointermove', { clientX: i % 5 }));
  assert.equal(f.stats.lockChecks, checks);
  assert.equal(f.stats.layouts, 0);
  f.gesture.onMove(f.event('pointermove', { clientX: 11 }));
  assert.equal(f.stats.removed, 0, '11px jitter remains a hold');
  f.gesture.onMove(f.event('pointermove', { clientX: 12 }));
  assert.equal(f.stats.removed, 1);
  f.advance(500);
  assert.equal(f.stats.holds, 0);
  f.gesture.onUp(f.event('pointerup', { clientX: 20 }));
  assert.deepEqual(f.stats.native, [true], 'Small drag released within the capsule still clicks');
});

test('unrelated pointers, detached triggers and cancellation cannot open a ghost picker', t => {
  const f = fixture(t);
  f.gesture.onDown(f.event('pointerdown'), f.button);
  f.gesture.onUp(f.event('pointerup', { pointerId: 2 }));
  f.gesture.onMove(f.event('pointermove', { pointerId: 2, clientX: 200 }));
  f.gesture.cancel(f.event('pointercancel', { pointerId: 2 }));
  f.advance(320); assert.equal(f.stats.rings, 1);
  f.gesture.cancel(); f.advance(1000);
  assert.equal(f.stats.removed, 1); assert.equal(f.stats.holds, 0);
  f.gesture.onDown(f.event('pointerdown'), f.button);
  f.button.isConnected = false;
  f.advance(1000); assert.equal(f.stats.holds, 0);
  f.button.isConnected = true;
  f.gesture.onDown(f.event('pointerdown'), f.button);
  f.gesture.onUp(f.event('pointerup', { target: {} }));
  f.advance(1000); assert.equal(f.stats.native.length, 0);
});

test('a long press only suppresses its own trailing click, preserving unrelated and keyboard activation', t => {
  const f = fixture(t);
  f.gesture.onDown(f.event('pointerdown'), f.button); f.advance(420);
  assert.equal(f.gesture.onClick(f.event('click', { target: {} })), false);
  assert.equal(f.gesture.onClick(f.event('click', { detail: 0 })), false);
  assert.equal(f.gesture.onClick(f.event('click')), true);
  f.gesture.reset();
  assert.equal(f.gesture.onClick(f.event('click')), false);
});

test('a busy main thread skips a late feedback flash and still opens exactly once', t => {
  const f = fixture(t);
  f.gesture.onDown(f.event('pointerdown'), f.button);
  f.advance(800);
  assert.equal(f.stats.rings, 0);
  assert.equal(f.stats.prewarms, 0);
  assert.equal(f.stats.holds, 1);
});
