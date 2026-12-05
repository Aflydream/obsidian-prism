// Shared model-trigger gestures. No renderer work or layout reads on pointermove.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root) root.__agPeriodicTriggerGesture = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // A normal click stays silent; release never waits for either timer.
  var FEEDBACK_MS = 320, OPEN_MS = 420, DRIFT_SQ = 144;
  var MENU_SELECTOR = '[data-testid="model-selector-panel"],[role="menu"],[data-radix-popper-content-wrapper],[data-radix-menu-content]';
  function within(node, target) { return !!(node && target && (node === target || node.contains && node.contains(target))); }
  function connected(node) { return !!(node && node.isConnected !== false && (node.isConnected || node.parentNode)); }
  function stop(event) {
    if (!event) return;
    if (event.preventDefault) event.preventDefault();
    if (event.stopPropagation) event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
  }
  function nativeMenuOpen(doc, button, ownRoot) {
    if (button && button.getAttribute) {
      var expanded = button.getAttribute('aria-expanded'), state = button.getAttribute('data-state');
      if (expanded === 'true' || state === 'open') return true;
      var popup = button.getAttribute('data-popup-open');
      if (popup !== null && popup !== 'false') return true;
      if (expanded === 'false' || state === 'closed' || popup === 'false') return false;
    }
    var menus = doc && doc.querySelectorAll ? doc.querySelectorAll(MENU_SELECTOR) : [];
    for (var i = 0; i < menus.length; i++) {
      var menu = menus[i];
      if (within(ownRoot, menu) || menu.hidden || menu.getAttribute('aria-hidden') === 'true' || menu.getAttribute('data-state') === 'closed') continue;
      return true;
    }
    return false;
  }

  function createTriggerGesture(options) {
    var o = options, root = o.root, doc = o.doc, bridge = o.bridge;
    var setTimer = root.setTimeout.bind(root), clearTimer = root.clearTimeout.bind(root);
    var press = null, pendingRelease = null, suppressed = null, replaying = false, completedRing = null;
    function enabled() { return !o.isEnabled || o.isEnabled(); }
    function isLocked(button) { return !!(o.isLocked && o.isLocked(button)); }
    function ownRoot() { return o.getPickerRoot ? o.getPickerRoot() : null; }
    function samePointer(event, state) { return event.pointerId === undefined || event.pointerId === state.pointerId; }
    function accepts(event) {
      return enabled() && !replaying && event && event.button === 0 && event.isPrimary !== false &&
        !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
    }
    function suppress(button, ms) { suppressed = { button: button, until: Date.now() + ms }; }
    function suppressedTarget(event) {
      if (!suppressed) return false;
      if (Date.now() > suppressed.until) { suppressed = null; return false; }
      return within(suppressed.button, event.target);
    }
    function clearFeedback(state, opening) {
      if (state.feedbackTimer) clearTimer(state.feedbackTimer);
      if (state.openTimer) clearTimer(state.openTimer);
      state.feedbackTimer = state.openTimer = 0;
      if (state.ring) {
        if (opening && state.ring.complete) { completedRing = state.ring; completedRing.complete(); }
        else state.ring.remove();
        state.ring = null;
      }
      if (state.phase === 'feedback') {
        if (bridge.setHoldTooltipSuppression) bridge.setHoldTooltipSuppression(doc, false, state.button);
        if (!opening && !o.isOpen() && bridge.suppressNativeTooltip) bridge.suppressNativeTooltip(doc, state.button, false);
      }
    }
    function cancel(event) {
      var active = press || pendingRelease;
      if (event && event.pointerId !== undefined && active && !samePointer(event, active)) return;
      if (completedRing) { completedRing.remove(); completedRing = null; }
      if (press) { clearFeedback(press, false); suppress(press.button, 260); press = null; }
      pendingRelease = null;
    }
    function valid(state) {
      if (press !== state) return false;
      if (enabled() && connected(state.button) && !isLocked(state.button)) return true;
      cancel(); return false;
    }
    function syntheticEvent(kind, type, init) {
      var win = doc.defaultView || root;
      var Ctor = kind === 'pointer' && win.PointerEvent || win.MouseEvent || win.Event;
      if (Ctor) { try { return new Ctor(type, init); } catch (e) {} }
      return Object.assign({
        type: type, preventDefault: function () { this.defaultPrevented = true; },
        stopPropagation: function () { this.propagationStopped = true; },
        stopImmediatePropagation: function () { this.immediatePropagationStopped = this.propagationStopped = true; },
      }, init);
    }
    function replayNativeClick(button, meta) {
      if (!enabled() || !connected(button) || isLocked(button)) return false;
      var m = meta || {}, setOpen = bridge.readHostOpenSetter ? bridge.readHostOpenSetter(button, root) : null;
      if (!setOpen) { var ctx = bridge.readHostModelContext(button, root, doc); setOpen = ctx && ctx.setIsOpen; }
      suppressed = null;
      // The host setter avoids five synthetic event dispatches and React effects.
      if (typeof setOpen === 'function') {
        try {
          if (button.focus) button.focus({ preventScroll: true });
          setOpen(!m.wasNativeMenuOpen);
          suppress(button, 260); return true;
        } catch (e) {}
      }
      if (!button.dispatchEvent) return false;
      var base = { bubbles: true, cancelable: true, composed: true, button: 0, clientX: m.clientX || 0, clientY: m.clientY || 0 };
      var pointer = Object.assign({ pointerId: m.pointerId === undefined ? 1 : m.pointerId, pointerType: m.pointerType || 'mouse', isPrimary: true }, base);
      var mouse = Object.assign({ detail: 1 }, base), dispatched = false;
      var events = [['pointer', 'pointerdown', pointer, 1], ['mouse', 'mousedown', mouse, 1], ['pointer', 'pointerup', pointer, 0], ['mouse', 'mouseup', mouse, 0], ['mouse', 'click', mouse, 0]];
      replaying = true;
      try {
        for (var i = 0; i < events.length; i++) {
          var row = events[i];
          try { button.dispatchEvent(syntheticEvent(row[0], row[1], Object.assign({ buttons: row[3] }, row[2]))); dispatched = true; } catch (e) {}
        }
      } finally { replaying = false; }
      suppress(button, 260);
      if (!m.wasNativeMenuOpen && typeof Promise === 'function') Promise.resolve().then(function () {
        if (!enabled() || o.isOpen() || !connected(button) || nativeMenuOpen(doc, button, ownRoot())) return;
        var fallback = bridge.readHostModelContext(button, root, doc);
        if (fallback && typeof fallback.setIsOpen === 'function') fallback.setIsOpen(true);
      }).catch(function () {});
      return dispatched;
    }
    function onDown(event, button) {
      if (!accepts(event) || !button) return;
      if (isLocked(button)) { cancel(); if (o.isOpen()) o.closeForHold(); return; }
      // Keep an existing primary press when another pointer arrives.
      if (press && !samePointer(event, press)) return;
      stop(event); cancel(); suppressed = null;
      if (o.beforePress) o.beforePress(button);
      var state = {
        phase: 'pressing', button: button, wasOpen: o.isOpen(), wasNativeMenuOpen: nativeMenuOpen(doc, button, ownRoot()),
        pointerId: event.pointerId === undefined ? 1 : event.pointerId, pointerType: event.pointerType || 'mouse',
        startX: Number(event.clientX) || 0, startY: Number(event.clientY) || 0,
        feedbackTimer: 0, openTimer: 0, ring: null, startedAt: Date.now(),
      };
      press = state;
      state.feedbackTimer = setTimer(function () {
        state.feedbackTimer = 0;
        if (!valid(state)) return;
        // A delayed main thread must not paint a one-frame ring immediately before opening.
        if (Date.now() - state.startedAt >= OPEN_MS) return;
        state.phase = 'feedback';
        if (bridge.setHoldTooltipSuppression) bridge.setHoldTooltipSuppression(doc, true, button);
        if (bridge.suppressNativeTooltip) bridge.suppressNativeTooltip(doc, button, true);
        var remaining = Math.max(1, OPEN_MS - (Date.now() - state.startedAt));
        if (o.createRing) state.ring = o.createRing(button, remaining);
        if (!state.wasOpen && o.prewarm) o.prewarm(button);
      }, FEEDBACK_MS);
      state.openTimer = setTimer(function () {
        state.openTimer = 0;
        if (!valid(state)) return;
        clearFeedback(state, true); press = null; pendingRelease = state; suppress(button, 650);
        if (state.wasOpen) o.closeForHold(); else o.open(button);
      }, OPEN_MS);
    }
    function onMove(event) {
      if (!press || !event || !samePointer(event, press) || press.phase === 'drifted') return;
      var dx = (Number(event.clientX) || 0) - press.startX, dy = (Number(event.clientY) || 0) - press.startY;
      if (dx * dx + dy * dy >= DRIFT_SQ) { clearFeedback(press, false); press.phase = 'drifted'; }
    }
    function onUp(event) {
      if (!enabled() || !event || replaying) return;
      if (pendingRelease && samePointer(event, pendingRelease)) {
        suppress(pendingRelease.button, 650); pendingRelease = null;
        if (!within(ownRoot(), event.target)) stop(event);
        return;
      }
      if (!press || !samePointer(event, press)) return;
      var state = press;
      stop(event); clearFeedback(state, false); press = null;
      if (!connected(state.button) || isLocked(state.button) || !within(state.button, event.target)) { suppress(state.button, 260); return; }
      if (o.isOpen()) o.closeForTap();
      replayNativeClick(state.button, { clientX: event.clientX, clientY: event.clientY, pointerId: state.pointerId, pointerType: state.pointerType, wasNativeMenuOpen: state.wasNativeMenuOpen });
    }
    function onMouseDown(event) {
      if (!accepts(event)) return;
      if (press && within(press.button, event.target) || suppressedTarget(event)) stop(event);
    }
    function onClick(event) {
      if (!event || replaying) return false;
      // Keyboard activation has no matching pointer sequence and must remain usable.
      if (event.detail === 0 && event.type === 'click') return false;
      if (!suppressedTarget(event)) return false;
      stop(event); if (event.type === 'click') suppressed = null;
      return true;
    }
    return {
      accepts: accepts, onDown: onDown, onMove: onMove, onUp: onUp, onMouseDown: onMouseDown, onClick: onClick,
      cancel: cancel, reset: function () { cancel(); suppressed = null; replaying = false; },
      isReplaying: function () { return replaying; }, isHolding: function () { return !!press; },
      replayNativeClick: replayNativeClick,
    };
  }

  function createHoldRing(options) {
    var o = options, doc = o.doc, root = o.root, button = o.button;
    if (!button || !button.getBoundingClientRect) return null;
    var rect = button.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    var radius = rect.height / 2, border = 0;
    try {
      var computed = root.getComputedStyle(button), parsed = parseFloat(computed.borderRadius);
      radius = (parseFloat(computed.height) || rect.height) / 2;
      border = parseFloat(computed.borderTopWidth) || 0;
      if (Number.isFinite(parsed)) radius = Math.min(radius, parsed);
    } catch (e) {}
    radius = Math.max(0, radius - 1);
    function svgElement(tag, attrs) {
      var node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
      Object.keys(attrs || {}).forEach(function (name) { node.setAttribute(name, attrs[name]); });
      return node;
    }
    var wrap = doc.createElement('span'); wrap.className = 'ag-pp-hold-ring';
    wrap.setAttribute('aria-hidden', 'true');
    if (o.markOwned) o.markOwned(wrap);
    wrap.style.setProperty('inset', -border + 'px');
    var svg = svgElement('svg', { fill: 'none' }), defs = svgElement('defs');
    var gradient = svgElement('linearGradient', { id: 'ag-pp-ring-grad', x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
    o.colors.stops.forEach(function (color) { gradient.appendChild(svgElement('stop', { offset: color[0], 'stop-color': color[1] })); });
    defs.appendChild(gradient); svg.appendChild(defs);
    var shape = { x: '1', y: '1', width: 'calc(100% - 2px)', height: 'calc(100% - 2px)', rx: String(radius), ry: String(radius), 'stroke-width': '2' };
    svg.appendChild(svgElement('rect', Object.assign({ stroke: o.colors.track }, shape)));
    var progress = svgElement('rect', Object.assign({ stroke: 'url(#ag-pp-ring-grad)', 'stroke-linecap': 'round', pathLength: '100', 'stroke-dasharray': '100', 'stroke-dashoffset': '100' }, shape));
    svg.appendChild(progress); wrap.appendChild(svg); button.appendChild(wrap);
    var duration = Math.max(1, Number(o.duration) || OPEN_MS - FEEDBACK_MS), animations = [], raf = 0, cleanupTimer = 0, completed = false;
    var rootEl = doc && doc.documentElement;
    var reduced = Boolean(
      (rootEl && rootEl.getAttribute && rootEl.getAttribute('data-ag-cs-motion') === 'off') ||
      (!(rootEl && rootEl.getAttribute && rootEl.getAttribute('data-ag-cs-ignore-rm') === '1') &&
        root && typeof root.matchMedia === 'function' && root.matchMedia('(prefers-reduced-motion: reduce)').matches)
    );
    // Explicit keyframes avoid depending on a paint between append and the first rAF.
    if (reduced) {
      progress.setAttribute('stroke-dashoffset', '0');
      progress.setAttribute('opacity', '0.78');
    } else if (typeof progress.animate === 'function' && typeof wrap.animate === 'function') {
      progress.setAttribute('stroke-dashoffset', '0');
      animations.push(progress.animate([{ strokeDashoffset: '100' }, { strokeDashoffset: '0' }], { duration: duration, easing: 'linear' }));
      animations.push(wrap.animate([{ opacity: 0 }, { opacity: 1 }], { duration: Math.min(70, duration), easing: 'ease-out' }));
      if (doc.timeline && typeof doc.timeline.currentTime === 'number') animations.forEach(function (a) { a.startTime = doc.timeline.currentTime; });
    } else if (o.requestFrame) {
      raf = o.requestFrame(function () {
        progress.style.setProperty('transition', 'stroke-dashoffset ' + duration + 'ms linear');
        progress.setAttribute('stroke-dashoffset', '0');
      });
    }
    function cancelMotion() {
      if (raf && root.cancelAnimationFrame) root.cancelAnimationFrame(raf);
      animations.forEach(function (animation) { animation.cancel(); });
      raf = 0; animations.length = 0;
    }
    function remove() {
      cancelMotion();
      if (cleanupTimer) root.clearTimeout(cleanupTimer);
      cleanupTimer = 0;
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
    }
    return { el: wrap, raf: raf, remove: remove, complete: function () {
      if (completed || !wrap.parentNode) return;
      completed = true; cancelMotion();
      // Commit the full stroke before fading; the hold deadline must not cut off its last frame.
      progress.style.removeProperty('transition'); progress.setAttribute('stroke-dashoffset', '0');
      if (typeof wrap.animate === 'function') animations.push(wrap.animate([{ opacity: 1 }, { opacity: 0 }], { delay: 45, duration: 90, easing: 'ease-out', fill: 'both' }));
      cleanupTimer = root.setTimeout(remove, 145);
    } };
  }

  return { FEEDBACK_MS: FEEDBACK_MS, OPEN_MS: OPEN_MS, createTriggerGesture: createTriggerGesture, createHoldRing: createHoldRing, nativeMenuOpen: nativeMenuOpen };
});
