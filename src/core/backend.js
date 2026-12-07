/* ============================================================
   PaperDeck · backend.js —— .NET 后端桥
   ------------------------------------------------------------------
   不是必需品：没有 /api/health 时（直接开 index.html / file://），
   整个文件静默退出，前端功能一模一样。
   一旦跑在 PaperDeck.App（ASP.NET Core）后面，这里负责：
     · 文档库：列出 / 上传 / 打开服务器上的 PDF
     · 批注：双向同步（打开时拉取，改动后 700ms 防抖回写）
     · 插件：把 C# 插件注册的工具画到工具栏，点击回传后端执行
     · 样式包：把 C# 注册的主题塞进「样式包」菜单
     · 会话：记录每个场景读到第几页，教室里断电重开能接着讲
   ============================================================ */
(function (w) {
  'use strict';

  var PD = w.PD;
  if (!PD) return;

  var U = PD.util;

  var S = {
    online: false,
    info: null,
    docId: null,
    loading: false,
    timer: 0,
    sessionTimer: 0,
    scene: 'office'
  };

  /* ---------------- HTTP ---------------- */
  function req(path, opts) {
    opts = opts || {};
    var init = {
      method: opts.method || 'GET',
      cache: 'no-store',
      headers: {}
    };
    if (opts.form) {
      init.body = opts.form;
    } else if (opts.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }

    return fetch(path, init).then(function (r) {
      var ct = r.headers.get('content-type') || '';
      var payload = ct.indexOf('json') >= 0 ? r.json() : r.text();
      if (!r.ok) {
        return payload.then(function (e) {
          throw new Error((e && (e.error || e.title)) || ('HTTP ' + r.status));
        });
      }
      return payload;
    });
  }

  /* ---------------- 启动探测 ---------------- */
  function detect() {
    return fetch('/api/health', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }

  /** 浏览器端异常落盘到 data/logs/client.log —— 教室大屏出问题时能查 */
  function report(where, err) {
    try {
      fetch('/api/client-log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          where: where,
          message: String((err && err.message) || err || ''),
          stack: err && err.stack ? String(err.stack).slice(0, 1200) : '',
          ua: navigator.userAgent,
          url: location.href
        })
      });
    } catch (e) { /* 忽略 */ }
  }

  w.addEventListener('error', function (e) { report('window.error', e.error || e.message); });
  w.addEventListener('unhandledrejection', function (e) { report('unhandledrejection', e.reason); });

  function boot() {
    loadThemes();
    loadPlugins();
    bindAnnotations();
    bindSession();

    PD.ui.toast('.NET 后端在线 · v' + (S.info.version || '?'), { kind: 'ok', icon: 'plug', duration: 2600 });
  }

  /* ---------------- 样式包（C# 侧注册的） ---------------- */
  function loadThemes() {
    req('/api/themes').then(function (data) {
      (data.themes || []).forEach(function (t) {
        PD.styles.register({
          id: t.id,
          label: t.label,
          desc: t.desc || '',
          swatch: t.swatch || [],
          vars: t.vars || {},
          css: t.css || '',
          plugin: t.plugin || 'dotnet'
        });
      });
      if (PD.app && PD.app.refreshAll) PD.app.refreshAll();
    }).catch(function (err) { console.warn('[PaperDeck] 读取样式包失败', err); });
  }

  /* ---------------- 插件工具 ---------------- */
  function scopeOf(scope) {
    if (scope === 1 || scope === 'Office') return ['office'];
    if (scope === 2 || scope === 'Classroom') return ['classroom'];
    return ['office', 'classroom'];
  }

  function loadPlugins() {
    req('/api/plugins').then(function (data) {
      var registered = 0;
      (data.plugins || []).forEach(function (p) {
        if (!p.enabled) return;
        (p.tools || []).forEach(function (t) { registerTool(p, t); registered++; });
      });

      // 内置的「文档库」入口，也是 /api/documents 的用法示例
      registerTool({ id: 'paperdeck', name: '.NET 文档库' }, {
        id: 'srv-doclib',
        label: '文档库',
        icon: 'folder',
        hint: '浏览 / 上传服务器上的 PDF，批注自动同步',
        scope: 1,
        order: 15
      }, 'doclib');

      if (!registered) report('plugins:empty', '后端没有注册任何插件工具，仅保留文档库入口');
      report('plugins:loaded', 'tools=' + (registered + 1));

      rerenderTools();
    }).catch(function (err) {
      console.warn('[PaperDeck] 读取插件失败', err);
      report('plugins:fetch-failed', err);
    });
  }

  /** 工具是在 boot 之后才注册的，必须让顶栏再画一遍（含 api 就绪后兜底） */
  function rerenderTools() {
    var run = function () {
      if (PD.app && PD.app.renderPluginTools) PD.app.renderPluginTools();
      if (location.search.indexOf('debug') >= 0) {
        report('tools:render',
          'slots=' + document.querySelectorAll('[data-plugin-tools]').length +
          ' office=' + document.querySelectorAll('[data-plugin-tools="office"] button').length +
          ' classroom=' + document.querySelectorAll('[data-plugin-tools="classroom"] button').length +
          ' reg_office=' + PD.registry.toolsFor('office').length +
          ' reg_classroom=' + PD.registry.toolsFor('classroom').length);
      }
    };
    run();
    setTimeout(run, 120);
    setTimeout(run, 600);
    if (PD.api && PD.api.ready) PD.api.ready.then(run);
    PD.bus.on('scenario:change', function () { setTimeout(run, 30); });
  }

  function registerTool(plugin, tool, forced) {
    var action = forced || String(tool.clientAction || '').replace(/^invoke:/, '') || tool.id;

    PD.registry.registerTool({
      id: 'srv-' + tool.id,
      label: tool.label,
      icon: tool.icon || 'plug',
      title: tool.hint || tool.label,
      scenarios: scopeOf(tool.scope),
      order: tool.order == null ? 60 : tool.order,
      onClick: function () {
        if (action === 'doclib') return openDocLibrary();
        return invoke(plugin.id, action);
      }
    });
  }

  /* ---------------- 调用 C# 插件动作 ---------------- */
  function invoke(pluginId, action, extra) {
    var viewer = PD.app && PD.app.viewer;
    var body = Object.assign({
      docId: S.docId,
      page: viewer ? viewer.currentPage : 1,
      scene: S.scene
    }, extra || {});

    return req('/api/plugins/' + encodeURIComponent(pluginId) + '/actions/' + encodeURIComponent(action), {
      method: 'POST',
      body: body
    }).then(function (res) {
      if (res.script) {
        try {
          new Function('ctx', res.script)({
            api: PD.api,
            viewer: viewer,
            annos: PD.app && PD.app.annos,
            scene: S.scene,
            doc: viewer && viewer.doc
          });
        } catch (err) { console.error('[PaperDeck] 插件脚本执行失败', err); }
      }

      if (res.message) {
        PD.ui.toast(res.message, {
          kind: res.kind === 'ok' ? 'ok' : (res.kind || 'info'),
          icon: res.kind === 'warn' ? 'alert' : (res.kind === 'ok' ? 'check' : 'info'),
          duration: res.kind === 'info' ? 4200 : 2600
        });
      }

      if (res.data && res.data.name) showCallout(res.data.name);
      return res;
    }).catch(function (err) {
      PD.ui.toast('执行失败：' + err.message, { kind: 'warn' });
    });
  }

  /** 教室大屏上的「点名」大字卡 */
  function showCallout(name) {
    var old = document.querySelector('.pd-callout');
    if (old) old.remove();

    var box = U.el('div', 'pd-callout');
    box.innerHTML = '<em>请</em><b>' + U.escapeHtml(name) + '</b><em>来回答</em>';
    document.body.appendChild(box);

    var kill = function () { box.setAttribute('data-leaving', 'true'); setTimeout(function () { box.remove(); }, 320); };
    setTimeout(kill, 3600);
    box.addEventListener('click', kill);
  }

  /* ---------------- 文档库面板 ---------------- */
  function openDocLibrary() {
    var body = U.el('div', 'pd-doclib');
    body.innerHTML = '<p class="pd-doclib-hint">正在读取 /api/documents…</p>';

    var modal = PD.ui.modal({
      title: '.NET 文档库',
      width: 620,
      body: body,
      actions: [
        { label: '上传 PDF', icon: 'plus', primary: true, close: false, onClick: function () { pickFile(); } },
        { label: '关闭', icon: 'close' }
      ]
    });

    function render(list) {
      if (!list.length) {
        body.innerHTML = '<p class="pd-doclib-hint">库还是空的，点右下角「上传 PDF」丢一份进来。</p>';
        return;
      }

      body.innerHTML = '';
      list.forEach(function (d) {
        var row = U.el('button', 'pd-doclib-row');
        row.innerHTML =
          '<span class="pd-doclib-ico">' + PD.icon('file') + '</span>' +
          '<span class="pd-doclib-main"><b>' + U.escapeHtml(d.fileName) + '</b>' +
          '<em>' + (d.source === 'sample' ? '示例' : '库内') + ' · ' +
          (d.sizeBytes ? (d.sizeBytes / 1048576).toFixed(1) + ' MB' : '') +
          ' · 批注 ' + d.annotations + ' 条</em></span>' +
          '<span class="pd-doclib-go">打开</span>';

        row.addEventListener('click', function () {
          modal.close();
          openDocument(d).catch(function (e) { PD.ui.toast('打开失败：' + e.message, { kind: 'warn' }); });
        });
        body.appendChild(row);
      });
    }

    function refresh() {
      req('/api/documents').then(render).catch(function (e) {
        body.innerHTML = '<p class="pd-doclib-hint" style="color:#e5544b">读取失败：' + U.escapeHtml(e.message) + '</p>';
      });
    }

    function pickFile() {
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = 'application/pdf';
      input.addEventListener('change', function () {
        var file = input.files && input.files[0];
        if (!file) return;

        var fd = new FormData();
        fd.append('file', file, file.name);
        body.innerHTML = '<p class="pd-doclib-hint">正在上传 ' + U.escapeHtml(file.name) + '…</p>';

        req('/api/documents', { method: 'POST', form: fd })
          .then(function () { PD.ui.toast('已入库：' + file.name, { kind: 'ok' }); refresh(); })
          .catch(function (e) { PD.ui.toast('上传失败：' + e.message, { kind: 'warn' }); refresh(); });
      });
      input.click();
    }

    refresh();
  }

  function openDocument(doc) {
    var name = doc.fileName || doc.fileName;
    return PD.app.openUrl('/library/' + doc.id + '/' + encodeURIComponent(name), name);
  }

  /* ---------------- 批注同步 ---------------- */
  function bindAnnotations() {
    PD.bus.on('doc:loaded', function () { resolveDocId().then(pullAnnotations); });
    PD.bus.on('doc:open', function () { S.docId = null; });

    ['annotation:add', 'annotation:remove', 'annotations:loaded'].forEach(function (evt) {
      PD.bus.on(evt, schedulePush);
    });
  }

  function resolveDocId() {
    var url = (PD.app && PD.app.lastUrl) || '';
    var m = /\/?library\/([^/]+)\//.exec(url);
    if (m) return Promise.resolve(m[1]);

    var name = PD.app && PD.app.viewer && PD.app.viewer.fileName;
    if (!name) return Promise.resolve(null);

    return req('/api/documents').then(function (list) {
      var hit = list.filter(function (d) { return d.fileName === name; })[0];
      return hit ? hit.id : null;
    }).catch(function () { return null; });
  }

  function pullAnnotations(docId) {
    S.docId = docId || null;
    if (!docId) return;

    req('/api/documents/' + encodeURIComponent(docId) + '/annotations').then(function (data) {
      var incoming = (data.items || []).filter(function (a) {
        return !PD.app.annos.items.some(function (x) { return x.id === a.id; });
      });
      if (!incoming.length) return;

      S.loading = true;
      PD.app.annos.importData({ items: incoming });
      S.loading = false;
      PD.ui.toast('已从 .NET 库里载入 ' + incoming.length + ' 条批注', { kind: 'ok', icon: 'download' });
    }).catch(function (err) { console.warn('[PaperDeck] 拉取批注失败', err); });
  }

  function schedulePush() {
    if (S.loading || !S.online || !S.docId) return;
    clearTimeout(S.timer);
    S.timer = setTimeout(pushAnnotations, 700);
  }

  function pushAnnotations() {
    if (!S.docId) return Promise.resolve();
    var annos = PD.app.annos;
    var viewer = PD.app.viewer;

    return req('/api/documents/' + encodeURIComponent(S.docId) + '/annotations', {
      method: 'PUT',
      body: {
        doc: viewer && viewer.fileName,
        pages: viewer ? viewer.numPages : 0,
        items: annos.items
      }
    }).catch(function (err) { console.warn('[PaperDeck] 回写批注失败', err); });
  }

  /* ---------------- 会话记忆 ---------------- */
  function bindSession() {
    PD.bus.on('page:change', function (p) {
      S.scene = (PD.app && PD.app.scene) || 'office';
      clearTimeout(S.sessionTimer);
      S.sessionTimer = setTimeout(function () {
        var v = PD.app.viewer;
        req('/api/session/' + S.scene, {
          method: 'PUT',
          body: {
            docId: S.docId,
            page: p.page,
            zoom: v ? v.scale : 1,
            layout: v ? v.layout : null,
            theme: PD.styles.current(),
            annotating: !!(PD.app.annos && PD.app.annos.enabled)
          }
        }).catch(function () { /* 会话丢一页不是什么大事 */ });
      }, 1200);
    });
  }

  /* ---------------- 对外暴露 ---------------- */
  PD.backend = {
    get online() { return S.online; },
    get info() { return S.info; },
    get docId() { return S.docId; },
    request: req,
    invoke: invoke,

    health: function () { return req('/api/health'); },
    info_: function () { return req('/api/info'); },
    documents: function () { return req('/api/documents'); },
    openDocument: openDocument,
    openLibrary: openDocLibrary,

    upload: function (file) {
      var fd = new FormData();
      fd.append('file', file, file.name || 'upload.pdf');
      return req('/api/documents', { method: 'POST', form: fd });
    },

    annotations: {
      load: function (docId) { return req('/api/documents/' + encodeURIComponent(docId || S.docId) + '/annotations'); },
      save: function (docId, items) {
        return req('/api/documents/' + encodeURIComponent(docId || S.docId) + '/annotations', {
          method: 'PUT',
          body: { items: items || PD.app.annos.items }
        });
      },
      search: function (q) { return req('/api/annotations/search?q=' + encodeURIComponent(q)); },
      stats: function (docId) { return req('/api/documents/' + encodeURIComponent(docId || S.docId) + '/annotations/stats'); }
    },

    session: {
      get: function (scene) { return req('/api/session/' + (scene || S.scene)); },
      save: function (scene, data) { return req('/api/session/' + (scene || S.scene), { method: 'PUT', body: data }); }
    },

    events: function () {
      if (typeof EventSource === 'undefined') return null;
      var es = new EventSource('/api/events');
      es.addEventListener('annotation:add', function (e) { PD.bus.emit('backend:annotation:add', JSON.parse(e.data || '{}')); });
      es.addEventListener('plugin:action', function (e) { PD.bus.emit('backend:plugin:action', JSON.parse(e.data || '{}')); });
      return es;
    }
  };

  detect().then(function (info) {
    if (!info || !info.ok) return;
    S.online = true;
    S.info = info;
    boot();
  });
})(window);
