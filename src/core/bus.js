/* ============================================================
   PaperDeck · bus.js
   事件总线 + 通用工具（无依赖，最先加载）
   ============================================================ */
(function (w) {
  'use strict';

  var PD = (w.PD = w.PD || {});

  /* ---------------- 事件总线 ---------------- */
  function Bus() {
    this._map = Object.create(null);
  }
  Bus.prototype.on = function (evt, fn, ctx) {
    if (typeof fn !== 'function') return function () {};
    (this._map[evt] || (this._map[evt] = [])).push({ fn: fn, ctx: ctx, once: false });
    var self = this;
    return function () { self.off(evt, fn); };
  };
  Bus.prototype.once = function (evt, fn, ctx) {
    var self = this;
    var off = this.on(evt, function () {
      off();
      fn.apply(ctx || this, arguments);
    });
    return off;
  };
  Bus.prototype.off = function (evt, fn) {
    var list = this._map[evt];
    if (!list) return;
    if (!fn) { delete this._map[evt]; return; }
    this._map[evt] = list.filter(function (h) { return h.fn !== fn; });
  };
  Bus.prototype.emit = function (evt, payload) {
    var list = this._map[evt];
    var any = this._map['*'];
    if (!list && !any) return;
    var snapshot = (list || []).slice();
    for (var i = 0; i < snapshot.length; i++) {
      try { snapshot[i].fn.call(snapshot[i].ctx, payload); }
      catch (err) { console.error('[PaperDeck] listener error on "' + evt + '"', err); }
    }
    if (any) {
      for (var j = 0; j < any.length; j++) {
        try { any[j].fn.call(any[j].ctx, { type: evt, payload: payload }); }
        catch (err2) { console.error('[PaperDeck] wildcard listener error', err2); }
      }
    }
  };
  Bus.prototype.clear = function () { this._map = Object.create(null); };
  PD.Bus = Bus;

  /** 全局单例：内核各模块都从这里收发消息 */
  PD.bus = new Bus();

  /* ---------------- 工具 ---------------- */
  var U = (PD.util = {});

  U.clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  U.lerp = function (a, b, t) { return a + (b - a) * t; };

  U.uid = function (prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  };

  U.debounce = function (fn, wait) {
    var t = 0;
    return function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, wait);
    };
  };

  /** rAF 节流：一帧最多执行一次，且使用「最新」参数 */
  U.raf = function (fn) {
    var ticking = false, lastArgs = null, self = null;
    return function () {
      lastArgs = arguments; self = this;
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        ticking = false;
        fn.apply(self, lastArgs);
      });
    };
  };

  U.throttle = function (fn, wait) {
    var last = 0, timer = 0;
    return function () {
      var now = Date.now(), args = arguments, self = this;
      var remain = wait - (now - last);
      if (remain <= 0) {
        last = now;
        fn.apply(self, args);
      } else if (!timer) {
        timer = setTimeout(function () {
          timer = 0; last = Date.now(); fn.apply(self, args);
        }, remain);
      }
    };
  };

  U.escapeHtml = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  U.formatTime = function (ts) {
    var d = new Date(ts || Date.now());
    var p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return p(d.getHours()) + ':' + p(d.getMinutes());
  };

  U.formatDate = function (ts) {
    var d = new Date(ts || Date.now());
    var p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  };

  U.formatBytes = function (n) {
    if (!n) return '0 B';
    var u = ['B', 'KB', 'MB', 'GB'], i = Math.floor(Math.log(n) / Math.log(1024));
    return (n / Math.pow(1024, i)).toFixed(i ? 1 : 0) + ' ' + u[i];
  };

  U.download = function (blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
      a.remove();
    }, 2000);
  };

  U.downloadJSON = function (data, filename) {
    U.download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), filename);
  };

  U.downloadText = function (text, filename, mime) {
    U.download(new Blob([text], { type: mime || 'text/plain;charset=utf-8' }), filename);
  };

  U.el = function (tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  };

  U.qs = function (sel, root) { return (root || document).querySelector(sel); };
  U.qsa = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  U.colorAlpha = function (hex, alpha) {
    var h = String(hex || '#000').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    if (isNaN(n)) return 'rgba(0,0,0,' + alpha + ')';
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + alpha + ')';
  };

  /** 距离点到线段 */
  U.distToSegment = function (px, py, x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1;
    var len2 = dx * dx + dy * dy;
    var t = len2 ? ((px - x1) * dx + (py - y1) * dy) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    var qx = x1 + t * dx, qy = y1 + t * dy;
    return Math.hypot(px - qx, py - qy);
  };

  /**
   * 归一化坐标 → 视图坐标（按旋转）
   * 批注始终以「未旋转页面」为基准存储，旋转只影响显示。
   */
  U.rotForward = function (p, rot) {
    switch (((rot % 360) + 360) % 360) {
      case 90: return { x: 1 - p.y, y: p.x };
      case 180: return { x: 1 - p.x, y: 1 - p.y };
      case 270: return { x: p.y, y: 1 - p.x };
      default: return { x: p.x, y: p.y };
    }
  };
  U.rotBackward = function (p, rot) {
    switch (((rot % 360) + 360) % 360) {
      case 90: return { x: p.y, y: 1 - p.x };
      case 180: return { x: 1 - p.x, y: 1 - p.y };
      case 270: return { x: 1 - p.y, y: p.x };
      default: return { x: p.x, y: p.y };
    }
  };

  U.supportsPassive = (function () {
    var ok = false;
    try {
      var opts = Object.defineProperty({}, 'passive', { get: function () { ok = true; } });
      w.addEventListener('pd-test', null, opts);
    } catch (e) {}
    return ok;
  })();

  U.isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  U.modKeyLabel = U.isMac ? '⌘' : 'Ctrl';

})(window);
