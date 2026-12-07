/* ============================================================
   PaperDeck · api.js —— 对外 API（window.PDFStudio）
   插件 / 样式包 / 外部页面都通过这一个门面与内核交互，
   不直接触碰内部 DOM 结构。
   ============================================================ */
(function (w) {
  'use strict';
  var PD = (w.PD = w.PD || {});
  var U = PD.util;
  var R = PD.registry;

  var VERSION = '1.0.0';
  var readyResolve;
  var ready = new Promise(function (res) { readyResolve = res; });

  function app() { return PD.app; }
  function viewer() { return PD.app && PD.app.viewer; }
  function annos() { return PD.app && PD.app.annos; }

  /* ---------------- 插件上下文 ---------------- */
  function makeContext(plugin) {
    var cleanups = [];
    var ctx = {
      id: plugin.id,
      name: plugin.name,
      version: plugin.version,
      api: API,
      bus: PD.bus,
      util: U,
      ui: PD.ui,
      icon: PD.icon,
      toast: PD.ui.toast,

      get plugin() { return plugin; },
      get viewer() { return viewer(); },
      get annos() { return annos(); },
      get scene() { return PD.app ? PD.app.scene : 'office'; },
      get doc() { return viewer() && viewer().doc; },

      registerTool: function (def) {
        def.plugin = plugin.id;
        var t = R.registerTool(def);
        cleanups.push(function () { delete R.tools[def.id]; });
        return t;
      },
      registerPanel: function (def) {
        def.plugin = plugin.id;
        var p = R.registerPanel(def);
        cleanups.push(function () { delete R.panels[def.id]; });
        return p;
      },
      registerStylePack: function (pack) {
        pack.plugin = plugin.id;
        var p = PD.styles.register(pack);
        cleanups.push(function () { delete R.packs[pack.id]; });
        return p;
      },
      registerShortcut: function (map, opts2) {
        R.shortcut(map, Object.assign({ plugin: plugin.id }, opts2 || {}));
      },
      hook: function (slot, fn, opts2) {
        var entry = R.hook(slot, function (c, mount) {
          var res = fn.call(plugin, c, mount);
          if (typeof res === 'function') cleanups.push(res);
        }, opts2);
        return entry;
      },
      on: function (evt, fn) { return PD.bus.on(evt, fn); },
      onCleanup: function (fn) { cleanups.push(fn); },
      exportGate: function (name) {
        return PD.app && PD.app.hasPlugin(name);
      }
    };
    Object.defineProperty(ctx, '_cleanups', { value: cleanups });
    return ctx;
  }

  /* ---------------- 门面 ---------------- */
  var API = {
    version: VERSION,
    ready: ready,
    bus: PD.bus,
    util: U,
    ui: PD.ui,
    icon: PD.icon,

    get app() { return app(); },
    get viewer() { return viewer(); },
    get annotations() { return annos(); },

    /* —— 事件 —— */
    on: function (evt, fn) { return PD.bus.on(evt, fn); },
    once: function (evt, fn) { return PD.bus.once(evt, fn); },
    off: function (evt, fn) { PD.bus.off(evt, fn); },
    emit: function (evt, data) { PD.bus.emit(evt, data); },

    /* —— 注册 —— */
    plugin: function (def) {
      var p = R.registerPlugin(def);
      if (p && PD.app && PD.app.ready && p.scenarios) {
        // 场景相关的插件延迟到首次启用该场景时启动
        if (p.scenarios.indexOf(PD.app.scene) >= 0) R.enablePlugin(p.id, makeContext(p));
      } else if (p && PD.app && PD.app.ready) {
        R.enablePlugin(p.id, makeContext(p));
      }
      return p;
    },
    registerTool: function (def) { return R.registerTool(def); },
    registerPanel: function (def) { return R.registerPanel(def); },
    registerStylePack: function (pack) { return PD.styles.register(pack); },
    registerScenario: function (def) { return R.registerScenario(def); },
    shortcut: function (map, opts) { R.shortcut(map, opts); },
    hook: function (slot, fn, opts) { return R.hook(slot, fn, opts); },

    styles: PD.styles,
    registry: R,

    /* —— 文档 —— */
    open: function (src) { return PD.app.openSource(src); },
    close: function () { return PD.app.closeDocument(); },

    doc: {
      info: function () {
        var v = viewer();
        if (!v || !v.doc) return null;
        return {
          name: v.fileName,
          pages: v.numPages,
          fingerprint: v.fingerprint(),
          rotation: v.rotation,
          scale: v.scale,
          layout: v.layout
        };
      },
      text: function (n) { return viewer() ? viewer().getPageText(n) : Promise.resolve(''); },
      search: function (q, opts) { return viewer() ? viewer().search(q, opts) : Promise.resolve([]); },
      gotoPage: function (n, opts) { if (viewer()) viewer().gotoPage(n, opts); },
      next: function () { if (viewer()) viewer().next(); },
      prev: function () { if (viewer()) viewer().prev(); },
      thumb: function (n, canvas, width) { return viewer() ? viewer().renderThumb(n, canvas, width) : null; }
    },

    /* —— 视图 —— */
    view: {
      get page() { return viewer() ? viewer().currentPage : 0; },
      get pages() { return viewer() ? viewer().numPages : 0; },
      get scale() { return viewer() ? viewer().scale : 1; },
      zoomTo: function (s, opts) { if (viewer()) viewer().setScale(s, opts); },
      zoomBy: function (f, anchor) { if (viewer()) viewer().zoomBy(f, anchor); },
      zoomIn: function () { if (viewer()) viewer().zoomBy(1.18); },
      zoomOut: function () { if (viewer()) viewer().zoomBy(1 / 1.18); },
      fitWidth: function () { if (viewer()) viewer().fitWidth(); },
      fitPage: function () { if (viewer()) viewer().fitPage(); },
      rotate: function (deg) { if (viewer()) viewer().rotate(deg || 90); },
      layout: function (mode) { if (viewer()) viewer().setLayout(mode); },
      panMode: function (on) { if (viewer()) viewer().setPanMode(on); }
    },

    /* —— 批注 —— */
    anno: {
      list: function (page) { var a = annos(); if (!a) return []; return page ? a.byPage(page) : a.items.slice(); },
      count: function () { return annos() ? annos().count() : 0; },
      add: function (item) { return annos() ? annos().add(item) : null; },
      remove: function (id) { if (annos()) annos().remove(id); },
      clearPage: function (n) { return annos() ? annos().clearPage(n) : 0; },
      clearAll: function () { return annos() ? annos().clearAll() : 0; },
      note: function (text, page, at) { return annos() ? annos().addNote(text, page, at) : null; },
      undo: function () { return annos() ? annos().undo() : false; },
      redo: function () { return annos() ? annos().redo() : false; },
      setTool: function (t) { if (annos()) annos().setTool(t); },
      setColor: function (c) { if (annos()) annos().setColor(c); },
      setWidth: function (nw) { if (annos()) annos().setWidth(nw); },
      get color() { return annos() ? annos().color : null; },
      get tool() { return annos() ? annos().tool : null; }
    },

    /* —— 场景 —— */
    scene: {
      current: function () { return PD.app ? PD.app.scene : null; },
      switch: function (id) { if (PD.app) PD.app.setScene(id); },
      list: function () { return Object.keys(R.scenarios); }
    },

    /* —— 侧栏面板 —— */
    panel: {
      show: function (id) { if (PD.app) PD.app.showPanel(id); },
      hide: function () { if (PD.app) PD.app.hidePanel(); },
      get current() { return PD.app ? PD.app.activePanel : null; }
    },

    /* —— 导出 —— */
    export: {
      pdf: function (opts) { return PD.app.exportPDF(opts); },
      json: function () { return PD.app.exportJSON(); },
      markdown: function () { return PD.app.exportMarkdown(); },
      png: function (page, scale) { return PD.exporters.pagePNG(viewer(), page || 1, scale); }
    },

    /* —— 其它 —— */
    toast: PD.ui.toast,
    modal: PD.ui.modal,
    toggleFullscreen: PD.ui.toggleFullscreen,
    stylePack: function (id) { return PD.styles.apply(id); },

    state: {
      get: function () { return PD.app ? PD.app.getState() : null; },
      set: function (patch) { if (PD.app) PD.app.setState(patch); }
    },

    /* —— 内部：插件装载 —— */
    _context: makeContext,
    _resolveReady: function () { readyResolve(API); },
    _loadPlugins: null
  };

  w.PDFStudio = API;
  PD.api = API;

})(window);
