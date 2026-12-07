/* ============================================================
   PaperDeck · app.js —— 装配线
   把内核、场景、插件、UI 拼成一台机器，并负责：
     · 打开文档（拖放 / 选择 / URL / 示例）
     · 场景与模式切换
     · 快捷键、导出、帮助
     · 插件装载与样式包记忆
   ============================================================ */
(function (w) {
  'use strict';
  var PD = (w.PD = w.PD || {});
  var U = PD.util;
  var R = PD.registry;
  var UI = PD.ui;

  var DEFAULT_PLUGINS = [
    'plugins/speaker-notes.js',
    'plugins/text-insight.js',
    'plugins/stamp-note.js',
    'plugins/brand-packs.js'
  ];

  function App() {
    this.scene = 'office';
    this.mode = 'reading';
    this.activePanel = 'toc';
    this.bytes = null;
    this.ready = false;
    this.state = { pack: 'default', panel: 'toc', mode: 'reading', scene: 'office' };
    this._impls = { office: PD.ScenarioOffice, classroom: PD.ScenarioClassroom };
  }

  /* ============================================================
     启动
     ============================================================ */
  App.prototype.boot = function () {
    var self = this;

    // pdf.js worker
    if (typeof pdfjsLib !== 'undefined') {
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
    } else {
      console.error('[PaperDeck] pdf.js 未加载');
    }

    this.viewer = new PD.Viewer({
      viewport: document.getElementById('pd-viewport'),
      pagesEl: document.getElementById('pd-pages'),
      bus: PD.bus
    });
    this.annos = new PD.Annotations(this.viewer);
    this.annos.setEnabled(false);

    this.bindChrome();
    this.bindBus();
    this.bindKeys();
    this.bindDrop();
    this.registerBuiltinPacks();
    this.restoreState();

    PD.mountIcons(document);

    // 场景首次挂载
    this.scene = this.state.scene || 'office';
    document.body.setAttribute('data-scene', this.scene);
    U.qsa('[data-scene-btn]').forEach(function (b) {
      b.setAttribute('aria-selected', String(b.getAttribute('data-scene-btn') === self.scene));
    });
    var impl = this._impls[this.scene];
    if (impl && impl.mount) impl.mount(this);

    this.loadPlugins().then(function () {
      self.enablePlugins(self.scene);
      self.ready = true;
      document.body.setAttribute('data-boot', 'ready');
      PD.api._resolveReady();
      self.handleUrlParams();
      setTimeout(function () { self.refreshAll(); }, 30);
    });
  };

  /* ============================================================
     顶栏 / 通用 UI
     ============================================================ */
  App.prototype.bindChrome = function () {
    var self = this;

    document.querySelectorAll('[data-scene-btn]').forEach(function (b) {
      b.addEventListener('click', function () { self.setScene(b.getAttribute('data-scene-btn')); });
    });

    document.getElementById('pd-open-btn').addEventListener('click', function () { self.pickFile(); });
    document.getElementById('pd-full-btn').addEventListener('click', function () {
      UI.toggleFullscreen();
      setTimeout(function () { self.refreshAll(); }, 240);
    });
    document.getElementById('pd-help-btn').addEventListener('click', function () { self.showHelp(); });

    // 样式包
    var packBtn = document.getElementById('pd-pack-btn');
    var packPop = document.getElementById('pd-pack-pop');
    packBtn.addEventListener('click', function () {
      self.renderPackPop(packPop);
      UI.popover(packBtn, packPop, { forceOpen: true });
    });

    // 插件
    var pluginBtn = document.getElementById('pd-plugin-btn');
    var pluginPop = document.getElementById('pd-plugin-pop');
    pluginBtn.addEventListener('click', function () {
      self.renderPluginPop(pluginPop);
      UI.popover(pluginBtn, pluginPop, { forceOpen: true });
    });

    // 文件选择
    var input = document.getElementById('pd-file-input');
    input.addEventListener('change', function () {
      if (input.files && input.files[0]) self.openFile(input.files[0]);
      input.value = '';
    });

    // 空态按钮
    document.getElementById('pd-empty').addEventListener('click', function (e) {
      var b = e.target.closest('[data-empty-act]');
      if (!b) return;
      if (b.getAttribute('data-empty-act') === 'open') self.pickFile();
      else self.openDemo();
    });

    // 全屏变化
    document.addEventListener('fullscreenchange', function () {
      var btn = document.getElementById('pd-full-btn');
      if (btn) btn.innerHTML = PD.icon(UI.isFullscreen() ? 'shrink' : 'expand');
      setTimeout(function () { self.viewer._measure(); self.viewer._schedule(true); }, 120);
    });
  };

  App.prototype.bindBus = function () {
    var self = this;

    PD.bus.on('doc:open', function (d) {
      document.getElementById('pd-doc-name').textContent = d.name;
      document.getElementById('pd-doc-sub').textContent = d.pages + ' 页 · 正在解析…';
      document.getElementById('pd-empty').hidden = true;
      self.annos.setEnabled(true);
    });

    PD.bus.on('doc:loaded', function (d) {
      document.getElementById('pd-doc-sub').textContent =
        d.pages + ' 页 · ' + (self.scene === 'classroom' ? '讲台模式' : '办公模式');
      var impl = self._impls[self.scene];
      if (impl && impl.onDocLoaded) impl.onDocLoaded(self);
      self.viewer.gotoPage(1, { instant: true });
      PD.bus.emit('page:change', { page: 1, total: d.pages, dir: 'next' });
      self.refreshAll();
      UI.toast('已打开《' + d.name + '》，共 ' + d.pages + ' 页', { kind: 'ok', duration: 1800 });
    });

    PD.bus.on('page:change', function (p) {
      var impl = self._impls[self.scene];
      if (impl && impl.onPageChange) impl.onPageChange(self, p);
      if (self.scene === 'office' && self.mode === 'editing') {
        self.annos.setEnabled(true);
      }
    });

    PD.bus.on('zoom:change', function (z) {
      var impl = self._impls[self.scene];
      if (impl && impl.onZoomChange) impl.onZoomChange(self, z);
    });

    PD.bus.on('page:render', function () {
      if (self._pendingHighlight) {
        var q = self._pendingHighlight;
        self._pendingHighlight = null;
        self.viewer.highlightQuery(q);
      }
    });

    PD.bus.on('annotation:add', function () { self.syncStats(); });
    PD.bus.on('annotation:remove', function () { self.syncStats(); });
    PD.bus.on('annotation:clear', function () { self.syncStats(); });
    PD.bus.on('annotations:loaded', function () { self.syncStats(); });
    PD.bus.on('history:change', function () {
      var impl = self._impls[self.scene];
      if (impl && impl.refresh) impl.refresh(self);
    });
    PD.bus.on('tool:change', function () {
      var impl = self._impls[self.scene];
      if (impl && impl.refresh) impl.refresh(self);
    });
    PD.bus.on('layout:change', function () {
      var impl = self._impls[self.scene];
      if (impl && impl.refresh) impl.refresh(self);
    });
    PD.bus.on('plugin:enabled', function () {
      self.renderPluginTools();
    });
  };

  App.prototype.syncStats = function () {
    var stat = document.getElementById('pd-anno-stat');
    if (stat) stat.textContent = '批注 ' + this.annos.count() + ' 条';
  };

  /* ============================================================
     场景 / 模式
     ============================================================ */
  App.prototype.setScene = function (id) {
    if (!this._impls[id] || id === this.scene) return;
    var prev = this._impls[this.scene];
    if (prev && prev.unmount) prev.unmount(this);
    this.scene = id;
    document.body.setAttribute('data-scene', id);
    U.qsa('[data-scene-btn]').forEach(function (b) {
      b.setAttribute('aria-selected', String(b.getAttribute('data-scene-btn') === id));
    });
    var impl = this._impls[id];
    if (impl && impl.mount) impl.mount(this);
    this.enablePlugins(id);
    this.state.scene = id;
    this.persistState();
    this.refreshAll();
    // 场景换壳后视口尺寸变了，重新适配一次
    var self = this;
    requestAnimationFrame(function () { if (self.viewer) self.viewer.refit(); });
    PD.bus.emit('scenario:change', id);
    UI.toast(id === 'classroom' ? '讲台模式：底部是批注条，手势左右翻页' : '办公模式：左侧目录 / 缩略图 / 搜索 / 批注',
      { duration: 2400 });
  };

  App.prototype.setMode = function (mode) {
    if (mode !== 'reading' && mode !== 'editing') return;
    this.mode = mode;
    this.state.mode = mode;
    document.body.setAttribute('data-mode', mode);
    this.annos.setEnabled(mode === 'editing');
    if (mode === 'reading') this.annos.setTool(null);
    var impl = this._impls[this.scene];
    if (impl && impl.refresh) impl.refresh(this);
    this.persistState();
    UI.toast(mode === 'editing' ? '修改模式：选个工具就可以在页面上标注' : '阅读模式：专注阅读', { duration: 1600 });
  };

  /* ============================================================
     打开文档
     ============================================================ */
  App.prototype.pickFile = function () {
    document.getElementById('pd-file-input').click();
  };

  App.prototype.openFile = function (file) {
    var self = this;
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      UI.toast('请选择 PDF 文件', { kind: 'warn' });
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var bytes = new Uint8Array(reader.result);
      self.bytes = bytes; // 供导出使用
      self.openBytes(bytes, file.name, file.size);
    };
    reader.onerror = function () { UI.toast('文件读取失败', { kind: 'warn' }); };
    reader.readAsArrayBuffer(file);
  };

  App.prototype.openBytes = function (bytes, name, size) {
    var self = this;
    var copy = bytes.slice(0); // pdf.js 会接管 buffer，复制一份自留
    return this.viewer.load({ data: copy, name: name, size: size }).catch(function (err) {
      self._handleLoadError(err, { data: bytes, name: name, size: size });
    });
  };

  App.prototype.openUrl = function (url, name) {
    var self = this;
    this.bytes = null;
    this.lastUrl = url;
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.arrayBuffer();
    }).then(function (buf) {
      var bytes = new Uint8Array(buf);
      self.bytes = bytes;
      return self.openBytes(bytes, name || url.split('/').pop(), bytes.byteLength);
    }).catch(function () {
      // 跨域取不到字节时，退化为 URL 直连（此时不支持导出 PDF）
      return self.viewer.load({ url: url, name: name || url.split('/').pop() })
        .catch(function (err) { self._handleLoadError(err, { url: url, name: name }); });
    });
  };

  App.prototype.openDemo = function () {
    this.openUrl('sample/demo-course.pdf', '示例课件-demo-course.pdf');
  };

  App.prototype._handleLoadError = function (err, src) {
    var self = this;
    if (err && err.name === 'PasswordException') {
      UI.prompt({
        title: '文档已加密',
        hint: '请输入打开密码',
        placeholder: '密码',
        width: 380
      }).then(function (pwd) {
        if (!pwd) return;
        var s = Object.assign({}, src, { password: pwd });
        self.viewer.load(s).catch(function (e) { self._handleLoadError(e, src); });
      });
      return;
    }
    console.error('[PaperDeck] 文档加载失败', err);
    UI.toast('文档打开失败：' + (err && err.message ? err.message : '未知错误'), { kind: 'warn', duration: 4000 });
  };

  App.prototype.closeDocument = function () {
    this.viewer.destroyDoc();
    this.bytes = null;
    document.getElementById('pd-empty').hidden = false;
    document.getElementById('pd-doc-name').textContent = '未打开文档';
    document.getElementById('pd-doc-sub').textContent = '拖入 PDF，或点击「打开」';
    this.annos.setEnabled(false);
  };

  App.prototype.handleUrlParams = function () {
    var q = new URLSearchParams(location.search);
    if (q.get('pack')) PD.styles.apply(q.get('pack'));
    if (q.get('scene')) this.setScene(q.get('scene'));
    var doc = q.get('doc');
    if (doc) this.openUrl(doc);
  };

  /* ============================================================
     插件
     ============================================================ */
  App.prototype.loadPlugins = function () {
    var files = DEFAULT_PLUGINS;
    var self = this;
    return fetch('plugins/manifest.json')
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (manifest) {
        if (manifest && Array.isArray(manifest.plugins)) files = manifest.plugins;
        return Promise.all(files.map(function (f) { return self.loadScript(f); }));
      })
      .catch(function () { return null; });
  };

  App.prototype.loadScript = function (src) {
    return new Promise(function (resolve) {
      var s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = function () { resolve(true); };
      s.onerror = function () {
        console.warn('[PaperDeck] 插件加载失败：' + src);
        resolve(false);
      };
      document.head.appendChild(s);
    });
  };

  App.prototype.enablePlugins = function (scene) {
    var self = this;
    R.pluginList().forEach(function (p) {
      if (p._enabled) return;
      if (p.scenarios && p.scenarios.indexOf(scene) < 0) return;
      if (!p.enabled) return;
      if (self._disabledPlugins && self._disabledPlugins[p.id]) return;
      R.enablePlugin(p.id, PD.api._context(p));
    });
    this.renderPluginTools();
  };

  App.prototype.hasPlugin = function (id) { return !!R.plugins[id]; };

  App.prototype.renderPluginTools = function () {
    var self = this;
    ['office', 'classroom'].forEach(function (scene) {
      var slot = document.querySelector('[data-plugin-tools="' + scene + '"]');
      if (!slot) return;
      slot.innerHTML = '';
      var list = R.toolsFor(scene);
      if (!list.length) { slot.style.display = 'none'; return; }
      slot.style.display = '';
      list.forEach(function (t) {
        var btn = U.el('button', scene === 'classroom' ? 'pd-cbtn' : 'pd-tbtn',
          PD.icon(t.icon || 'plug') + (t.label ? '<span>' + U.escapeHtml(t.label) + '</span>' : ''));
        btn.title = t.title || t.label || t.id;
        btn.setAttribute('data-plugin-tool', t.id);
        btn.addEventListener('click', function (e) {
          try {
            if (t.onClick) t.onClick({ api: PD.api, event: e, scene: scene });
          } catch (err) {
            console.error('[PaperDeck] 工具执行失败：' + t.id, err);
            UI.toast('工具「' + (t.label || t.id) + '」出错', { kind: 'warn' });
          }
        });
        slot.appendChild(btn);
      });
    });
  };

  /* ============================================================
     侧栏 / 面板
     ============================================================ */
  App.prototype.showPanel = function (id) {
    this.activePanel = id;
    this.state.panel = id;
    var side = document.getElementById('pd-side');
    if (side) side.removeAttribute('data-collapsed');
    U.qsa('[data-panel-tab]').forEach(function (t) {
      t.setAttribute('aria-selected', String(t.getAttribute('data-panel-tab') === id));
    });
    U.qsa('[data-panel-body]').forEach(function (b) {
      b.setAttribute('data-active', String(b.getAttribute('data-panel-body') === id));
    });
    this.persistState();
  };

  App.prototype.hidePanel = function () {
    var side = document.getElementById('pd-side');
    if (side) side.setAttribute('data-collapsed', 'true');
  };

  App.prototype.toggleSide = function () {
    var side = document.getElementById('pd-side');
    if (!side) return;
    if (side.getAttribute('data-collapsed') === 'true') this.showPanel(this.activePanel || 'toc');
    else this.hidePanel();
  };

  App.prototype.gotoOutline = function (item) {
    var v = this.viewer;
    var dest = item.dest;
    var self = this;
    var go = function (pageIndex) { v.gotoPage(pageIndex + 1); };
    if (typeof dest === 'string') {
      v.doc.getDestination(dest).then(function (d) {
        if (d && d[0] != null) return v.doc.getPageIndex(d[0]);
        return 0;
      }).then(go).catch(function () {});
    } else if (Array.isArray(dest) && dest[0] != null) {
      v.doc.getPageIndex(dest[0]).then(go).catch(function () {});
    }
  };

  /* ============================================================
     导出
     ============================================================ */
  App.prototype.showExportMenu = function (anchor) {
    var self = this;
    var pop = document.getElementById('pd-export-pop');
    if (!pop) {
      pop = U.el('div', 'pd-pop');
      pop.id = 'pd-export-pop';
      document.querySelector('.pd-app').appendChild(pop);
      pop.style.position = 'fixed';
      pop.style.zIndex = 120;
    }
    pop.innerHTML =
      '<div class="pd-pop-title">导出</div>' +
      '<button class="pd-pop-item" data-exp="pdf">' + PD.icon('download') + '<span>批注后的 PDF<i>覆盖层栅格化，中文手写都保真</i></span></button>' +
      '<button class="pd-pop-item" data-exp="json">' + PD.icon('code') + '<span>批注数据 JSON<i>可再导入 / 交给插件处理</i></span></button>' +
      '<button class="pd-pop-item" data-exp="md">' + PD.icon('note') + '<span>批注清单 Markdown<i>按页整理，适合贴到文档里</i></span></button>' +
      '<button class="pd-pop-item" data-exp="png">' + PD.icon('share') + '<span>当前页 PNG<i>含批注，适合发群</i></span></button>';

    var r = anchor.getBoundingClientRect();
    pop.style.left = Math.min(w.innerWidth - 280, r.left) + 'px';
    pop.style.top = Math.max(8, r.top - 268) + 'px';
    pop.setAttribute('data-open', 'true');

    var close = function (e) {
      if (pop.contains(e.target) || anchor.contains(e.target)) return;
      pop.setAttribute('data-open', 'false');
      document.removeEventListener('pointerdown', close, true);
    };
    setTimeout(function () { document.addEventListener('pointerdown', close, true); }, 0);

    pop.querySelectorAll('[data-exp]').forEach(function (b) {
      b.addEventListener('click', function () {
        pop.setAttribute('data-open', 'false');
        var kind = b.getAttribute('data-exp');
        if (kind === 'pdf') self.exportPDF();
        if (kind === 'json') self.exportJSON();
        if (kind === 'md') self.exportMarkdown();
        if (kind === 'png') self.exportPNG();
      });
    });
  };

  App.prototype.exportPDF = function (opts) {
    var self = this;
    opts = opts || {};
    if (!this.viewer.doc) { UI.toast('先打开一份 PDF 吧'); return Promise.resolve(); }
    if (!this.annos.count()) { UI.toast('还没有批注可以导出', { kind: 'warn' }); return Promise.resolve(); }
    if (!this.bytes) {
      UI.toast('当前文档是 URL 载入的，请先下载到本地再打开才能导出', { kind: 'warn', duration: 3600 });
      return Promise.resolve();
    }
    var t = UI.toast('正在生成 PDF…', { duration: 60000, icon: 'download' });
    return PD.exporters.annotatedPDF(this.viewer, this.annos, {
      bytes: this.bytes,
      flattenNotes: opts.flattenNotes !== false,
      onProgress: function (p) {}
    }).then(function (blob) {
      var name = (self.viewer.fileName || 'document').replace(/\.pdf$/i, '');
      U.download(blob, name + '-已批注.pdf');
      t();
      UI.toast('已导出批注 PDF（' + U.formatBytes(blob.size) + '）', { kind: 'ok', duration: 2600 });
      PD.bus.emit('export:pdf', { size: blob.size });
      return blob;
    }).catch(function (err) {
      t();
      console.error(err);
      UI.toast('导出失败：' + err.message, { kind: 'warn', duration: 3600 });
    });
  };

  App.prototype.exportJSON = function () {
    if (!this.viewer.doc) return;
    var blob = PD.exporters.annotationsJSON(this.viewer, this.annos);
    U.download(blob, (this.viewer.fileName || 'doc').replace(/\.pdf$/i, '') + '-批注.json');
    UI.toast('已导出批注 JSON', { kind: 'ok' });
    PD.bus.emit('export:json', {});
  };

  App.prototype.exportMarkdown = function () {
    if (!this.viewer.doc) return;
    if (!this.annos.count()) { UI.toast('还没有批注', { kind: 'warn' }); return; }
    var blob = PD.exporters.annotationsMarkdown(this.viewer, this.annos);
    U.download(blob, (this.viewer.fileName || 'doc').replace(/\.pdf$/i, '') + '-批注清单.md');
    UI.toast('已导出批注清单', { kind: 'ok' });
    PD.bus.emit('export:markdown', {});
  };

  App.prototype.exportPNG = function () {
    var self = this;
    var p = this.viewer.currentPage;
    PD.exporters.pagePNG(this.viewer, p, 2).then(function (blob) {
      if (!blob) throw new Error('导出失败');
      U.download(blob, (self.viewer.fileName || 'doc').replace(/\.pdf$/i, '') + '-P' + p + '.png');
      UI.toast('已导出第 ' + p + ' 页图片', { kind: 'ok' });
    }).catch(function (err) { UI.toast(err.message, { kind: 'warn' }); });
  };

  /* ============================================================
     样式包 / 插件弹层
     ============================================================ */
  App.prototype.registerBuiltinPacks = function () {
    var packs = [
      { id: 'default', label: '清爽白', desc: '默认 · 办公首选', swatch: ['#ffffff', '#2f6fed'] },
      { id: 'sepia', label: '复古纸', desc: '长时间阅读不刺眼', swatch: ['#fdf8ec', '#a2662f'] },
      { id: 'midnight', label: '深夜墨', desc: '暗房阅读', swatch: ['#191d26', '#4f9dff'] },
      { id: 'chalk', label: '黑板粉笔', desc: '教室大屏友好', swatch: ['#17392e', '#f2d06b'] },
      { id: 'ocean', label: '深海蓝', desc: '冷色调办公', swatch: ['#ffffff', '#0f8fb8'] }
    ];
    packs.forEach(function (p) { PD.styles.register(p); });
  };

  App.prototype.renderPackPop = function (pop) {
    var self = this;
    var cur = PD.styles.current();
    var html = '<div class="pd-pop-title">样式包 · Style Packs</div>';
    PD.styles.list().forEach(function (p) {
      var sw = p.swatch || ['#fff', '#ccc'];
      html += '<button class="pd-pop-item" data-pack-id="' + p.id + '" aria-checked="' + (p.id === cur) + '">' +
        '<span class="pd-swatch" style="--s1:' + sw[0] + ';--s2:' + sw[1] + '"></span>' +
        '<span>' + U.escapeHtml(p.label) + (p.desc ? '<i>' + U.escapeHtml(p.desc) + '</i>' : '') + '</span></button>';
    });
    html += '<div class="pd-pop-sep"></div>' +
      '<button class="pd-pop-item" data-pack-api="1">' + PD.icon('code') + '<span>用 API 注册自己的样式包<i>PDFStudio.styles.register({...})</i></span></button>';
    pop.innerHTML = html;

    pop.querySelectorAll('[data-pack-id]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-pack-id');
        PD.styles.apply(id);
        self.state.pack = id;
        self.persistState();
        UI.closePopovers();
        UI.toast('已切换样式包：' + (PD.styles.get(id).label || id), { duration: 1400 });
      });
    });
    var apiBtn = pop.querySelector('[data-pack-api]');
    if (apiBtn) apiBtn.addEventListener('click', function () { UI.closePopovers(); self.showHelp('api'); });
  };

  App.prototype.renderPluginPop = function (pop) {
    var self = this;
    var list = R.pluginList();
    var html = '<div class="pd-pop-title">插件 · Plugins（' + list.length + '）</div>';
    if (!list.length) {
      html += '<div class="pd-empty-tip">还没有加载插件</div>';
    }
    list.forEach(function (p) {
      html += '<button class="pd-pop-item" data-plugin-id="' + p.id + '" aria-checked="' + !!p._enabled + '">' +
        '<span class="pd-swatch" style="--s1:' + (p._enabled ? '#17a673' : '#c9d0dd') + ';--s2:' + (p._enabled ? '#0f7f57' : '#aab3c2') + '"></span>' +
        '<span>' + U.escapeHtml(p.name) + '<i>v' + U.escapeHtml(p.version) + ' · ' + (p._enabled ? '运行中' : '已停用') + (p.description ? ' · ' + U.escapeHtml(p.description) : '') + '</i></span>' +
        '</button>';
    });
    html += '<div class="pd-pop-sep"></div><button class="pd-pop-item" data-plugin-api="1">' +
      PD.icon('code') + '<span>插件 API 文档<i>PDFStudio.plugin({ id, setup(ctx){} })</i></span></button>';
    pop.innerHTML = html;

    pop.querySelectorAll('[data-plugin-id]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-plugin-id');
        var p = R.plugins[id];
        self._disabledPlugins = self._disabledPlugins || {};
        if (p._enabled) {
          R.disablePlugin(id);
          self._disabledPlugins[id] = true;
          UI.toast('已停用「' + p.name + '」');
        } else {
          delete self._disabledPlugins[id];
          R.enablePlugin(id, PD.api._context(p));
          UI.toast('已启用「' + p.name + '」', { kind: 'ok' });
        }
        self.renderPluginPop(pop);
        self.renderPluginTools();
        self.refreshAll();
      });
    });
    var apiBtn = pop.querySelector('[data-plugin-api]');
    if (apiBtn) apiBtn.addEventListener('click', function () { UI.closePopovers(); self.showHelp('api'); });
  };

  /* ============================================================
     快捷键
     ============================================================ */
  App.prototype.bindKeys = function () {
    var self = this;

    R.shortcut({
      'ArrowRight': function () { self.viewer.next(); },
      'PageDown': function () { self.viewer.next(); },
      'Space': function () { self.viewer.next(); },
      'ArrowLeft': function () { self.viewer.prev(); },
      'PageUp': function () { self.viewer.prev(); },
      'Home': function () { self.viewer.gotoPage(1); },
      'End': function () { self.viewer.gotoPage(self.viewer.numPages); },
      'mod+=': function () { self.viewer.zoomBy(1.18); },
      'mod+-': function () { self.viewer.zoomBy(1 / 1.18); },
      'mod+0': function () { self.viewer.setScale(1); },
      'mod+o': function () { self.pickFile(); },
      'mod+z': function () { self.annos.undo(); },
      'mod+shift+z': function () { self.annos.redo(); }
    }, { scene: ['office'] });

    R.shortcut({
      'f': function () { UI.toggleFullscreen(); },
      'r': function () { self.viewer.rotate(90); },
      'b': function () { self.toggleSide(); },
      'e': function () { self.setMode(self.mode === 'editing' ? 'reading' : 'editing'); },
      's': function () { self.showPanel('search'); var impl = self._impls.office; if (impl && impl.focusSearch) impl.focusSearch(); },
      '/': function () { self.showPanel('search'); var impl = self._impls.office; if (impl && impl.focusSearch) impl.focusSearch(); },
      'Escape': function () { self.annos.setTool(null); UI.closePopovers(); }
    }, { scene: ['office'] });

    R.shortcut({
      'ArrowRight': function () { self.viewer.next(); },
      'Space': function () { self.viewer.next(); },
      'ArrowLeft': function () { self.viewer.prev(); },
      'f': function () { UI.toggleFullscreen(); },
      'l': function () { PD.ScenarioClassroom.toggleFx('laser', self); },
      'p': function () { PD.ScenarioClassroom.toggleFx('spotlight', self); },
      'c': function () { PD.ScenarioClassroom.toggleFx('curtain', self); },
      'm': function () { PD.ScenarioClassroom.toggleFx('loupe', self); },
      'e': function () { self.annos.setTool(self.annos.tool ? null : 'ink'); },
      'Escape': function () {
        PD.ScenarioClassroom._disableAllFx();
        self.annos.setTool(null);
      }
    }, { scene: ['classroom'] });

    document.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase();
      var typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
      if (typing) {
        if (e.key === 'Escape') e.target.blur();
        return;
      }
      var hit = R.matchShortcut(e, self.scene);
      if (hit) {
        e.preventDefault();
        try { hit.fn(e); } catch (err) { console.error('[PaperDeck] 快捷键执行失败', err); }
      }
    });
  };

  /* ============================================================
     拖放
     ============================================================ */
  App.prototype.bindDrop = function () {
    var self = this;
    var drop = document.getElementById('pd-drop');
    var depth = 0;

    w.addEventListener('dragenter', function (e) {
      if (!e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') < 0) return;
      depth++;
      drop.setAttribute('data-active', 'true');
    });
    w.addEventListener('dragover', function (e) { e.preventDefault(); });
    w.addEventListener('dragleave', function () {
      depth = Math.max(0, depth - 1);
      if (!depth) drop.removeAttribute('data-active');
    });
    w.addEventListener('drop', function (e) {
      e.preventDefault();
      depth = 0;
      drop.removeAttribute('data-active');
      var f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) self.openFile(f);
    });
  };

  /* ============================================================
     帮助
     ============================================================ */
  App.prototype.showHelp = function (tab) {
    var self = this;
    var body = U.el('div');
    var isApi = tab === 'api';

    body.innerHTML =
      '<div style="display:flex;gap:6px;margin-bottom:14px">' +
      '<button class="pd-btn' + (isApi ? '' : ' pd-btn-primary') + '" data-help-tab="keys">快捷键</button>' +
      '<button class="pd-btn' + (isApi ? ' pd-btn-primary' : '') + '" data-help-tab="api">插件 API</button>' +
      '</div>' +
      '<div data-help-body="keys"' + (isApi ? ' hidden' : '') + '>' +
      '<h4 style="margin:0 0 8px;font-size:12.5px">办公 / 修改</h4>' +
      '<div class="pd-keys">' +
      '<div><span>上一页 / 下一页</span><span><kbd>←</kbd><kbd>→</kbd></span></div>' +
      '<div><span>缩放</span><span><kbd>Ctrl</kbd>+<kbd>滚轮</kbd></span></div>' +
      '<div><span>适合宽度 / 页面</span><span><kbd>工具栏</kbd></span></div>' +
      '<div><span>阅读 / 修改切换</span><span><kbd>E</kbd></span></div>' +
      '<div><span>搜索</span><span><kbd>S</kbd> / <kbd>/</kbd></span></div>' +
      '<div><span>撤销 / 重做</span><span><kbd>Ctrl</kbd>+<kbd>Z</kbd></span></div>' +
      '<div><span>侧栏开关</span><span><kbd>B</kbd></span></div>' +
      '<div><span>旋转</span><span><kbd>R</kbd></span></div>' +
      '</div>' +
      '<h4 style="margin:16px 0 8px;font-size:12.5px">教室讲台</h4>' +
      '<div class="pd-keys">' +
      '<div><span>翻页</span><span><kbd>空格</kbd><kbd>←</kbd><kbd>→</kbd></span></div>' +
      '<div><span>激光笔</span><span><kbd>L</kbd></span></div>' +
      '<div><span>聚光灯</span><span><kbd>P</kbd></span></div>' +
      '<div><span>幕布</span><span><kbd>C</kbd></span></div>' +
      '<div><span>放大镜</span><span><kbd>M</kbd></span></div>' +
      '<div><span>手写开/关</span><span><kbd>E</kbd></span></div>' +
      '<div><span>全屏</span><span><kbd>F</kbd></span></div>' +
      '<div><span>关闭特效</span><span><kbd>Esc</kbd></span></div>' +
      '</div></div>' +
      '<div data-help-body="api"' + (isApi ? '' : ' hidden') + '>' +
      '<p style="margin:0 0 10px;color:var(--pd-muted)">全部能力都在 <code>window.PDFStudio</code> 上，插件只需一个 <code>setup(ctx)</code>。' +
      '完整文档见仓库 <code>docs/API.md</code>。</p>' +
      '<pre class="pd-code">PDFStudio.plugin({\n' +
      '  id: \'my-plugin\',\n' +
      '  name: \'我的插件\',\n' +
      '  scenarios: [\'office\', \'classroom\'],\n' +
      '  setup(ctx) {\n' +
      '    ctx.registerTool({\n' +
      '      id: \'hello\', label: \'打个招呼\', icon: \'bulb\', order: 10,\n' +
      '      onClick: () => ctx.toast(ctx.scene + \' 场景你好\')\n' +
      '    })\n' +
      '    ctx.on(\'page:change\', p => console.log(\'现在第\', p.page, \'页\'))\n' +
      '  }\n' +
      '})</pre>' +
      '<pre class="pd-code" style="margin-top:10px">// 样式包：一组 CSS 变量\n' +
      'PDFStudio.styles.register({\n' +
      '  id: \'brand\', label: \'品牌蓝\',\n' +
      '  vars: { accent: \'#0f62fe\', stage: \'#e8eefb\' }\n' +
      '})\nPDFStudio.styles.apply(\'brand\')</pre>' +
      '<pre class="pd-code" style="margin-top:10px">// 直接操作文档\n' +
      'await PDFStudio.open({ url: \'./a.pdf\' })\n' +
      'PDFStudio.view.gotoPage(3)\n' +
      'PDFStudio.anno.note(\'这里需要复核\', 3)\n' +
      'await PDFStudio.export.pdf()</pre>' +
      '</div>';

    var modal = UI.modal({
      title: 'PaperDeck · 帮助',
      width: 640,
      body: body
    });

    body.querySelectorAll('[data-help-tab]').forEach(function (b) {
      b.addEventListener('click', function () {
        var t = b.getAttribute('data-help-tab');
        body.querySelectorAll('[data-help-tab]').forEach(function (x) {
          x.className = 'pd-btn' + (x.getAttribute('data-help-tab') === t ? ' pd-btn-primary' : '');
        });
        body.querySelectorAll('[data-help-body]').forEach(function (x) {
          x.hidden = x.getAttribute('data-help-body') !== t;
        });
      });
    });
  };

  /* ============================================================
     状态
     ============================================================ */
  App.prototype.getState = function () {
    return {
      scene: this.scene,
      mode: this.mode,
      pack: PD.styles.current(),
      panel: this.activePanel,
      page: this.viewer ? this.viewer.currentPage : 0,
      pages: this.viewer ? this.viewer.numPages : 0,
      scale: this.viewer ? this.viewer.scale : 1,
      layout: this.viewer ? this.viewer.layout : 'scroll',
      annotations: this.annos ? this.annos.count() : 0
    };
  };

  App.prototype.setState = function (patch) {
    if (!patch) return;
    if (patch.scene) this.setScene(patch.scene);
    if (patch.mode) this.setMode(patch.mode);
    if (patch.pack) PD.styles.apply(patch.pack);
    if (patch.layout) this.viewer.setLayout(patch.layout);
    if (patch.page) this.viewer.gotoPage(patch.page);
  };

  App.prototype.persistState = function () {
    try {
      localStorage.setItem('pd:state', JSON.stringify({
        scene: this.scene, mode: this.mode,
        pack: PD.styles.current(), panel: this.activePanel
      }));
    } catch (e) {}
  };

  App.prototype.restoreState = function () {
    try {
      var raw = localStorage.getItem('pd:state');
      if (raw) Object.assign(this.state, JSON.parse(raw));
    } catch (e) {}
    if (this.state.pack) PD.styles.apply(this.state.pack);
    if (this.state.mode) {
      this.mode = this.state.mode;
      document.body.setAttribute('data-mode', this.mode);
    }
    this.activePanel = this.state.panel || 'toc';
  };

  App.prototype.refreshAll = function () {
    var impl = this._impls[this.scene];
    if (impl && impl.refresh) impl.refresh(this);
    if (this.scene === 'office' && PD.ScenarioOffice.ensurePanels) {
      PD.ScenarioOffice.ensurePanels(this);
    }
    this.renderPluginTools();
    this.syncStats();
  };

  /* ============================================================
     启动
     ============================================================ */
  var app = new App();
  PD.app = app;

  function start() {
    try {
      app.boot();
    } catch (err) {
      console.error('[PaperDeck] 启动失败', err);
      document.body.setAttribute('data-boot', 'ready');
      var boot = document.getElementById('pd-boot');
      if (boot) {
        boot.innerHTML = '<div class="pd-boot-inner" style="color:#e5544b">启动失败，详见控制台：' +
          U.escapeHtml(err.message) + '</div>';
      }
      var bar = document.createElement('div');
      bar.id = 'pd-fatal';
      bar.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:9999;background:#e5544b;color:#fff;' +
        'padding:8px 14px;font:12px/1.5 monospace;white-space:pre-wrap';
      bar.textContent = '启动失败：' + (err && err.stack ? err.stack.split('\n').slice(0, 4).join('\n') : err);
      document.body.appendChild(bar);
      document.title = 'BOOT-FAIL: ' + (err && err.message);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  w.addEventListener('error', function (e) {
    if (e.message && /pdf/i.test(e.message)) console.warn('[PaperDeck]', e.message);
  });

})(window);
