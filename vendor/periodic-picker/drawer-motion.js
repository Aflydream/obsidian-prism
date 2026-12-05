// Keep drawer layout stable while the compositor moves the surface and composer.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.__agPeriodicDrawerMotion = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var OPEN_EASE = 'cubic-bezier(0.22,1,0.36,1)', CLOSE_EASE = 'cubic-bezier(0.4,0,0.2,1)';
  function duration(tier, closing) {
    return tier === 'off' ? 0 : tier === 'subtle' ? (closing ? 110 : 130) : tier === 'ultra' ? (closing ? 200 : 230) : (closing ? 165 : 190);
  }
  function rect(el) { return el && el.getBoundingClientRect ? el.getBoundingClientRect() : null; }
  function create(options) {
    var rt = options.root, el = options.el, shell = options.shell;
    var enabled = !!(el && shell && typeof shell.animate === 'function');
    var animations = [], composer = null, before = null, shellBefore = null, opacityBefore = 0, mounted = false;
    function cancel() {
      animations.forEach(function (a) { try { a.cancel(); } catch (_) {} });
      animations.length = 0;
    }
    function animate(node, frames, ms, easing, hold) {
      if (!node || !node.animate || !ms) return;
      var a = node.animate(frames, { duration: ms, easing: easing, fill: hold ? 'both' : 'backwards' });
      animations.push(a);
      // Closing animations hold their endpoint until the controller removes the drawer.
      if (!hold && a.finished && a.finished.then) a.finished.then(function () {
        var i = animations.indexOf(a);
        if (i < 0) return;
        animations.splice(i, 1); a.cancel();
        if (!animations.length && typeof options.onSettled === 'function') options.onSettled();
      }, function () {});
    }
    function capture(host, anchor) {
      if (!enabled) return;
      var c = anchor;
      while (c && c.parentElement !== host) c = c.parentElement;
      composer = c && c !== el ? c : null;
      before = rect(composer);
      shellBefore = mounted ? rect(shell) : null;
      opacityBefore = 0;
      if (mounted && rt && rt.getComputedStyle) opacityBefore = parseFloat(rt.getComputedStyle(shell).opacity) || 0;
      cancel();
      el.setAttribute('data-compositor', '1');
    }
    function open(tier) {
      if (!enabled) return;
      var after = rect(composer), sr = rect(shell), height = Number(el.offsetHeight) || (sr && sr.height) || 0;
      var dy = before && after ? before.top - after.top : 0;
      var sy = shellBefore && sr ? shellBefore.top - sr.top : height;
      var ms = duration(tier, false);
      // All geometry reads precede animation writes; no per-frame JS or height tween.
      if (Math.abs(dy) > 0.5) animate(composer, [{ translate: '0 ' + dy + 'px' }, { translate: '0 0' }], ms, OPEN_EASE, false);
      animate(shell, [{ translate: '0 ' + sy + 'px', opacity: opacityBefore }, { translate: '0 0', opacity: 1 }], ms, OPEN_EASE, false);
      mounted = true; before = shellBefore = null;
    }
    function close(tier) {
      if (!enabled || !mounted) return;
      var height = Number(el.offsetHeight) || 0;
      var cs = composer && rt && rt.getComputedStyle ? rt.getComputedStyle(composer).translate : 'none';
      var ss = rt && rt.getComputedStyle ? rt.getComputedStyle(shell) : null;
      var sy = ss && ss.translate || 'none', opacity = ss ? parseFloat(ss.opacity) : 1;
      cancel();
      var ms = duration(tier, true);
      animate(composer, [{ translate: cs || 'none' }, { translate: '0 ' + height + 'px' }], ms, CLOSE_EASE, true);
      animate(shell, [{ translate: sy, opacity: opacity }, { translate: '0 ' + height + 'px', opacity: 0 }], ms, CLOSE_EASE, true);
    }
    return { capture: capture, open: open, close: close, settle: cancel, destroy: function () { cancel(); composer = before = shellBefore = null; mounted = false; } };
  }
  return { create: create, duration: duration };
});
