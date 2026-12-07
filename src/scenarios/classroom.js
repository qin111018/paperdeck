/* ============================================================
   PaperDeck · scenarios/classroom.js —— 场景 B：教室讲台
   目标：老师在班级触控大屏上单手上课
     · 底部一条「大按钮」工具栏 + 一条「批注便签条」
     · 手写/高亮/橡皮直接写在页面上，翻页不丢
     · 激光笔、聚光灯、幕布、放大镜 —— 讲课四件套
     · 计时器、手势翻页、全屏
   ============================================================ */
(function (w) {
  'use strict';
  var PD = (w.PD = w.PD || {});
  var U = PD.util;
  var R = PD.registry;

  var COLORS = ['#ff3b30', '#ffb020', '#34c759', '#3b82f6', '#ffffff'];
  var WIDTHS = [2.5, 4.5, 7.5];

  var classroom = {
    id: 'classroom',
    label: '教室讲台',
    _built: false,
    _fx: { laser: false, spotlight: false, curtain: false, loupe: false },
    _scope: 'page',

    /* =============== 进入 / 离开 =============== */
    mount: function (app) {
      this.app = app;
      if (!this._built) {
        this.buildBar(app);
        this.bindGestures(app);
        this._built = true;
      }
      this.refresh(app);
      var v = app.viewer;
      if (v && v.doc) {
        v.setLayout('single');
        v.fitPage();
      }
      document.body.setAttribute('data-text-layer', 'off');
    },

    unmount: function (app) {
      this._disableAllFx();
      if (this._timer) this.stopTimer();
      document.body.removeAttribute('data-text-layer');
      if (this._loupeLoop) { cancelAnimationFrame(this._loupeLoop); this._loupeLoop = null; }
    },

    /* =============== 底部工具栏 =============== */
    buildBar: function (app) {
      var bar = document.getElementById('pd-classbar');
      bar.innerHTML = '';
      var self = this;

      /* ---- 第一行：工具 ---- */
      var row = U.el('div', 'pd-cb-tools');

      // 翻页
      var pageGroup = U.el('div', 'pd-cb-page');
      pageGroup.innerHTML =
        '<button class="pd-cbtn" data-act="prev" data-size="lg" title="上一页">' + PD.icon('left') + '<span>上一页</span></button>' +
        '<div class="pd-cb-pagenum"><b id="pd-cb-page">1</b><i id="pd-cb-total">/ 0</i></div>' +
        '<button class="pd-cbtn" data-act="next" data-size="lg" title="下一页">' + PD.icon('right') + '<span>下一页</span></button>';
      row.appendChild(pageGroup);

      row.appendChild(U.el('span', 'pd-cb-sep'));

      // 批注工具
      var penGroup = U.el('div', 'pd-cb-group');
      [['ink', '画笔', 'pencil'], ['marker', '高亮', 'marker'], ['eraser', '橡皮', 'eraser']].forEach(function (t) {
        var b = U.el('button', 'pd-cbtn', PD.icon(t[2]) + '<span>' + t[1] + '</span>');
        b.setAttribute('data-tool', t[0]);
        b.setAttribute('aria-pressed', 'false');
        penGroup.appendChild(b);
      });
      var undo = U.el('button', 'pd-cbtn', PD.icon('undo') + '<span>撤销</span>');
      undo.setAttribute('data-act', 'undo');
      penGroup.appendChild(undo);
      var clearBtn = U.el('button', 'pd-cbtn pd-cbtn-danger', PD.icon('trash') + '<span>清页</span>');
      clearBtn.setAttribute('data-act', 'clear');
      penGroup.appendChild(clearBtn);
      row.appendChild(penGroup);

      // 插件工具插槽：紧跟画笔，讲台上最显眼的位置留给扩展
      var pluginGroup = U.el('div', 'pd-cb-group pd-plugin-tools');
      pluginGroup.setAttribute('data-plugin-tools', 'classroom');
      pluginGroup.setAttribute('data-slot', 'classbar:classroom');
      row.appendChild(pluginGroup);
      R.runHooks('classbar:classroom', app, pluginGroup);

      row.appendChild(U.el('span', 'pd-cb-sep'));

      // 颜色与笔宽
      var colorsWrap = U.el('div', 'pd-cb-colors');
      COLORS.forEach(function (c, i) {
        var b = U.el('button', 'pd-cb-color');
        b.style.background = c;
        b.setAttribute('data-color', c);
        b.setAttribute('aria-pressed', i === 0 ? 'true' : 'false');
        b.setAttribute('aria-label', '颜色 ' + c);
        colorsWrap.appendChild(b);
      });
      row.appendChild(colorsWrap);

      var widthWrap = U.el('div', 'pd-cb-width');
      WIDTHS.forEach(function (nw, i) {
        var b = U.el('button', null, '<i style="width:' + (6 + i * 5) + 'px;height:' + (6 + i * 5) + 'px"></i>');
        b.setAttribute('data-width', String(nw));
        b.setAttribute('aria-pressed', i === 0 ? 'true' : 'false');
        b.title = '笔宽';
        widthWrap.appendChild(b);
      });
      row.appendChild(widthWrap);

      row.appendChild(U.el('span', 'pd-cb-sep'));

      // 讲课特效
      var fxGroup = U.el('div', 'pd-cb-group');
      [['laser', '激光', 'laser'], ['spotlight', '聚光', 'spotlight'], ['curtain', '幕布', 'curtain'], ['loupe', '放大', 'loupe']].forEach(function (f) {
        var b = U.el('button', 'pd-cbtn', PD.icon(f[2]) + '<span>' + f[1] + '</span>');
        b.setAttribute('data-fx', f[0]);
        b.setAttribute('aria-pressed', 'false');
        fxGroup.appendChild(b);
      });
      row.appendChild(fxGroup);

      row.appendChild(U.el('span', 'pd-cb-sep'));

      // 计时器
      var timer = U.el('div', 'pd-cb-timer');
      timer.innerHTML =
        '<button class="pd-cbtn" data-act="timer-toggle" style="min-width:46px;height:44px;border:0;background:transparent">' + PD.icon('play') + '</button>' +
        '<time id="pd-cb-time">05:00</time>' +
        '<button class="pd-cbtn" data-act="timer-reset" style="min-width:40px;height:44px;border:0;background:transparent">' + PD.icon('reset') + '</button>';
      row.appendChild(timer);

      row.appendChild(U.el('span', 'pd-cb-sep'));

      // 其它
      var misc = U.el('div', 'pd-cb-group');
      misc.innerHTML =
        '<button class="pd-cbtn" data-act="fullscreen">' + PD.icon('expand') + '<span>全屏</span></button>' +
        '<button class="pd-cbtn" data-act="export">' + PD.icon('download') + '<span>导出</span></button>' +
        '<button class="pd-cbtn" data-act="office">' + PD.icon('desk') + '<span>办公台</span></button>';
      row.appendChild(misc);

      bar.appendChild(row);

      /* ---- 第二行：批注便签条 ---- */
      var strip = U.el('div', 'pd-cb-strip');
      strip.innerHTML =
        '<div class="pd-cb-strip-head">' +
        '<b>' + PD.icon('comment') + '<span>本页批注</span> <span class="pd-badge" id="pd-cb-note-count" style="background:rgba(255,138,61,.18);color:#ffb27a">0</span></b>' +
        '<i id="pd-cb-note-sub">点「+」写一句，讲到哪里批到哪里</i>' +
        '</div>' +
        '<div class="pd-cb-notes" id="pd-cb-notes"></div>' +
        '<div class="pd-cb-quick">' +
        '<input id="pd-cb-input" placeholder="写一句批注，回车保存…" />' +
        '<button data-act="add-note">' + PD.icon('plus') + '批注</button>' +
        '</div>';
      bar.appendChild(strip);

      this.bindBar(bar, app);
      PD.mountIcons(bar);
      this._bar = bar;
    },

    bindBar: function (bar, app) {
      var self = this;
      var annos = app.annos;

      bar.addEventListener('click', function (e) {
        var tool = e.target.closest('[data-tool]');
        if (tool) {
          var t = tool.getAttribute('data-tool');
          annos.setTool(annos.tool === t ? null : t);
          self.refresh(app);
          return;
        }
        var color = e.target.closest('[data-color]');
        if (color) {
          annos.setColor(color.getAttribute('data-color'));
          U.qsa('[data-color]', bar).forEach(function (b) { b.setAttribute('aria-pressed', 'false'); });
          color.setAttribute('aria-pressed', 'true');
          return;
        }
        var wd = e.target.closest('[data-width]');
        if (wd) {
          annos.setWidth(parseFloat(wd.getAttribute('data-width')) / 1000);
          U.qsa('[data-width]', bar).forEach(function (b) { b.setAttribute('aria-pressed', 'false'); });
          wd.setAttribute('aria-pressed', 'true');
          return;
        }
        var fx = e.target.closest('[data-fx]');
        if (fx) { self.toggleFx(fx.getAttribute('data-fx'), app); return; }

        var act = e.target.closest('[data-act]');
        if (!act) return;
        var a = act.getAttribute('data-act');
        switch (a) {
          case 'prev': app.viewer.prev(); break;
          case 'next': app.viewer.next(); break;
          case 'undo': app.annos.undo(); break;
          case 'clear':
            if (!app.annos.byPage(app.viewer.currentPage).length) { PD.ui.toast('本页还没有批注'); break; }
            PD.ui.confirm('清除本页批注', '第 ' + app.viewer.currentPage + ' 页的批注将被删除（可撤销）。', { okText: '清除' })
              .then(function (ok) {
                if (ok) { app.annos.clearPage(app.viewer.currentPage); PD.ui.toast('已清除', { kind: 'ok' }); }
              });
            break;
          case 'export': app.showExportMenu(act); break;
          case 'fullscreen': PD.ui.toggleFullscreen(); break;
          case 'office': app.setScene('office'); break;
          case 'timer-toggle': self.toggleTimer(); break;
          case 'timer-reset': self.resetTimer(); break;
          case 'add-note': self.submitQuickNote(app); break;
        }
      });

      var input = bar.querySelector('#pd-cb-input');
      input.addEventListener('keydown', function (e) {
        e.stopPropagation();
        if (e.key === 'Enter') self.submitQuickNote(app);
        if (e.key === 'Escape') input.blur();
      });

      annos.setColor(COLORS[0]);
      annos.setWidth(WIDTHS[0] / 1000);

      ['annotation:add', 'annotation:remove', 'annotation:clear', 'annotations:loaded', 'doc:loaded', 'page:change']
        .forEach(function (evt) { PD.bus.on(evt, function () { self.renderNotes(app); }); });
    },

    submitQuickNote: function (app) {
      var input = document.getElementById('pd-cb-input');
      if (!input) return;
      var text = input.value.trim();
      if (!text) { input.focus(); return; }
      app.annos.addNote(text, app.viewer.currentPage);
      input.value = '';
      PD.ui.toast('已添加批注', { kind: 'ok', duration: 1200 });
      app.annos.setTool(app.annos.tool); // 保持当前工具
    },

    /* =============== 批注便签条 =============== */
    renderNotes: function (app) {
      var host = document.getElementById('pd-cb-notes');
      if (!host) return;
      var page = app.viewer.currentPage;
      var all = app.annos.items;
      var list = (this._scope === 'page' ? all.filter(function (a) { return a.page === page; }) : all)
        .slice()
        .sort(function (a, b) { return b.createdAt - a.createdAt; });

      var countEl = document.getElementById('pd-cb-note-count');
      var subEl = document.getElementById('pd-cb-note-sub');
      var pageCount = all.filter(function (a) { return a.page === page; }).length;
      if (countEl) countEl.textContent = pageCount;
      if (subEl) {
        subEl.textContent = all.length
          ? '共 ' + all.length + ' 条 · 点卡片跳到该页'
          : '点「+」写一句，讲到哪里批到哪里';
      }

      host.innerHTML = '';
      if (!list.length) {
        host.innerHTML = '<div class="pd-cb-empty">' + PD.icon('bulb') + '<span>' +
          (this._scope === 'page' ? '这一页还没有批注，写一条试试' : '还没有任何批注') + '</span></div>';
        return;
      }

      var typeName = { ink: '手写', marker: '高亮', rect: '框选', arrow: '箭头', note: '批注' };
      list.slice(0, 40).forEach(function (a) {
        var card = U.el('div', 'pd-cb-note');
        card.style.setProperty('--c', a.color || '#ff5a4d');
        card.innerHTML =
          '<div class="pd-cb-note-body">' +
          '<div class="pd-cb-note-top"><b>P' + a.page + '</b><span>' + (typeName[a.type] || a.type) + '</span><span>' + U.formatTime(a.createdAt) + '</span></div>' +
          '<div class="pd-cb-note-text">' + U.escapeHtml(a.text || '（' + (typeName[a.type] || a.type) + '）') + '</div>' +
          '</div>' +
          '<button class="pd-cb-note-del" title="删除">' + PD.icon('close') + '</button>';
        card.addEventListener('click', function (e) {
          if (e.target.closest('.pd-cb-note-del')) {
            app.annos.remove(a.id);
            return;
          }
          if (a.page !== app.viewer.currentPage) app.viewer.gotoPage(a.page);
          else app.annos.redraw(a.page);
        });
        host.appendChild(card);
      });
    },

    /* =============== 讲课特效 =============== */
    toggleFx: function (name, app) {
      var self = this;
      var turningOn = !this._fx[name];
      if (turningOn) this._disableAllFx();
      this._fx[name] = turningOn;
      var btn = document.querySelector('[data-fx="' + name + '"]');
      if (btn) btn.setAttribute('aria-pressed', String(turningOn));

      var vp = document.getElementById('pd-viewport');
      if (name === 'laser') this._setLaser(turningOn, app);
      if (name === 'spotlight') {
        var sp = document.getElementById('pd-spotlight');
        sp.setAttribute('data-active', String(turningOn));
        if (turningOn) this._initSpotlight(app);
      }
      if (name === 'curtain') {
        var cur = document.getElementById('pd-curtain');
        cur.setAttribute('data-active', String(turningOn));
        if (turningOn) this._initCurtain(); else this._unbindCurtain();
      }
      if (name === 'loupe') {
        var lp = document.getElementById('pd-loupe');
        lp.setAttribute('data-active', String(turningOn));
        if (turningOn) this._startLoupe(app); else this._stopLoupe();
      }
      app.bus.emit('classroom:fx', { name: name, active: turningOn });
    },

    _disableAllFx: function () {
      var self = this;
      ['laser', 'spotlight', 'curtain', 'loupe'].forEach(function (n) {
        if (self._fx[n]) {
          self._fx[n] = false;
          var b = document.querySelector('[data-fx="' + n + '"]');
          if (b) b.setAttribute('aria-pressed', 'false');
        }
      });
      var sp = document.getElementById('pd-spotlight');
      if (sp) sp.setAttribute('data-active', 'false');
      var cur = document.getElementById('pd-curtain');
      if (cur) cur.setAttribute('data-active', 'false');
      var lp = document.getElementById('pd-loupe');
      if (lp) lp.setAttribute('data-active', 'false');
      this._setLaser(false);
      this._stopLoupe();
      this._unbindCurtain();
    },

    /* ---- 激光笔 ---- */
    _setLaser: function (on, app) {
      var canvas = document.getElementById('pd-laser');
      var vp = document.getElementById('pd-viewport');
      if (!canvas) return;
      var self = this;

      if (!on) {
        canvas.setAttribute('data-active', 'false');
        if (this._laserLoop) { cancelAnimationFrame(this._laserLoop); this._laserLoop = null; }
        if (this._laserOff) { this._laserOff(); this._laserOff = null; }
        var ctx = canvas.getContext('2d');
        ctx && ctx.clearRect(0, 0, canvas.width, canvas.height);
        return;
      }

      canvas.setAttribute('data-active', 'true');
      var dpr = Math.min(w.devicePixelRatio || 1, 2);
      canvas.width = Math.round(vp.clientWidth * dpr);
      canvas.height = Math.round(vp.clientHeight * dpr);
      var ctx = canvas.getContext('2d');
      ctx.scale(dpr, dpr);

      var pts = [];
      var onMove = function (e) {
        var r = vp.getBoundingClientRect();
        pts.push({ x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() });
        if (pts.length > 64) pts.shift();
      };
      vp.addEventListener('pointermove', onMove, { passive: true });
      vp.addEventListener('pointerdown', onMove, { passive: true });
      this._laserOff = function () {
        vp.removeEventListener('pointermove', onMove);
        vp.removeEventListener('pointerdown', onMove);
      };

      var draw = function () {
        var now = performance.now();
        ctx.clearRect(0, 0, vp.clientWidth, vp.clientHeight);
        pts = pts.filter(function (p) { return now - p.t < 900; });
        for (var i = 0; i < pts.length; i++) {
          var age = (now - pts[i].t) / 900;
          var alpha = 1 - age;
          var rad = (1 - age) * 7 + 2;
          var g = ctx.createRadialGradient(pts[i].x, pts[i].y, 0, pts[i].x, pts[i].y, rad * 2.4);
          g.addColorStop(0, 'rgba(255,70,60,' + (0.85 * alpha) + ')');
          g.addColorStop(0.45, 'rgba(255,50,40,' + (0.35 * alpha) + ')');
          g.addColorStop(1, 'rgba(255,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(pts[i].x, pts[i].y, rad * 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
        self._laserLoop = requestAnimationFrame(draw);
      };
      draw();
    },

    /* ---- 聚光灯 ---- */
    _initSpotlight: function (app) {
      var sp = document.getElementById('pd-spotlight');
      var vp = document.getElementById('pd-viewport');
      var r = vp.clientWidth, radius = Math.min(vp.clientWidth, vp.clientHeight) * 0.3;
      var move = function (e) {
        var box = vp.getBoundingClientRect();
        var x = e.clientX - box.left, y = e.clientY - box.top;
        sp.style.background =
          'radial-gradient(circle ' + radius + 'px at ' + x + 'px ' + y + 'px, rgba(0,0,0,0) 0%, rgba(0,0,0,0) 62%, rgba(0,0,0,0.92) 100%)';
      };
      sp.style.background = 'rgba(0,0,0,0.92)';
      vp.addEventListener('pointermove', move, { passive: true });
      vp.addEventListener('pointerdown', move, { passive: true });
      this._spotOff = function () {
        vp.removeEventListener('pointermove', move);
        vp.removeEventListener('pointerdown', move);
      };
    },

    /* ---- 幕布 ---- */
    _initCurtain: function () {
      var cur = document.getElementById('pd-curtain');
      var hole = cur.querySelector('.pd-curtain-hole');
      if (!hole) return;
      var vp = document.getElementById('pd-viewport');
      var W = vp.clientWidth, H = vp.clientHeight;

      if (!hole.dataset.init) {
        var hw = W * 0.62, hh = H * 0.58;
        hole.style.width = hw + 'px';
        hole.style.height = hh + 'px';
        hole.style.left = (W - hw) / 2 + 'px';
        hole.style.top = (H - hh) / 2 + 'px';
        hole.dataset.init = '1';
      }

      var state = null;
      var onDown = function (e) {
        state = {
          x: e.clientX, y: e.clientY,
          left: parseFloat(hole.style.left), top: parseFloat(hole.style.top),
          w: parseFloat(hole.style.width), h: parseFloat(hole.style.height)
        };
        hole.setPointerCapture(e.pointerId);
        e.stopPropagation();
        e.preventDefault();
      };
      var onMove = function (e) {
        if (!state) return;
        var dx = e.clientX - state.x, dy = e.clientY - state.y;
        hole.style.left = state.left + dx + 'px';
        hole.style.top = state.top + dy + 'px';
      };
      var onUp = function () { state = null; };
      hole.addEventListener('pointerdown', onDown);
      hole.addEventListener('pointermove', onMove);
      hole.addEventListener('pointerup', onUp);

      // 滚轮缩放幕布开口
      var onWheel = function (e) {
        e.preventDefault();
        var w0 = parseFloat(hole.style.width), h0 = parseFloat(hole.style.height);
        var f = e.deltaY > 0 ? 0.94 : 1.06;
        hole.style.width = U.clamp(w0 * f, 80, vp.clientWidth) + 'px';
        hole.style.height = U.clamp(h0 * f, 80, vp.clientHeight) + 'px';
      };
      cur.addEventListener('wheel', onWheel, { passive: false });

      this._curtainOff = function () {
        hole.removeEventListener('pointerdown', onDown);
        hole.removeEventListener('pointermove', onMove);
        hole.removeEventListener('pointerup', onUp);
        cur.removeEventListener('wheel', onWheel);
      };
    },

    _unbindCurtain: function () {
      if (this._curtainOff) { this._curtainOff(); this._curtainOff = null; }
    },

    /* ---- 放大镜 ---- */
    _startLoupe: function (app) {
      var self = this;
      var vp = document.getElementById('pd-viewport');
      var canvas = document.getElementById('pd-loupe');
      var dpr = Math.min(w.devicePixelRatio || 1, 2);
      var SIZE = 220;
      canvas.width = SIZE * dpr;
      canvas.height = SIZE * dpr;
      var ctx = canvas.getContext('2d');
      var pos = null;

      var onMove = function (e) {
        var r = vp.getBoundingClientRect();
        pos = { x: e.clientX - r.left, y: e.clientY - r.top, cx: e.clientX, cy: e.clientY, vpLeft: r.left, vpTop: r.top };
        canvas.style.left = pos.x + 'px';
        canvas.style.top = pos.y + 'px';
      };
      vp.addEventListener('pointermove', onMove, { passive: true });
      this._loupeOff = function () { vp.removeEventListener('pointermove', onMove); };

      var tick = function () {
        if (!self._fx.loupe) { self._loupeLoop = null; return; }
        if (pos) {
          var pm = app.viewer._pageAtScreenY(pos.y);
          if (pm && pm.canvas && pm.canvas.width > 1) {
            var r = pm.el.getBoundingClientRect();
            var scale = pm.canvas.width / r.width; // 位图/CSS 比
            var ZOOM = 2.4;
            var srcW = (SIZE / ZOOM) * scale;
            var srcX = ((pos.cx - r.left) * scale) - srcW / 2;
            var srcY = ((pos.cy - r.top) * scale) - srcW / 2;
            ctx.save();
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.imageSmoothingEnabled = true;
            try {
              ctx.drawImage(pm.canvas, srcX, srcY, srcW, srcW, 0, 0, canvas.width, canvas.height);
              if (pm.inkEl) ctx.drawImage(pm.inkEl, srcX, srcY, srcW, srcW, 0, 0, canvas.width, canvas.height);
            } catch (err) {}
            ctx.restore();
          }
        }
        self._loupeLoop = requestAnimationFrame(tick);
      };
      if (this._loupeLoop) cancelAnimationFrame(this._loupeLoop);
      tick();
    },

    _stopLoupe: function () {
      if (this._loupeLoop) { cancelAnimationFrame(this._loupeLoop); this._loupeLoop = null; }
      if (this._loupeOff) { this._loupeOff(); this._loupeOff = null; }
    },

    /* =============== 计时器 =============== */
    toggleTimer: function () {
      if (this._timer) {
        if (this._timer.running) this.pauseTimer();
        else this.startTimer();
      } else {
        this.resetTimer();
        this.startTimer();
      }
    },

    resetTimer: function (seconds) {
      this.stopTimer();
      this._timer = { total: seconds || 300, left: seconds || 300, running: false };
      this.paintTimer();
    },

    startTimer: function () {
      if (!this._timer) this.resetTimer();
      var self = this;
      this._timer.running = true;
      clearInterval(this._timerHandle);
      var box = document.getElementById('pd-cb-time').closest('.pd-cb-timer');
      if (box) box.setAttribute('data-running', 'true');
      var btn = document.querySelector('[data-act="timer-toggle"]');
      if (btn) btn.innerHTML = PD.icon('pause');
      this._timer.last = Date.now();
      this._timerHandle = setInterval(function () {
        var t = self._timer;
        var now = Date.now();
        t.left -= (now - t.last) / 1000;
        t.last = now;
        if (t.left <= 0) {
          t.left = 0;
          self.stopTimer();
          var b2 = document.querySelector('.pd-cb-timer');
          if (b2) b2.setAttribute('data-alarm', 'true');
          PD.ui.toast('时间到！', { kind: 'warn', duration: 4000, icon: 'clock' });
          self.app.bus.emit('classroom:timer', { state: 'done' });
          setTimeout(function () {
            var b3 = document.querySelector('.pd-cb-timer');
            if (b3) b3.removeAttribute('data-alarm');
          }, 6000);
        }
        self.paintTimer();
      }, 250);
      this.app.bus.emit('classroom:timer', { state: 'start', left: this._timer.left });
    },

    pauseTimer: function () {
      if (!this._timer) return;
      clearInterval(this._timerHandle);
      this._timer.running = false;
      var box = document.querySelector('.pd-cb-timer');
      if (box) box.setAttribute('data-running', 'false');
      var btn = document.querySelector('[data-act="timer-toggle"]');
      if (btn) btn.innerHTML = PD.icon('play');
      this.app.bus.emit('classroom:timer', { state: 'pause', left: this._timer.left });
    },

    stopTimer: function () {
      clearInterval(this._timerHandle);
      if (this._timer) this._timer.running = false;
      var box = document.querySelector('.pd-cb-timer');
      if (box) box.setAttribute('data-running', 'false');
      var btn = document.querySelector('[data-act="timer-toggle"]');
      if (btn) btn.innerHTML = PD.icon('play');
    },

    paintTimer: function () {
      var el = document.getElementById('pd-cb-time');
      if (!el || !this._timer) return;
      var left = Math.max(0, Math.round(this._timer.left));
      var m = Math.floor(left / 60), s = left % 60;
      el.textContent = (m < 10 ? '0' + m : m) + ':' + (s < 10 ? '0' + s : s);
    },

    /* =============== 手势翻页 =============== */
    bindGestures: function (app) {
      var self = this;
      var vp = document.getElementById('pd-viewport');
      var start = null;

      vp.addEventListener('pointerdown', function (e) {
        if (e.pointerType === 'mouse') return; // 鼠标用按钮
        if (app.annos.tool) return;
        start = { x: e.clientX, y: e.clientY, t: Date.now() };
      }, { passive: true });

      vp.addEventListener('pointerup', function (e) {
        if (!start) return;
        var dx = e.clientX - start.x, dy = e.clientY - start.y;
        var dt = Date.now() - start.t;
        start = null;
        if (dt > 700) return;
        if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
        if (dx < 0) app.viewer.next();
        else app.viewer.prev();
      }, { passive: true });
    },

    /* =============== 刷新 =============== */
    refresh: function (app) {
      var v = app.viewer;
      var pageEl = document.getElementById('pd-cb-page');
      var totalEl = document.getElementById('pd-cb-total');
      if (pageEl) pageEl.textContent = v && v.doc ? v.currentPage : '1';
      if (totalEl) totalEl.textContent = '/ ' + (v && v.doc ? v.numPages : 0);

      U.qsa('[data-tool]', this._bar || document).forEach(function (b) {
        b.setAttribute('aria-pressed', String(app.annos.tool === b.getAttribute('data-tool')));
      });
      U.qsa('[data-color]', this._bar || document).forEach(function (b) {
        b.setAttribute('aria-pressed', String(app.annos.color === b.getAttribute('data-color')));
      });
      this.renderNotes(app);
    },

    onPageChange: function (app, p) {
      var pageEl = document.getElementById('pd-cb-page');
      var totalEl = document.getElementById('pd-cb-total');
      if (pageEl) pageEl.textContent = p.page;
      if (totalEl) totalEl.textContent = '/ ' + p.total;
      this.renderNotes(app);
      this._animatePage(app, p);
    },

    _animatePage: function (app, p) {
      if (app.viewer.layout !== 'single') return;
      var el = document.querySelector('.pd-page[data-page="' + p.page + '"]');
      if (!el) return;
      el.classList.remove('pd-flip-in', 'pd-flip-back');
      void el.offsetWidth;
      el.classList.add(p.dir === 'prev' ? 'pd-flip-back' : 'pd-flip-in');
    },

    onDocLoaded: function (app) {
      this.refresh(app);
      var v = app.viewer;
      if (v && v.doc) { v.setLayout('single'); v.fitPage(); }
      this.mount(app);
    },

    onZoomChange: function () { /* 讲台不显示缩放比例，减少干扰 */ }
  };

  PD.ScenarioClassroom = classroom;
  R.registerScenario({ id: 'classroom', label: '教室讲台', impl: classroom });

})(window);
