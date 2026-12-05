import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createSettingsMiniDom } from './helpers/mini-dom.mjs';

const require = createRequire(import.meta.url);
const { create } = require('../src/runtime/history-buffer.js');

test('history buffer is inert on hosts without event listener APIs', () => {
  assert.doesNotThrow(() => create({}, {}).destroy());
});

function harness() {
  const { doc } = createSettingsMiniDom();
  const host = doc.createElement('div'), vp = doc.createElement('div'), button = doc.createElement('button');
  vp.setAttribute('data-testid', 'autoscroll-viewport');
  button.setAttribute('data-testid', 'load-older-messages-button');
  button.setAttribute('aria-label', 'Load older messages, showing 50 of 500');
  button.setAttribute('aria-disabled', 'false');
  vp.appendChild(button); host.appendChild(vp); doc.body.appendChild(host);
  vp.scrollTop = 1000; vp.clientHeight = 700;
  let clock = 0, sequence = 0, requests = 0, createdAnimations = 0, cancelledAnimations = 0;
  let onClick = null;
  const timers = new Map(), listeners = new Map(), docListeners = new Map(), observers = [];
  doc.addEventListener = (type, fn) => docListeners.set(type, fn);
  doc.removeEventListener = (type, fn) => { if (docListeners.get(type) === fn) docListeners.delete(type); };
  const originalCreate = doc.createElement.bind(doc);
  doc.createElement = tag => {
    const n = originalCreate(tag);
    n.animate = () => { createdAnimations++; return { cancel() { cancelledAnimations++; } }; };
    return n;
  };
  const win = {
    location: { href: 'https://localhost/c/one' }, performance: { now: () => clock },
    matchMedia: () => ({ matches: false }),
    setTimeout(fn, ms) { timers.set(++sequence, { fn, due: clock + ms }); return sequence; },
    clearTimeout(id) { timers.delete(id); },
    addEventListener(type, fn, opts) { listeners.set(type, { fn, opts }); },
    removeEventListener(type, fn) { if (listeners.get(type)?.fn === fn) listeners.delete(type); },
    MutationObserver: class {
      constructor(fn) { this.fn = fn; observers.push(this); }
      observe() { this.connected = true; }
      disconnect() { this.connected = false; }
    },
  };
  button.click = () => { requests++; onClick?.(); };
  const advance = ms => {
    const end = clock + ms;
    for (let guard = 0; guard < 1000; guard++) {
      const next = [...timers].filter(([,t]) => t.due <= end).sort((a,b) => a[1].due-b[1].due)[0];
      if (!next) break;
      timers.delete(next[0]); clock = next[1].due; next[1].fn();
    }
    clock = end;
  };
  const wheel = (deltaY = -15, extra = {}) => listeners.get('wheel')?.fn({ target: button, deltaY, deltaX: 0, ...extra });
  const loaded = n => {
    button.removeAttribute('aria-busy'); button.setAttribute('aria-label', `Load older messages, showing ${n} of 500`);
    observers.forEach(o => { if (o.connected) o.fn([]); });
  };
  return { doc, win, vp, button, host, listeners, docListeners, timers, observers, advance, wheel, loaded,
    setClick(fn) { onClick = fn; }, get requests() { return requests; },
    get animations() { return { created: createdAnimations, cancelled: cancelledAnimations }; },
    pill: () => host.querySelector('[data-ag-history-buffer="1"]'), start: () => create(doc, win),
  };
}

test('history buffer paints feedback first, serializes three batches and leaves scroll/focus alone', () => {
  const h = harness(), ctl = h.start();
  h.setClick(() => h.button.setAttribute('aria-busy', 'true'));
  assert.equal(h.listeners.get('wheel').opts.passive, true);
  const before = h.vp.scrollTop;
  h.wheel(); h.advance(160);
  assert.ok(h.pill()); assert.equal(h.requests, 0, 'Feedback must mount before host work');
  h.advance(50); assert.equal(h.requests, 1);
  for (let batch = 1; batch <= 3; batch++) {
    for (let n = 0; n < 20; n++) h.wheel();
    h.advance(400); assert.equal(h.requests, batch, 'Busy host must never receive overlapping requests');
    h.loaded(50 + batch * 50); h.advance(100);
    if (batch < 3) { h.advance(179); assert.equal(h.requests, batch); h.advance(1); }
  }
  assert.equal(h.requests, 3); assert.equal(h.pill(), null);
  assert.equal(h.vp.scrollTop, before);
  h.advance(5000); h.wheel(); h.advance(500);
  assert.equal(h.requests, 3, 'Same loaded edge must not launch an unlimited prefetch loop');
  assert.deepEqual(h.animations, { created: 1, cancelled: 1 });
  ctl.destroy(); assert.equal(h.listeners.size + h.docListeners.size + h.timers.size, 0);
});

