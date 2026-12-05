// Bounded history prefetch through the host's accessible load control.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.__agPrismHistoryBuffer = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  // @host-compat Antigravity 2.36: public DOM controls, no React/private RPC access.
  const VP = '[data-testid="autoscroll-viewport"]';
  const LOAD = '[data-testid="load-older-messages-button"]';
  const PASSIVE = { passive: true, capture: true };
  const labels = {
    'zh-CN': '正在准备更早的消息', 'zh-TW': '正在準備更早的訊息', en: 'Preparing earlier messages',
    ja: '以前のメッセージを準備中', ko: '이전 메시지 준비 중', es: 'Preparando mensajes anteriores',
    fr: 'Préparation des messages précédents', de: 'Frühere Nachrichten werden vorbereitet', tr: 'Önceki mesajlar hazırlanıyor',
  };
  function create(doc, win) {
    if (!win?.addEventListener || !win.removeEventListener || !doc?.addEventListener || !doc.removeEventListener) return { destroy() {} };
    let dead = false, timer = 0, active = null, pending = null;
    const edges = new WeakMap();
    const now = () => win.performance.now();
    const count = b => {
      const m = /([0-9]+)\D+([0-9]+)\D*$/.exec(b?.getAttribute('aria-label') || '');
      return m ? Number(m[1]) : null;
    };
    const ready = b => b?.isConnected && !b.disabled && b.getAttribute('aria-disabled') !== 'true';
    const busy = b => b.getAttribute('aria-busy') === 'true';
    const conversation = vp => vp.closest('[data-cascade-id]')?.getAttribute('data-cascade-id') || '';
    const clear = () => { if (timer) win.clearTimeout(timer); timer = 0; };
    function finish() {
      clear(); pending = null;
      if (!active) return;
      active.observer?.disconnect(); active.animation?.cancel?.(); active.pill.remove();
      active.host.removeAttribute('data-ag-history-buffer-active');
      // Retry only on a new upward gesture after a quiet interval; never loop at an edge.
      edges.set(active.vp, { count: count(active.button), conversation: active.conversation, until: now() + 4000 });
      active = null;
    }
    function schedule(fn, ms) { clear(); timer = win.setTimeout(() => { timer = 0; fn(); }, ms); }
    function show(vp) {
      const pill = doc.createElement('div'), ring = doc.createElement('span'), text = doc.createElement('span'), style = doc.createElement('style');
      pill.setAttribute('data-ag-history-buffer', '1'); pill.setAttribute('data-ag-owned', '1');
      pill.setAttribute('aria-hidden', 'true');
      pill.style.cssText = 'position:absolute;top:8px;left:50%;translate:-50% 0;z-index:12;display:flex;align-items:center;gap:7px;padding:7px 12px;border-radius:999px;pointer-events:none;background:var(--card,#202024);color:var(--foreground,#eee);border:1px solid var(--border,#ffffff20);box-shadow:0 3px 14px #00000014;font-size:12px;white-space:nowrap;';
      ring.style.cssText = 'width:11px;height:11px;border:1.5px solid currentColor;border-right-color:transparent;border-radius:50%;opacity:.7;';
      const lang = doc.documentElement.getAttribute('data-ag-cs-lang') || doc.documentElement.lang || 'en';
      text.textContent = labels[lang] || labels[lang.split('-')[0]] || labels.en;
      style.textContent = '[data-ag-history-buffer-active] [data-testid="load-more-status-pill"]{visibility:hidden}';
      pill.appendChild(style); pill.appendChild(ring); pill.appendChild(text); vp.parentElement.appendChild(pill);
      vp.parentElement.setAttribute('data-ag-history-buffer-active', '1');
      const motion = doc.documentElement.getAttribute('data-ag-cs-motion');
      const reduced = win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const animation = motion !== 'off' && !reduced && ring.animate?.(
        [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 850, iterations: Infinity, easing: 'linear' });
      return { pill, animation };
    }
    function tick() {
      const a = active;
      if (!a || dead) return;
      if (doc.hidden || !a.vp.isConnected || win.location.href !== a.url || conversation(a.vp) !== a.conversation || !ready(a.button) || now() > a.deadline) return finish();
      const loaded = count(a.button);
      if (loaded === null || loaded < a.initial) return finish();
      if (busy(a.button)) { a.sawBusy = true; schedule(tick, 150); return; }
      if (loaded - a.initial >= 150) return finish();
      if (a.phase === 'waiting') {
        if (loaded <= a.before) {
          if (a.sawBusy || now() - a.requestAt > 2000) return finish();
          schedule(tick, 150); return;
        }
        a.phase = 'ready';
        if (a.requests >= 3 || loaded - a.initial >= 150) return finish();
        // Give the host a paint between batches and allow cancellation before the next request.
        schedule(tick, 180); return;
      }
      a.before = loaded; a.requests++; a.phase = 'waiting'; a.sawBusy = false; a.requestAt = now();
      // No focus(), scrollTop writes, wheel cancellation or synthetic inertia.
      try { a.button.click(); } catch (_) { finish(); return; }
      schedule(tick, 150);
    }
    function begin() {
      const candidate = pending; pending = null;
      const vp = candidate?.vp;
      if (dead || doc.hidden || !vp?.isConnected || active || candidate.url !== win.location.href || candidate.conversation !== conversation(vp)) return;
      const button = vp.querySelector(LOAD), n = count(button), edge = edges.get(vp);
      if (!ready(button) || n === null || vp.scrollTop > Math.max(1800, vp.clientHeight * 3)) return;
      if (edge?.conversation === candidate.conversation && (now() < edge.until || edge.count === n)) return;
      active = { ...candidate, button, host: vp.parentElement, initial: n, requests: 0, phase: 'ready', deadline: now() + 15000, ...show(vp) };
      if (win.MutationObserver) {
        active.observer = new win.MutationObserver(() => { if (active) schedule(tick, 100); });
        active.observer.observe(button, { attributes: true, attributeFilter: ['aria-label', 'aria-busy', 'aria-disabled', 'disabled'] });
      }
      // Show the compositor spinner before requesting synchronous host work.
      schedule(tick, 50);
    }
    function wheel(ev) {
      if (dead || doc.hidden || ev.ctrlKey || ev.shiftKey || !ev.deltaY || Math.abs(ev.deltaX || 0) > Math.abs(ev.deltaY)) return;
      const vp = ev.target?.closest?.(VP);
      if (!vp) return;
      if (ev.deltaY > 0 || (active && active.vp !== vp)) { finish(); return; }
      if (active || timer) return;
      pending = { vp, url: win.location.href, conversation: conversation(vp) }; schedule(begin, 160);
    }
    const visibility = () => { if (doc.hidden) finish(); };
    const key = ev => { if (['Escape', 'PageDown', 'End', 'ArrowDown'].includes(ev.key)) finish(); };
    win.addEventListener('wheel', wheel, PASSIVE);
    win.addEventListener('keydown', key, true);
    doc.addEventListener('visibilitychange', visibility);
    return { destroy() {
      dead = true; finish(); win.removeEventListener('wheel', wheel, PASSIVE);
      win.removeEventListener('keydown', key, true);
      doc.removeEventListener('visibilitychange', visibility);
    } };
  }
  return { create };
});
