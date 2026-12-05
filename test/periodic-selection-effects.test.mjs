import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { create, createCursorMotion } = createRequire(import.meta.url)('../vendor/periodic-picker/selection-effects.js');

function cursorFixture(supported = true) {
  const effects = [], writes = [], styles = {};
  const node = { style: { setProperty(k, v) { styles[k] = v; writes.push(k); } } };
  if (supported) node.animate = (frames, options) => {
    let resolve;
    const effect = { frames, options, finished: new Promise(r => { resolve = r; }),
      cancel() { this.cancelled = true; }, finish() { resolve(); } };
    effects.push(effect); return effect;
  };
  const root = { document: { hidden: false },
    getComputedStyle: () => ({ transform: 'matrix(0.75, 0, 0, 1, 30, 0)' }),
    requestAnimationFrame() { assert.fail('Cursor interpolation belongs to the compositor'); } };
  return { motion: createCursorMotion(root, node), effects, writes, styles, root };
}

test('effort cursor changes width once and animates only transforms, preserving its resting shape', async () => {
  const f = cursorFixture();
  f.motion.move(10, 20, 'ultra');
  assert.equal(f.effects.length, 0, 'Initial positioning must not slide in from the origin');
  f.writes.length = 0; f.motion.move(50, 40, 'ultra');
  assert.deepEqual(f.writes, ['width', 'transform']);
  assert.deepEqual(f.effects[0].frames, [{ transform: 'translateX(10px) scaleX(0.5)' }, { transform: 'translateX(50px)' }]);
  assert.equal(f.effects[0].options.duration, 180);
  f.effects[0].finish(); await Promise.resolve();
  assert.equal(f.effects[0].cancelled, true);
  assert.equal(f.styles.width, '40px'); assert.equal(f.styles.transform, 'translateX(50px)');
  assert.equal(f.writes.length, 2, 'Completion must not add a layout write');
});

test('effort cursor reverses from the interpolated position and old completion cannot cancel a newer motion', async () => {
  const f = cursorFixture(); f.motion.move(10, 20, 'ultra'); f.motion.move(50, 40, 'ultra');
  const first = f.effects[0]; f.motion.move(5, 15, 'standard');
  assert.equal(first.cancelled, true);
  assert.equal(f.effects[1].frames[0].transform, 'translateX(30px) scaleX(2)');
  first.finish(); await Promise.resolve();
  assert.equal(f.effects[1].cancelled, undefined);
  f.motion.stop(); assert.equal(f.effects[1].cancelled, true);
  f.motion.move(100, 20, 'ultra'); assert.equal(f.effects.length, 2, 'A hidden/rebuilt rail starts at its actual target');
});

test('effort cursor respects off/background state and preserves CSS fallback when WAAPI is unavailable', () => {
  for (const hidden of [false, true]) {
    const f = cursorFixture(); f.motion.move(0, 20, 'ultra'); f.root.document.hidden = hidden;
    f.motion.move(50, 30, hidden ? 'ultra' : 'off');
    assert.equal(f.effects.length, 0); assert.equal(f.styles.width, '30px');
  }
  const f = cursorFixture(false); f.motion.move(10, 20, 'ultra'); f.motion.move(50, 30, 'ultra');
  assert.equal(f.styles.transition, undefined); assert.equal(f.styles.transform, 'translateX(50px)');
  f.motion.stop();
});

test('repeated selection renews cleanup deadlines and stop releases all transient nodes', () => {
  let now = 0, id = 0;
  const timers = new Map(), classes = new Set(), ripples = new Set();
  const root = {
    setTimeout(fn, ms) { timers.set(++id, { fn, at: now + ms }); return id; },
    clearTimeout(key) { timers.delete(key); },
  };
  const advance = ms => {
    now += ms;
    for (const [key, timer] of [...timers]) if (timer.at <= now) { timers.delete(key); timer.fn(); }
  };
  const target = {
    classList: { add: key => classes.add(key), remove: (...keys) => keys.forEach(key => classes.delete(key)) },
    appendChild(node) { ripples.add(node); },
  };
  const effects = create({
    root, el: { setAttribute() {}, removeAttribute() {} }, well: target,
    getMotionTier: () => 'ultra', resolveTarget: () => target,
    createRipple: () => { const node = { remove() { ripples.delete(node); } }; return node; },
  });
  effects.enter(); effects.select('cell', 6);
  advance(200); effects.select('cell', 6); advance(50);
  assert.ok(classes.has('is-press'), 'Previous deadline must not clear a newer press');
  advance(195);
  assert.equal(classes.has('is-press'), false);
  assert.ok(classes.has('is-sheen'));
  effects.stop();
  assert.equal(timers.size, 0);
  assert.equal(classes.size, 0);
  assert.equal(ripples.size, 0);
  effects.enter(); effects.select('cell', 6); effects.stop();
  assert.equal(timers.size, 0, 'Effects remain reusable after stop');
});
