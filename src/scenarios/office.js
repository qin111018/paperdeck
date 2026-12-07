/* ============================================================
   PaperDeck · scenarios/office.js —— 场景 A：办公 / 修改
   一个工作台，两种状态：
     阅读（reading）：目录 / 缩略图 / 搜索 / 顺滑翻页
     修改（editing）：画笔、荧光笔、框选、箭头、便签、橡皮 + 撤销重做 + 导出
   ============================================================ */
(function (w) {
  'use strict';
  var PD = (w.PD = w.PD || {});
  var U = PD.util;
  var R = PD.registry;

  var COLORS = ['#e0483d', '#f2a33c', '#17a673', '#2f6fed', '#8b5cf6', '#1f2430'];

  var office = {
    id: 'office',
    label: '办公 / 修改',
    _built: false,
    _thumbObs: null,
    _searchTimer: 0,

    /* ---------------- 进入场景 ---------------- */
    mount: function (app) {
      this.app = app;
      if (!this._built) {
        this.buildToolbar(app);
        this.buildSide(app);
        this._built = true;
      }
      document.body.setAttribute('data-mode', app.mode || 'reading');
      this.refresh(app);
      if (app.state.panel) app.showPanel(app.state.panel);
    },

    unmount: function () {
      PD.ui.closePopovers();
    },

    /* ---------------- 工具栏 ---------------- */
    buildToolbar: function (app) {
      var bar = document.getElementById('pd-toolbar');
      bar.innerHTML = '';
      var v = app.viewer;
      var self = this;

      /* 模式切换 */
      var modeSwitch = U.el('div', 'pd-mode-switch');
      modeSwitch.innerHTML =
        '<button data-mode-btn="reading" aria-selected="true">' + PD.icon('book') + '阅读</button>' +
        '<button data-mode-btn="editing" aria-selected="false">' + PD.icon('pencil') + '修改</button>';
      bar.appendChild(modeSwitch);
      modeSwitch.addEventListener('click', function (e) {
        var b = e.target.closest('[data-mode-btn]');
        if (b) app.setMode(b.getAttribute('data-mode-btn'));
      });
      this.refs_modeSwitch = modeSwitch;

      bar.appendChild(U.el('span', 'pd-sep-v'));

      /* 插件工具槽：放在模式切换旁边，窄窗口也不会被挤到看不见 */
      var pluginTools = U.el('div', 'pd-tool-group pd-plugin-tools');
      pluginTools.setAttribute('data-plugin-tools', 'office');
      pluginTools.style.background = 'transparent';
      bar.appendChild(pluginTools);
      bar.appendChild(U.el('span', 'pd-sep-v'));

      /* 批注工具组（仅修改模式） */
      var editGroup = U.el('div', 'pd-tool-group pd-edit-only');
      var tools = [
        ['ink', '画笔', 'pencil'],
        ['marker', '荧光笔', 'marker'],
        ['rect', '框选', 'rect'],
        ['arrow', '箭头', 'arrow'],
        ['note', '便签', 'note'],
        ['eraser', '橡皮', 'eraser']
      ];
      tools.forEach(function (t) {
        var b = U.el('button', 'pd-tbtn', PD.icon(t[2]) + '<em style="font-style:normal">' + t[1] + '</em>');
        b.setAttribute('data-tool-btn', t[0]);
        b.title = t[1];
        editGroup.appendChild(b);
      });
      bar.appendChild(editGroup);

      var undoGroup = U.el('div', 'pd-tool-group pd-edit-only');
      undoGroup.innerHTML =
        '<button class="pd-tbtn" data-act="undo" title="撤销 (Ctrl+Z)">' + PD.icon('undo') + '</button>' +
        '<button class="pd-tbtn" data-act="redo" title="重做 (Ctrl+Shift+Z)">' + PD.icon('redo') + '</button>' +
        '<button class="pd-tbtn" data-act="clear-page" title="清除本页批注">' + PD.icon('trash') + '</button>';
      bar.appendChild(undoGroup);

      /* 颜色 + 笔宽 */
      var brush = U.el('div', 'pd-tool-group pd-edit-only');
      var colorWrap = U.el('div', 'pd-colors');
      COLORS.forEach(function (c, i) {
        var b = U.el('button', 'pd-color');
        b.style.background = c;
        b.setAttribute('data-color', c);
        b.setAttribute('aria-pressed', i === 0 ? 'true' : 'false');
        b.title = '颜色 ' + c;
        colorWrap.appendChild(b);
      });
      brush.appendChild(colorWrap);
      var slider = document.createElement('input');
      slider.type = 'range';
      slider.className = 'pd-width-slider';
      slider.min = '1';
      slider.max = '12';
      slider.step = '1';
      slider.value = '3';
      slider.title = '笔宽';
      brush.appendChild(slider);
      bar.appendChild(brush);

      bar.appendChild(U.el('span', 'pd-sep-v'));

      /* 布局 */
      var layoutGroup = U.el('div', 'pd-tool-group');
      [['scroll', '连续', 'scroll'], ['single', '单页', 'single'], ['spread', '双页', 'spread']].forEach(function (l) {
        var b = U.el('button', 'pd-tbtn', PD.icon(l[2]));
        b.setAttribute('data-layout-btn', l[0]);
        b.setAttribute('aria-pressed', 'false');
        b.title = l[1] + '视图';
        layoutGroup.appendChild(b);
      });
      bar.appendChild(layoutGroup);

      /* 缩放 */
      var zoomGroup = U.el('div', 'pd-tool-group');
      zoomGroup.innerHTML =
        '<button class="pd-tbtn" data-act="zoom-out" title="缩小 (Ctrl+-)">' + PD.icon('minus') + '</button>' +
        '<button class="pd-tbtn" data-act="zoom-reset" title="实际大小"><span class="pd-zoom-label" id="pd-zoom-label">100%</span></button>' +
        '<button class="pd-tbtn" data-act="zoom-in" title="放大 (Ctrl+=)">' + PD.icon('plus') + '</button>' +
        '<button class="pd-tbtn" data-act="fit-width" title="适合宽度">' + PD.icon('fitWidth') + '</button>' +
        '<button class="pd-tbtn" data-act="fit-page" title="适合页面">' + PD.icon('fitPage') + '</button>';
      bar.appendChild(zoomGroup);

      /* 翻页 */
      var pageGroup = U.el('div', 'pd-tool-group');
      pageGroup.innerHTML =
        '<button class="pd-tbtn" data-act="prev" title="上一页 (←)">' + PD.icon('up') + '</button>' +
        '<input class="pd-pageinput" id="pd-page-input" value="1" inputmode="numeric" title="跳转页码" />' +
        '<span class="pd-page-total" id="pd-page-total">/ 0</span>' +
        '<button class="pd-tbtn" data-act="next" title="下一页 (→)">' + PD.icon('down') + '</button>';
      bar.appendChild(pageGroup);

      var rotateBtn = U.el('button', 'pd-tbtn', PD.icon('rotate'));
      rotateBtn.setAttribute('data-act', 'rotate');
      rotateBtn.title = '旋转 (R)';
      bar.appendChild(rotateBtn);

      bar.appendChild(U.el('span', 'pd-spacer'));

      /* 插件插槽（hook 用；工具按钮已挪到左侧模式切换旁） */
      var hookSlot = U.el('div', 'pd-tool-group');
      hookSlot.setAttribute('data-slot', 'toolbar:office');
      hookSlot.style.background = 'transparent';
      bar.appendChild(hookSlot);
      R.runHooks('toolbar:office', app, hookSlot);

      /* 右侧动作 */
      var rightGroup = U.el('div', 'pd-tool-group');
      if (!office._exportBtn) {
        office._exportBtn = U.el('button', 'pd-tbtn', PD.icon('download') + '<em style="font-style:normal">导出</em>');
        office._exportBtn.setAttribute('data-act', 'export');
        office._exportBtn.title = '导出批注 / 清单';
      }
      rightGroup.appendChild(office._exportBtn);
      var helpBtn = U.el('button', 'pd-tbtn', PD.icon('keyboard'));
      helpBtn.title = '快捷键';
      helpBtn.addEventListener('click', function () { app.showHelp(); });
      rightGroup.appendChild(helpBtn);
      bar.appendChild(rightGroup);

      /* 侧栏折叠 */
      var sideBtn = U.el('button', 'pd-tbtn', PD.icon('toc'));
      sideBtn.title = '显示/隐藏侧栏 (B)';
      sideBtn.addEventListener('click', function () { app.toggleSide(); });
      bar.appendChild(sideBtn);

      this.bindToolbar(bar, app);
      PD.mountIcons(bar);
    },

    bindToolbar: function (bar, app) {
      var self = this;
      var v = app.viewer;
      var annos = app.annos;

      bar.addEventListener('click', function (e) {
        var toolBtn = e.target.closest('[data-tool-btn]');
        if (toolBtn) {
          var t = toolBtn.getAttribute('data-tool-btn');
          annos.setTool(annos.tool === t ? null : t);
          return;
        }
        var colorBtn = e.target.closest('[data-color]');
        if (colorBtn) {
          annos.setColor(colorBtn.getAttribute('data-color'));
          U.qsa('[data-color]', bar).forEach(function (b) { b.setAttribute('aria-pressed', 'false'); });
          colorBtn.setAttribute('aria-pressed', 'true');
          return;
        }
        var layoutBtn = e.target.closest('[data-layout-btn]');
        if (layoutBtn) {
          v.setLayout(layoutBtn.getAttribute('data-layout-btn'));
          return;
        }
        var act = e.target.closest('[data-act]');
        if (!act) return;
        self.handleAction(act.getAttribute('data-act'), app);
      });

      // 笔宽
      var slider = bar.querySelector('.pd-width-slider');
      slider.addEventListener('input', function () {
        annos.setWidth(parseFloat(slider.value) / 1000);
      });
      annos.setWidth(parseFloat(slider.value) / 1000);
      annos.setColor(COLORS[0]);

      // 页码输入
      var pageInput = bar.querySelector('#pd-page-input');
      pageInput.addEventListener('change', function () {
        var n = parseInt(pageInput.value, 10);
        if (!isNaN(n)) v.gotoPage(n);
        else pageInput.value = v.currentPage;
      });
      pageInput.addEventListener('keydown', function (e) {
        e.stopPropagation();
        if (e.key === 'Enter') pageInput.blur();
      });
      this.refs_pageInput = pageInput;
    },

    handleAction: function (act, app) {
      var v = app.viewer;
      var annos = app.annos;
      switch (act) {
        case 'zoom-in': v.zoomBy(1.18); break;
        case 'zoom-out': v.zoomBy(1 / 1.18); break;
        case 'zoom-reset': v.setScale(1, {}); break;
        case 'fit-width': v.fitWidth(); break;
        case 'fit-page': v.fitPage(); break;
        case 'prev': v.prev(); break;
        case 'next': v.next(); break;
        case 'rotate': v.rotate(90); break;
        case 'undo': annos.undo(); break;
        case 'redo': annos.redo(); break;
        case 'clear-page':
          if (!annos.byPage(v.currentPage).length) { PD.ui.toast('本页还没有批注'); break; }
          PD.ui.confirm('清除本页批注', '第 ' + v.currentPage + ' 页的批注将被删除（可撤销）。').then(function (ok) {
            if (ok) { annos.clearPage(v.currentPage); PD.ui.toast('已清除本页批注', { kind: 'ok' }); }
          });
          break;
        case 'export': app.showExportMenu(office._exportBtn); break;
      }
    },

    /* ---------------- 侧栏 ---------------- */
    buildSide: function (app) {
      var tabsEl = document.getElementById('pd-side-tabs');
      var bodyEl = document.getElementById('pd-side-body');
      var footEl = document.getElementById('pd-side-foot');
      tabsEl.innerHTML = '';
      bodyEl.innerHTML = '';
      footEl.innerHTML = '';

      var panels = [
        { id: 'toc', label: '目录', icon: 'toc' },
        { id: 'thumbs', label: '缩略', icon: 'grid' },
        { id: 'search', label: '搜索', icon: 'search' },
        { id: 'notes', label: '批注', icon: 'comment' }
      ].concat(R.panelsFor('office').filter(function (p) {
        return ['toc', 'thumbs', 'search', 'notes'].indexOf(p.id) < 0;
      }).map(function (p) {
        return { id: p.id, label: p.label || p.id, icon: p.icon || 'plug', custom: p };
      }));

      var self = this;
      panels.forEach(function (p) {
        var t = U.el('button', 'pd-tab', PD.icon(p.icon) + '<span>' + U.escapeHtml(p.label) + '</span>');
        t.setAttribute('role', 'tab');
        t.setAttribute('data-panel-tab', p.id);
        t.setAttribute('aria-selected', 'false');
        tabsEl.appendChild(t);

        var body = U.el('div', 'pd-side-panel');
        body.setAttribute('data-panel-body', p.id);
        bodyEl.appendChild(body);

        if (p.custom) {
          try {
            p.custom.render ? p.custom.render(body, app) : (body.innerHTML = p.custom.html || '');
          } catch (err) {
            console.error('[PaperDeck] 面板渲染失败：' + p.id, err);
            body.innerHTML = '<div class="pd-empty-tip">面板加载失败</div>';
          }
        }
      });

      tabsEl.addEventListener('click', function (e) {
        var t = e.target.closest('[data-panel-tab]');
        if (t) app.showPanel(t.getAttribute('data-panel-tab'));
      });

      footEl.innerHTML =
        '<span id="pd-anno-stat">批注 0 条</span>' +
        '<span id="pd-plugin-stat">插件 0</span>';

      this._panelCount = R.panelsFor('office').length;

      this.buildTOC(app);
      this.buildThumbs(app);
      this.buildSearch(app);
      this.buildNotes(app);
    },

    /* ---- 目录 ---- */
    buildTOC: function (app) {
      var host = document.querySelector('[data-panel-body="toc"]');
      if (!host) return;
      host.innerHTML = '<div class="pd-empty-tip">文档未打开</div>';

      var unsub = PD.bus.on('doc:loaded', function () {
        var v = app.viewer;
        if (!v || !v.doc) return;
        host.innerHTML = '<div class="pd-panel-head"><span>目录</span><span class="pd-badge" id="pd-toc-count">0</span></div>';
        var list = U.el('div', 'pd-toc');
        host.appendChild(list);

        v.doc.getOutline().then(function (outline) {
          if (!outline || !outline.length) {
            list.innerHTML = '<div class="pd-empty-tip">这份 PDF 没有内置目录<br /><span style="font-size:11px">可用「缩略图」或「搜索」定位</span></div>';
            return;
          }
          var count = 0;
          var walk = function (items, depth) {
            items.forEach(function (it) {
              count++;
              var row = U.el('button', 'pd-toc-item');
              row.style.paddingLeft = 8 + depth * 12 + 'px';
              row.innerHTML = '<span>' + U.escapeHtml(it.title || '（无标题）') + '</span>';
              row.addEventListener('click', function () {
                app.gotoOutline(it);
              });
              list.appendChild(row);
              if (it.items && it.items.length) walk(it.items, depth + 1);
            });
          };
          walk(outline, 0);
          var badge = host.querySelector('#pd-toc-count');
          if (badge) badge.textContent = count;
        }).catch(function () {
          list.innerHTML = '<div class="pd-empty-tip">目录解析失败</div>';
        });
      });
      office._unsubs = (office._unsubs || []).concat(unsub);
    },

    /* ---- 缩略图 ---- */
    buildThumbs: function (app) {
      var host = document.querySelector('[data-panel-body="thumbs"]');
      if (!host) return;
      host.innerHTML = '<div class="pd-empty-tip">文档未打开</div>';

      var self = this;
      PD.bus.on('doc:loaded', function () {
        var v = app.viewer;
        if (!v || !v.doc) return;
        host.innerHTML = '';
        var grid = U.el('div', 'pd-thumbs');
        host.appendChild(grid);
        var pm0 = v.pageModels[0];
        if (pm0) grid.style.setProperty('--ar', (pm0.baseW / pm0.baseH).toFixed(3));

        for (var i = 1; i <= v.numPages; i++) {
          var b = U.el('button', 'pd-thumb');
          b.setAttribute('data-page', String(i));
          var c = document.createElement('canvas');
          b.appendChild(c);
          var tag = U.el('i', null, String(i));
          b.appendChild(tag);
          grid.appendChild(b);
        }

        grid.addEventListener('click', function (e) {
          var t = e.target.closest('.pd-thumb');
          if (t) app.viewer.gotoPage(parseInt(t.getAttribute('data-page'), 10));
        });

        // 懒渲染缩略图
        var rendered = Object.create(null);
        if (self._thumbObs) self._thumbObs.disconnect();
        self._thumbObs = new IntersectionObserver(function (entries) {
          entries.forEach(function (en) {
            if (!en.isIntersecting) return;
            var b = en.target;
            var n = parseInt(b.getAttribute('data-page'), 10);
            if (rendered[n]) return;
            rendered[n] = true;
            var cv = b.querySelector('canvas');
            app.viewer.renderThumb(n, cv, 150);
          });
        }, { root: document.getElementById('pd-side-body'), rootMargin: '200px' });
        U.qsa('.pd-thumb', grid).forEach(function (b) { self._thumbObs.observe(b); });

        self.refreshThumbs(app);
      });

      PD.bus.on('page:change', function () { self.refreshThumbs(app); });
      PD.bus.on('annotation:add', function () { self.refreshThumbs(app); });
      PD.bus.on('annotation:remove', function () { self.refreshThumbs(app); });
      PD.bus.on('annotation:clear', function () { self.refreshThumbs(app); });
      PD.bus.on('rotate:change', function () {
        // 旋转后缩略图全部重画
        U.qsa('.pd-thumb canvas').forEach(function (c) { c.width = 0; c.height = 0; });
      });
    },

    refreshThumbs: function (app) {
      var grid = document.querySelector('.pd-thumbs');
      if (!grid) return;
      var counts = app.annos.pageCounts();
      U.qsa('.pd-thumb', grid).forEach(function (b) {
        var n = parseInt(b.getAttribute('data-page'), 10);
        b.setAttribute('data-active', String(n === app.viewer.currentPage));
        var flag = b.querySelector('.pd-thumb-flag');
        if (counts[n]) {
          if (!flag) {
            flag = U.el('span', 'pd-thumb-flag');
            b.appendChild(flag);
          }
        } else if (flag) flag.remove();
      });
    },

    /* ---- 搜索 ---- */
    buildSearch: function (app) {
      var host = document.querySelector('[data-panel-body="search"]');
      if (!host) return;
      host.innerHTML =
        '<div class="pd-search-box">' + PD.icon('search') +
        '<input class="pd-input" id="pd-search-input" placeholder="搜索全文…（回车）" /></div>' +
        '<div class="pd-search-meta" id="pd-search-meta">输入关键词后回车</div>' +
        '<div class="pd-search-list" id="pd-search-list"></div>';

      var input = host.querySelector('#pd-search-input');
      var meta = host.querySelector('#pd-search-meta');
      var list = host.querySelector('#pd-search-list');
      var token = { cancelled: false };

      var run = function () {
        var q = input.value.trim();
        if (!q) {
          list.innerHTML = '';
          meta.textContent = '输入关键词后回车';
          app.viewer.clearHighlight();
          return;
        }
        token.cancelled = true;
        token = { cancelled: false };
        meta.textContent = '搜索中…';
        list.innerHTML = '';
        app.viewer.search(q, {
          token: token,
          onProgress: function (p) {
            meta.textContent = '已扫描 ' + p.scanned + ' / ' + p.total + ' 页…';
          }
        }).then(function (hits) {
          if (token.cancelled) return;
          meta.textContent = hits.length ? '共 ' + hits.length + ' 处匹配' : '没有找到「' + q + '」';
          list.innerHTML = '';
          hits.slice(0, 300).forEach(function (h, i) {
            var b = U.el('button', 'pd-search-hit');
            var snip = U.escapeHtml(h.snippet).replace(new RegExp('(' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<mark>$1</mark>');
            b.innerHTML = '<b>第 ' + h.page + ' 页</b>' + snip;
            b.addEventListener('click', function () {
              U.qsa('.pd-search-hit', list).forEach(function (x) { x.removeAttribute('data-active'); });
              b.setAttribute('data-active', 'true');
              app.viewer.gotoPage(h.page, { center: false });
              setTimeout(function () {
                app.viewer.highlightQuery(q, i);
              }, 120);
            });
            list.appendChild(b);
          });
          if (hits.length) {
            app.viewer.gotoPage(hits[0].page, { center: false });
            setTimeout(function () { app.viewer.highlightQuery(q, 0); }, 150);
          }
        });
      };

      input.addEventListener('input', function () {
        clearTimeout(office._searchTimer);
        office._searchTimer = setTimeout(run, 260);
      });
      input.addEventListener('keydown', function (e) {
        e.stopPropagation();
        if (e.key === 'Enter') { clearTimeout(office._searchTimer); run(); }
      });

      PD.bus.on('doc:loaded', function () {
        input.value = '';
        list.innerHTML = '';
        meta.textContent = '输入关键词后回车';
      });
      this._focusSearch = function () { input.focus(); input.select(); };
    },

    /* ---- 批注列表 ---- */
    buildNotes: function (app) {
      var host = document.querySelector('[data-panel-body="notes"]');
      if (!host) return;

      var render = function () {
        var items = app.annos.items.slice().sort(function (a, b) {
          return a.page - b.page || a.createdAt - b.createdAt;
        });
        host.innerHTML = '';
        var head = U.el('div', 'pd-panel-head');
        head.innerHTML = '<span>全部批注</span><span class="pd-badge">' + items.length + '</span>';
        host.appendChild(head);

        if (!items.length) {
          host.appendChild(U.el('div', 'pd-empty-tip', '还没有批注<br /><span style="font-size:11px">切到「修改」模式即可开始标注</span>'));
          return;
        }
        var list = U.el('div', 'pd-notes-list');
        var typeName = { ink: '手写', marker: '高亮', rect: '框选', arrow: '箭头', note: '文字批注' };
        items.forEach(function (a) {
          var card = U.el('button', 'pd-note-card');
          card.style.setProperty('--c', a.color || '#e0483d');
          card.innerHTML =
            '<span class="pd-note-bar"></span>' +
            '<span class="pd-note-main">' +
            '<span class="pd-note-top"><b>P' + a.page + '</b><span>' + (typeName[a.type] || a.type) + '</span><span>' + U.formatTime(a.createdAt) + '</span></span>' +
            '<span class="pd-note-text">' + U.escapeHtml(a.text || '（图形批注）') + '</span>' +
            '</span>' +
            '<span class="pd-note-del" title="删除">' + PD.icon('trash') + '</span>';
          card.addEventListener('click', function (e) {
            if (e.target.closest('.pd-note-del')) {
              app.annos.remove(a.id);
              PD.ui.toast('已删除批注');
              return;
            }
            app.viewer.gotoPage(a.page);
            setTimeout(function () { app.annos.redraw(a.page); }, 120);
          });
          list.appendChild(card);
        });
        host.appendChild(list);
      };

      ['annotation:add', 'annotation:remove', 'annotation:clear', 'annotations:loaded', 'annotation:change', 'doc:loaded']
        .forEach(function (evt) { PD.bus.on(evt, render); });
      render();
      this._renderNotes = render;
    },

    /* ---------------- 面板增量刷新 ---------------- */
    /** 插件在启动时注册了新面板 → 需要重建侧栏标签 */
    ensurePanels: function (app) {
      var count = R.panelsFor('office').length;
      if (count === this._panelCount) return;
      this.rebuildSide(app);
    },

    rebuildSide: function (app) {
      this.buildSide(app);
      app.showPanel(app.activePanel || 'toc');
      this.refresh(app);
    },

    /* ---------------- 状态刷新 ---------------- */
    refresh: function (app) {
      var v = app.viewer;
      var has = !!(v && v.doc);

      var pageInput = document.getElementById('pd-page-input');
      var total = document.getElementById('pd-page-total');
      if (pageInput) {
        pageInput.disabled = !has;
        pageInput.value = v ? v.currentPage : 1;
      }
      if (total) total.textContent = '/ ' + (v ? v.numPages : 0);

      var zoomLabel = document.getElementById('pd-zoom-label');
      if (zoomLabel && v) zoomLabel.textContent = Math.round(v.scale * 100) + '%';

      if (this.refs_modeSwitch) {
        U.qsa('[data-mode-btn]', this.refs_modeSwitch).forEach(function (b) {
          b.setAttribute('aria-selected', String(b.getAttribute('data-mode-btn') === app.mode));
        });
      }
      U.qsa('[data-tool-btn]').forEach(function (b) {
        b.setAttribute('aria-pressed', String(app.annos.tool === b.getAttribute('data-tool-btn')));
      });
      U.qsa('[data-layout-btn]').forEach(function (b) {
        b.setAttribute('aria-pressed', String(v && v.layout === b.getAttribute('data-layout-btn')));
      });
      var undoBtn = document.querySelector('[data-act="undo"]');
      var redoBtn = document.querySelector('[data-act="redo"]');
      if (undoBtn) undoBtn.disabled = app.annos.history.length === 0;
      if (redoBtn) redoBtn.disabled = app.annos.redoStack.length === 0;

      var stat = document.getElementById('pd-anno-stat');
      if (stat) stat.textContent = '批注 ' + app.annos.count() + ' 条';
      var pstat = document.getElementById('pd-plugin-stat');
      if (pstat) pstat.textContent = '插件 ' + R.pluginList().filter(function (p) { return p._enabled; }).length;

      if (this._renderNotes) this._renderNotes();
    },

    onPageChange: function (app, p) {
      var pageInput = document.getElementById('pd-page-input');
      if (pageInput && document.activeElement !== pageInput) pageInput.value = p.page;
      var total = document.getElementById('pd-page-total');
      if (total) total.textContent = '/ ' + p.total;
      U.qsa('.pd-page[data-active="true"]').forEach(function (e) { e.removeAttribute('data-active'); });
      var el = document.querySelector('.pd-page[data-page="' + p.page + '"]');
      if (el) el.setAttribute('data-active', 'true');
      this.refreshThumbs(app);
    },

    onZoomChange: function (app, z) {
      var zoomLabel = document.getElementById('pd-zoom-label');
      if (zoomLabel) zoomLabel.textContent = Math.round(z.scale * 100) + '%';
    },

    onDocLoaded: function (app) {
      document.querySelectorAll('[data-panel-body]').forEach(function () {});
      this.refresh(app);
    },

    focusSearch: function () { if (this._focusSearch) this._focusSearch(); }
  };

  PD.ScenarioOffice = office;
  R.registerScenario({ id: 'office', label: '办公 / 修改', impl: office });

})(window);
