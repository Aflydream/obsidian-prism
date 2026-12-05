// Transient picker effects own their deadlines and cleanup, including rapid reuse.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.__agPeriodicSelectionEffects = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  // Set the final width once; interpolate only the compositor transform.
  function createCursorMotion(root, node) {
    var target = null, animation = null, supported = typeof node.animate === 'function';
    if (supported) {
      node.style.setProperty('transform-origin', '0 50%');
      node.style.setProperty('transition', 'opacity 110ms ease,background-color 140ms ease');
    }
    function cancel() { if (animation) animation.cancel(); animation = null; }
    function move(x, width, tier) {
      var before = target;
      if (before && before.x === x && before.width === width) return;
      // Read a reversing animation before cancelling; steady positions need no DOM read.
      if (before && animation && root.getComputedStyle) {
        var matrix = /^matrix\(([^)]+)\)$/.exec(root.getComputedStyle(node).transform || '');
        if (matrix) {
          var values = matrix[1].split(',').map(Number);
          if (values.length === 6 && values.every(Number.isFinite)) before = { x: values[4], width: target.width * values[0] };
        }
      }
      cancel(); target = { x: x, width: width };
      var end = 'translateX(' + x + 'px)';
      node.style.setProperty('width', width + 'px');
      node.style.setProperty('transform', end);
      if (!supported || !before || tier === 'off' || root.document?.hidden || width <= 0) return;
      var a = node.animate([
        { transform: 'translateX(' + before.x + 'px) scaleX(' + before.width / width + ')' },
        { transform: end },
      ], { duration: tier === 'subtle' ? 120 : tier === 'ultra' ? 180 : 150,
        easing: tier === 'subtle' ? 'ease-out' : tier === 'ultra' ? 'cubic-bezier(0.22,1.24,0.36,1)' : 'cubic-bezier(0.2,0,0,1)' });
      animation = a;
      a.finished.then(function () { if (animation === a) cancel(); }, function () {});
    }
    return { move: move, stop: function () { cancel(); target = null; } };
  }
  function create(options) {
    var o = options, pending = new Map(), swapFlip = false;
    function expire(key, cleanup, ms) {
      var previous = pending.get(key);
      if (previous) o.root.clearTimeout(previous.timer);
      var record = { cleanup: cleanup, timer: 0 };
      record.timer = o.root.setTimeout(function () {
        if (pending.get(key) !== record) return;
        pending.delete(key); cleanup();
      }, ms);
      pending.set(key, record);
    }
    function enter() {
      if (o.getMotionTier() !== 'ultra') return;
      o.el.setAttribute('data-enter', '1');
      expire('enter', function () { o.el.removeAttribute('data-enter'); }, 260);
    }
    function select(kind, targetId) {
      var tier = o.getMotionTier();
      if (tier === 'off' || tier === 'subtle') return;
      swapFlip = !swapFlip;
      o.well.classList.remove('is-swap-a', 'is-swap-b');
      var swapClass = swapFlip ? 'is-swap-a' : 'is-swap-b';
      o.well.classList.add(swapClass);
      expire(swapClass, function () { o.well.classList.remove(swapClass); }, 160);
      var target = o.resolveTarget(kind, targetId);
      if (!target) return;
      var key = kind + ':' + targetId;
      target.classList.add('is-press');
      expire(key + ':press', function () { target.classList.remove('is-press'); }, 240);
      if (tier !== 'ultra') return;
      var ripple = o.createRipple();
      target.appendChild(ripple);
      expire(ripple, function () { ripple.remove(); }, 330);
      if (kind === 'cell') {
        target.classList.add('is-sheen');
        expire(key + ':sheen', function () { target.classList.remove('is-sheen'); }, 300);
      }
    }
    function stop() {
      pending.forEach(function (record) { o.root.clearTimeout(record.timer); record.cleanup(); });
      pending.clear();
    }
    return { enter: enter, select: select, stop: stop };
  }
  return { create: create, createCursorMotion: createCursorMotion };
});