test('history buffer yields to downward, horizontal/zoom gestures and hidden or detached routes', () => {
  for (const cancel of ['down', 'hidden', 'route', 'conversation', 'detach', 'key']) {
    const h = harness(), ctl = h.start();
    h.wheel(-10, { ctrlKey: true }); h.wheel(-10, { deltaX: 30 }); h.advance(300);
    assert.equal(h.requests, 0);
    h.wheel(); h.advance(210); assert.equal(h.requests, 1);
    if (cancel === 'down') h.wheel(10);
    if (cancel === 'hidden') { h.doc.hidden = true; h.docListeners.get('visibilitychange')(); }
    if (cancel === 'route') h.win.location.href = 'https://localhost/c/two';
    if (cancel === 'conversation') h.host.setAttribute('data-cascade-id', 'two');
    if (cancel === 'detach') h.vp.remove();
    if (cancel === 'key') h.listeners.get('keydown').fn({ key: 'PageDown' });
    h.advance(5000);
    assert.equal(h.requests, 1); assert.equal(h.pill(), null);
    assert.ok(h.observers.every(o => !o.connected)); ctl.destroy();
  }
});

test('history buffer cancels pending gestures and bounds progress made by the native loader', () => {
  for (const cancel of ['down', 'route', 'conversation', 'destroy']) {
    const h = harness(), ctl = h.start();
    h.wheel();
    if (cancel === 'down') h.wheel(10);
    if (cancel === 'route') h.win.location.href = 'https://localhost/c/two';
    if (cancel === 'conversation') h.host.setAttribute('data-cascade-id', 'two');
    if (cancel === 'destroy') ctl.destroy();
    h.advance(500); assert.equal(h.requests, 0); assert.equal(h.pill(), null); ctl.destroy();
  }
  for (const initiallyBusy of [false, true]) {
    const h = harness(), ctl = h.start();
    if (initiallyBusy) h.button.setAttribute('aria-busy', 'true');
    h.wheel(); h.advance(210);
    h.loaded(200); h.advance(500);
    assert.equal(h.requests, initiallyBusy ? 0 : 1);
    assert.equal(h.pill(), null); assert.equal(h.host.getAttribute('data-ag-history-buffer-active'), null);
    ctl.destroy();
  }
});

test('history buffer fails closed on unknown labels, exhausted history, errors and stalled requests', () => {
  for (const scenario of ['unknown', 'disabled', 'far', 'error', 'timeout', 'throw']) {
    const h = harness(), ctl = h.start();
    if (scenario === 'unknown') h.button.setAttribute('aria-label', 'Older messages');
    if (scenario === 'disabled') h.button.setAttribute('aria-disabled', 'true');
    if (scenario === 'far') h.vp.scrollTop = 5000;
    if (scenario === 'error') h.setClick(() => h.button.setAttribute('aria-busy', 'true'));
    if (scenario === 'throw') h.setClick(() => { throw Error('host unavailable'); });
    h.wheel(); h.advance(400);
    if (scenario === 'error') { h.button.removeAttribute('aria-busy'); h.button.setAttribute('aria-label', "Couldn't load older messages, showing 50 of 500"); }
    h.advance(16000);
    assert.equal(h.requests, ['unknown', 'disabled', 'far'].includes(scenario) ? 0 : 1);
    assert.equal(h.pill(), null); assert.equal(h.timers.size, 0); ctl.destroy();
  }
});

test('history buffer waits for native loading and respects reduced motion', () => {
  const h = harness(); h.win.matchMedia = () => ({ matches: true });
  h.button.setAttribute('aria-busy', 'true'); const ctl = h.start();
  h.wheel(); h.advance(1000); assert.equal(h.requests, 0); assert.ok(h.pill());
  h.loaded(100); h.advance(100); assert.equal(h.requests, 1);
  assert.equal(h.animations.created, 0);
  ctl.destroy(); assert.equal(h.pill(), null); assert.equal(h.timers.size, 0);
});
