/* ============================================================
   PaperDeck · registry.js
   插件 / 工具 / 面板 / 样式包 / 快捷键 注册中心
   —— 所有扩展都经由这里进入系统，核心不认识任何具体插件
   ============================================================ */
(function (w) {
  'use strict';
  var PD = (w.PD = w.PD || {});
  var U = PD.util;

  var R = (PD.registry = {
    plugins: Object.create(null),
    tools: Object.create(null),
    panels: Object.create(null),
    packs: Object.create(null),
    scenarios: Object.create(null),
    shortcuts: [],
    hooks: Object.create(null)
  });

  function emit(evt, data) { if (PD.bus) PD.bus.emit(evt, data); }

  /* ---------------- 插件 ---------------- */
  R.registerPlugin = function (def) {
    if (!def || !def.id) {
      console.warn('[PaperDeck] plugin 需要 id');
      return null;
    }
    if (R.plugins[def.id]) {
      console.info('[PaperDeck] 插件已存在，跳过：' + def.id);
      return R.plugins[def.id];
    }
    var plugin = {
      id: def.id,
      name: def.name || def.id,
      version: def.version || '0.0.0',
      author: def.author || '',
      description: def.description || '',
      scenarios: def.scenarios || null,
      stylePacks: def.stylePacks || null,
      enabled: def.enabled !== false,
      setup: def.setup || function () {},
      teardown: def.teardown || null,
      _cleanups: [],
      _tools: [],
      _panels: [],
      _packs: []
    };
    R.plugins[def.id] = plugin;
    emit('plugin:register', plugin);
    return plugin;
  };

  R.enablePlugin = function (id, ctx) {
    var p = R.plugins[id];
    if (!p || p._enabled || !p.enabled) return p;
    try {
      p.setup(ctx);
      p._enabled = true;
      emit('plugin:enabled', p);
    } catch (err) {
      console.error('[PaperDeck] 插件启动失败：' + id, err);
      if (PD.ui) PD.ui.toast('插件「' + p.name + '」启动失败，详见控制台', { kind: 'warn' });
    }
    return p;
  };

  R.disablePlugin = function (id) {
    var p = R.plugins[id];
    if (!p || !p._enabled) return;
    try { if (p.teardown) p.teardown(); } catch (e) { console.warn(e); }
    p._cleanups.forEach(function (fn) { try { fn(); } catch (e) {} });
    p._cleanups = [];
    p._enabled = false;
    emit('plugin:disabled', p);
  };

  R.pluginList = function () {
    return Object.keys(R.plugins).map(function (k) { return R.plugins[k]; });
  };

  /* ---------------- 工具（工具栏按钮） ---------------- */
  R.registerTool = function (def) {
    if (!def || !def.id) return null;
    def.scenarios = def.scenarios || def.scene || ['office', 'classroom'];
    def.order = def.order == null ? 100 : def.order;
    def.group = def.group || 'default';
    R.tools[def.id] = def;
    emit('tool:register', def);
    return def;
  };

  R.toolsFor = function (scene) {
    return Object.keys(R.tools)
      .map(function (k) { return R.tools[k]; })
      .filter(function (t) { return !t.scenarios || t.scenarios.indexOf(scene) >= 0; })
      .sort(function (a, b) { return a.order - b.order; });
  };

  /* ---------------- 侧栏面板 ---------------- */
  R.registerPanel = function (def) {
    if (!def || !def.id) return null;
    def.scenarios = def.scenarios || ['office'];
    def.order = def.order == null ? 100 : def.order;
    R.panels[def.id] = def;
    emit('panel:register', def);
    return def;
  };

  R.panelsFor = function (scene) {
    return Object.keys(R.panels)
      .map(function (k) { return R.panels[k]; })
      .filter(function (p) { return !p.scenarios || p.scenarios.indexOf(scene) >= 0; })
      .sort(function (a, b) { return a.order - b.order; });
  };

  /* ---------------- 样式包 ---------------- */
  R.registerPack = function (pack) {
    if (!pack || !pack.id) return null;
    R.packs[pack.id] = pack;
    emit('pack:register', pack);
    return pack;
  };

  /* ---------------- 场景 ---------------- */
  R.registerScenario = function (def) {
    if (!def || !def.id) return null;
    R.scenarios[def.id] = def;
    emit('scenario:register', def);
    return def;
  };

  /* ---------------- 快捷键 ---------------- */
  /**
   * R.shortcut({ 'Ctrl+Shift+K': fn, 'ArrowRight': fn }, { scene: 'office', plugin: 'x' })
   * key 语法：Mod 代表 Ctrl/⌘；支持 Ctrl Shift Alt 组合，大小写不敏感
   */
  R.shortcut = function (map, opts) {
    opts = opts || {};
    Object.keys(map).forEach(function (combo) {
      R.shortcuts.push({
        combo: combo,
        fn: map[combo],
        scene: opts.scene || opts.scenarios || null,
        plugin: opts.plugin || null,
        desc: opts.desc || null
      });
    });
  };

  R.matchShortcut = function (e, scene) {
    var key = e.key;
    var parts = [];
    if (e.ctrlKey || e.metaKey) parts.push('mod');
    if (e.shiftKey) parts.push('shift');
    if (e.altKey) parts.push('alt');
    var norm = function (k) { return String(k).toLowerCase(); };
    var pressed = parts.concat(norm(key === ' ' ? 'space' : key));
    for (var i = 0; i < R.shortcuts.length; i++) {
      var s = R.shortcuts[i];
      if (s.scene && s.scene.indexOf(scene) < 0) continue;
      var want = s.combo.split('+').map(function (x) {
        var t = norm(x.trim());
        if (t === 'ctrl' || t === 'cmd' || t === 'meta' || t === 'mod' || t === '⌘') return 'mod';
        if (t === 'esc') return 'escape';
        return t;
      });
      var p = pressed.map(function (x) { return x === 'esc' ? 'escape' : x; });
      if (want.length !== p.length) continue;
      var ok = want.every(function (k) { return p.indexOf(k) >= 0; });
      if (ok) return s;
    }
    return null;
  };

  /* ---------------- 钩子（DOM 插槽） ---------------- */
  /**
   * slot 形如 'toolbar:office'、'panel:office:head'、'classbar:right'
   * fn(ctx, mount) 在插槽渲染时调用，自行 append 元素
   */
  R.hook = function (slot, fn, opts) {
    (R.hooks[slot] || (R.hooks[slot] = [])).push({ fn: fn, order: (opts && opts.order) || 100 });
    emit('hook:register', { slot: slot });
  };

  R.runHooks = function (slot, ctx, mount) {
    var list = (R.hooks[slot] || []).slice().sort(function (a, b) { return a.order - b.order; });
    for (var i = 0; i < list.length; i++) {
      try { list[i].fn(ctx, mount); }
      catch (err) { console.error('[PaperDeck] hook 执行失败：' + slot, err); }
    }
    return mount;
  };

  /* ---------------- 样式包应用器 ---------------- */
  var appliedInline = [];

  var Styles = (PD.styles = {
    register: function (pack) { return R.registerPack(pack); },
    list: function () {
      return Object.keys(R.packs).map(function (k) { return R.packs[k]; });
    },
    get: function (id) { return R.packs[id] || null; },
    current: function () { return document.body.getAttribute('data-pack') || 'default'; },

    apply: function (id, opts) {
      var pack = R.packs[id];
      if (!pack) {
        console.warn('[PaperDeck] 未注册的样式包：' + id);
        return false;
      }
      var body = document.body;
      // 清理上一次的内联变量
      appliedInline.forEach(function (k) { body.style.removeProperty(k); });
      appliedInline = [];

      body.setAttribute('data-pack', id);

      if (pack.vars) {
        Object.keys(pack.vars).forEach(function (k) {
          var prop = k.indexOf('--') === 0 ? k : '--pd-' + k;
          body.style.setProperty(prop, pack.vars[k]);
          appliedInline.push(prop);
        });
      }

      if (pack.css) {
        var tag = document.querySelector('style[data-pack-css="' + id + '"]');
        if (!tag) {
          tag = document.createElement('style');
          tag.setAttribute('data-pack-css', id);
          document.head.appendChild(tag);
        }
        tag.textContent = pack.css;
      }

      try { localStorage.setItem('pd:pack', id); } catch (e) {}
      emit('pack:apply', pack);
      return true;
    },

    /** 运行时登记 + 立即应用，便于插件动态换肤 */
    applyVars: function (vars, id) {
      R.registerPack({ id: id || 'tmp', label: id || 'tmp', vars: vars });
      return Styles.apply(id || 'tmp');
    }
  });

})(window);
