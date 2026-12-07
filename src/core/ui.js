/* ============================================================
   PaperDeck · ui.js —— 提示 / 弹窗 / 弹出菜单
   ============================================================ */
(function (w) {
  'use strict';
  var PD = (w.PD = w.PD || {});
  var U = PD.util;

  var UI = (PD.ui = {});

  /* ---------------- Toast ---------------- */
  var toastWrap = null;
  UI.toast = function (msg, opts) {
    opts = opts || {};
    if (!toastWrap) toastWrap = document.getElementById('pd-toasts');
    if (!toastWrap) return;
    var el = U.el('div', 'pd-toast', PD.icon(opts.icon || 'info') + '<span>' + U.escapeHtml(msg) + '</span>');
    if (opts.kind) el.setAttribute('data-kind', opts.kind);
    toastWrap.appendChild(el);
    var life = opts.duration || 2200;
    var remove = function () {
      el.setAttribute('data-leaving', 'true');
      setTimeout(function () { el.remove(); }, 220);
    };
    var t = setTimeout(remove, life);
    el.addEventListener('click', function () { clearTimeout(t); remove(); });
    return remove;
  };

  /* ---------------- Modal ---------------- */
  var modalRoot = null;
  var openModals = [];

  UI.modal = function (cfg) {
    cfg = cfg || {};
    if (!modalRoot) modalRoot = document.getElementById('pd-modal-root');

    var mask = U.el('div', 'pd-modal-mask');
    var box = U.el('div', 'pd-modal');
    if (cfg.width) box.style.setProperty('--w', typeof cfg.width === 'number' ? cfg.width + 'px' : cfg.width);

    var head = U.el('div', 'pd-modal-head');
    head.appendChild(U.el('h3', null, U.escapeHtml(cfg.title || '')));
    var closeBtn = U.el('button', 'pd-btn pd-btn-ghost pd-btn-icon', PD.icon('close'));
    closeBtn.setAttribute('aria-label', '关闭');
    head.appendChild(closeBtn);

    var body = U.el('div', 'pd-modal-body');
    if (typeof cfg.body === 'string') body.innerHTML = cfg.body;
    else if (cfg.body) body.appendChild(cfg.body);

    box.appendChild(head);
    box.appendChild(body);

    var foot = null;
    var api = {
      el: box,
      body: body,
      close: function () {
        mask.remove();
        openModals = openModals.filter(function (m) { return m !== api; });
        if (cfg.onClose) cfg.onClose();
        document.removeEventListener('keydown', onKey, true);
      }
    };

    var actions = cfg.actions || [];
    if (actions.length) {
      foot = U.el('div', 'pd-modal-foot');
      actions.forEach(function (a) {
        var b = U.el('button', 'pd-btn' + (a.primary ? ' pd-btn-primary' : ''), (a.icon ? PD.icon(a.icon) : '') + '<em>' + U.escapeHtml(a.label) + '</em>');
        b.addEventListener('click', function () {
          if (a.onClick) a.onClick(api);
          if (a.close !== false) api.close();
        });
        foot.appendChild(b);
      });
      box.appendChild(foot);
    }

    function onKey(e) {
      if (e.key === 'Escape') { e.stopPropagation(); api.close(); }
    }
    document.addEventListener('keydown', onKey, true);

    closeBtn.addEventListener('click', api.close);
    mask.addEventListener('mousedown', function (e) {
      if (e.target === mask && cfg.maskClose !== false) api.close();
    });

    mask.appendChild(box);
    modalRoot.appendChild(mask);
    openModals.push(api);
    if (cfg.onMount) cfg.onMount(api);
    return api;
  };

  UI.confirm = function (title, message, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var done = false;
      UI.modal({
        title: title,
        width: 420,
        body: '<p style="margin:0;line-height:1.6">' + U.escapeHtml(message) + '</p>',
        actions: [
          { label: opts.cancelText || '取消', onClick: function () { done = true; resolve(false); } },
          {
            label: opts.okText || '确定', primary: true,
            onClick: function () { done = true; resolve(true); }
          }
        ],
        onClose: function () { if (!done) resolve(false); }
      });
    });
  };

  UI.prompt = function (cfg) {
    cfg = cfg || {};
    return new Promise(function (resolve) {
      var wrap = U.el('div');
      wrap.innerHTML =
        (cfg.hint ? '<p style="margin:0 0 10px;color:var(--pd-muted);font-size:12.5px">' + U.escapeHtml(cfg.hint) + '</p>' : '') +
        (cfg.multiline
          ? '<textarea class="pd-textarea" id="pd-prompt-input" placeholder="' + U.escapeHtml(cfg.placeholder || '') + '"></textarea>'
          : '<input class="pd-input" id="pd-prompt-input" placeholder="' + U.escapeHtml(cfg.placeholder || '') + '" />');
      var done = false;
      var m = UI.modal({
        title: cfg.title || '输入',
        width: cfg.width || 460,
        body: wrap,
        actions: [
          { label: '取消', onClick: function () { done = true; resolve(null); } },
          {
            label: cfg.okText || '确定', primary: true,
            onClick: function () {
              var v = wrap.querySelector('#pd-prompt-input').value;
              done = true;
              resolve(v);
            }
          }
        ],
        onClose: function () { if (!done) resolve(null); },
        onMount: function () {
          var input = wrap.querySelector('#pd-prompt-input');
          if (cfg.value) input.value = cfg.value;
          setTimeout(function () { input.focus(); input.select && input.select(); }, 40);
          input.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' && !cfg.multiline) {
              e.preventDefault();
              m.el.querySelector('.pd-modal-foot .pd-btn-primary').click();
            }
          });
        }
      });
    });
  };

  /* ---------------- Popover ---------------- */
  var openPop = null;
  UI.popover = function (button, panel, opts) {
    opts = opts || {};
    var isOpen = panel.getAttribute('data-open') === 'true';
    UI.closePopovers();
    if (isOpen && !opts.forceOpen) return;
    panel.setAttribute('data-open', 'true');
    openPop = { panel: panel, button: button };
    if (opts.onOpen) opts.onOpen(panel);
    setTimeout(function () {
      document.addEventListener('mousedown', onDocDown, true);
      document.addEventListener('keydown', onEsc, true);
    }, 0);
    function onDocDown(e) {
      if (panel.contains(e.target) || (button && button.contains(e.target))) return;
      UI.closePopovers();
    }
    function onEsc(e) {
      if (e.key === 'Escape') UI.closePopovers();
    }
    panel._cleanup = function () {
      document.removeEventListener('mousedown', onDocDown, true);
      document.removeEventListener('keydown', onEsc, true);
    };
  };
  UI.closePopovers = function () {
    U.qsa('.pd-pop[data-open="true"]').forEach(function (p) {
      p.setAttribute('data-open', 'false');
      if (p._cleanup) { p._cleanup(); p._cleanup = null; }
    });
    openPop = null;
  };

  /* ---------------- 全屏 ---------------- */
  UI.toggleFullscreen = function () {
    var d = document;
    if (!d.fullscreenElement && !d.webkitFullscreenElement) {
      var el = d.documentElement;
      (el.requestFullscreen || el.webkitRequestFullscreen || function () {}).call(el);
    } else {
      (d.exitFullscreen || d.webkitExitFullscreen || function () {}).call(d);
    }
  };

  UI.isFullscreen = function () {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  };

})(window);
