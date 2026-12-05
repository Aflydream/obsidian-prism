import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { create, duration } = require('../vendor/periodic-picker/drawer-motion.js');

function fixture(onSettled) {
  const animations = [];
  const make = top => ({
    top, shift: 0, parentElement: null,
    getBoundingClientRect() { return { top: this.top + this.shift, height: 230 }; },
    animate(frames, options) {
      const node = this;
      const a = { node, frames, options, cancelled: false, cancel() { this.cancelled = true; node.shift = 0; } };
      a.finished = new Promise(resolve => { a.finish = resolve; });
      animations.push(a); return a;
    },
  });
  const host = {}, composer = make(500), shell = make(360);
  composer.parentElement = host;
  const anchor = { parentElement: composer };
  const attrs = new Map();
  const el = { offsetHeight: 240, setAttribute: (k, v) => attrs.set(k, v) };
  const root = {
    getComputedStyle: node => ({ opacity: '1', translate: '0 ' + node.shift + 'px' }),
    requestAnimationFrame() { assert.fail('Drawer must not schedule per-frame JS'); },
    setTimeout() { assert.fail('Lifecycle deadlines belong to the controller'); },
  };
  const motion = create({ root, el, shell, onSettled });
  return { motion, composer, shell, host, anchor, animations, attrs };
}

test('drawer commits layout once and moves composer/surface with compositor properties only', () => {
  const f = fixture();
  f.motion.capture(f.host, f.anchor);
  f.composer.top = 260;
  f.motion.open('ultra');
  assert.equal(f.attrs.get('data-compositor'), '1');
  assert.equal(f.animations.length, 2);
  assert.deepEqual(f.animations[0].frames, [{ translate: '0 240px' }, { translate: '0 0' }]);
  for (const a of f.animations) {
    assert.equal(a.options.duration, 230);
    assert.ok(a.frames.every(frame => Object.keys(frame).every(key => ['translate', 'opacity'].includes(key))));
  }
  f.motion.destroy();
  assert.ok(f.animations.every(a => a.cancelled));
});

test('closing and reopening continue from the current visual position and cancel old effects', () => {
  const f = fixture();
  f.motion.capture(f.host, f.anchor); f.composer.top = 260; f.motion.open('standard');
  f.composer.shift = 75; f.shell.shift = 75;
  f.motion.close('standard');
  assert.ok(f.animations.slice(0, 2).every(a => a.cancelled));
  const closing = f.animations.slice(2);
  assert.equal(closing[0].frames[0].translate, '0 75px');
  assert.equal(closing[0].frames[1].translate, '0 240px');
  assert.ok(closing.every(a => a.options.fill === 'both'));
  f.composer.shift = 140; f.shell.shift = 140;
  f.motion.capture(f.host, f.anchor); f.motion.open('standard');
  assert.ok(closing.every(a => a.cancelled));
  assert.equal(f.animations[4].frames[0].translate, '0 140px');
  f.motion.destroy();
  assert.ok(f.animations.every(a => a.cancelled));
});

test('motion-off and unsupported animation API keep immediate/CSS fallback behavior', () => {
  const f = fixture(); f.motion.capture(f.host, f.anchor); f.motion.open('off'); f.motion.close('off');
  assert.equal(f.animations.length, 0);
  assert.equal(duration('subtle', true), 110);
  assert.equal(duration('off', false), 0);
  const attrs = [];
  const fallback = create({ root: {}, el: { setAttribute: (...v) => attrs.push(v) }, shell: {} });
  fallback.capture({}, {}); fallback.open('ultra'); fallback.close('ultra'); fallback.destroy();
  assert.equal(attrs.length, 0, 'Do not disable CSS fallback without WAAPI');
});

test('close samples current transforms before cancellation without reading geometry afterward', () => {
  const f = fixture();
  f.motion.capture(f.host, f.anchor); f.composer.top = 260; f.motion.open('ultra');
  f.composer.shift = 37.5; f.shell.shift = 52.25;
  f.composer.getBoundingClientRect = f.shell.getBoundingClientRect = () => {
    assert.fail('close must use current compositor translations instead of cancelling then remeasuring layout');
  };
  f.motion.close('ultra');
  assert.equal(f.animations.at(-2).frames[0].translate, '0 37.5px');
  assert.equal(f.animations.at(-1).frames[0].translate, '0 52.25px');
  f.motion.destroy();
});

test('only the current completed opening refreshes geometry once', async () => {
  let settled = 0;
  const f = fixture(() => settled++);
  f.motion.capture(f.host, f.anchor); f.composer.top = 260; f.motion.open('ultra');
  const obsolete = f.animations.slice();
  f.motion.close('ultra');
  obsolete.forEach(a => a.finish());
  await Promise.resolve();
  assert.equal(settled, 0, 'Cancelled openings must not run stale callbacks');
  f.motion.capture(f.host, f.anchor); f.motion.open('ultra');
  const opening = f.animations.at(-1);
  opening.finish(); await Promise.resolve();
  assert.equal(settled, 1, 'WAAPI completion must refresh geometry without a CSS event');
  f.motion.destroy();
  assert.ok(f.animations.every(a => a.cancelled));
});
