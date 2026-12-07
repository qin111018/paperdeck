/* ============================================================
   PaperDeck · viewer.js —— PDF 渲染引擎
   设计要点：
   1) 只绘制视口附近的页面（虚拟化），渲染队列并发 2，可抢占
   2) 缩放时先 CSS transform 预览，手势空闲后再按新比例重新栅格化
   3) 每页三张层：canvas 位图 / text layer DOM / ink 画布（批注）
   4) 所有尺寸基于 base（scale=1 且带旋转）计算，布局稳定不跳动
   ============================================================ */
(function (w) {
  'use strict';
  var PD = (w.PD = w.PD || {});
  var U = PD.util;

  var RENDER_AHEAD = 1.35; // 视口上下各预渲染多少屏
  var PIXEL_BUDGET = 4.6e6; // 单页最大像素，防止 4K 屏爆显存
  var MAX_CONCURRENT = 2;

  function Viewer(opts) {
    opts = opts || {};
    this.viewport = opts.viewport;
    this.pagesEl = opts.pagesEl;
    this.bus = opts.bus || PD.bus;

    this.doc = null;
    this.fileName = '';
    this.fileSize = 0;
    this.pageModels = [];
    this.numPages = 0;
    this.scale = 1;
    this.rotation = 0;
    this.layout = 'scroll'; // scroll | single | spread
    this.fitMode = 'width'; // width | page | custom
    this.currentPage = 1;
    this.spreadFirst = 1;

    this._queue = [];
    this._running = 0;
    this._preview = 1;
    this._lastFocal = null;
    this._destroyed = false;
    this._textCache = Object.create(null);
    this._renderToken = 0;

    this._bind();
  }

  /* ---------------- 事件绑定 ---------------- */
  Viewer.prototype._bind = function () {
    var self = this;

    this._onScroll = U.raf(function () {
      self._syncCurrentPage();
      self._schedule();
    });
    this.viewport.addEventListener('scroll', this._onScroll, { passive: true });

    // 滚轮缩放（Ctrl / ⌘ + 滚轮，触控板双指捏合也走这里）
    this._onWheel = function (e) {
      if (!self.doc) return;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        if (self._inertiaTimer) { clearTimeout(self._inertiaTimer); self._inertiaTimer = 0; }
        var factor = Math.exp(-e.deltaY * 0.0022);
        self._zoomPreview(self._focalFromEvent(e), factor);
      }
    };
    this.viewport.addEventListener('wheel', this._onWheel, { passive: false });

    // 双指捏合 + 单指拖动（触控大屏）
    this._pointers = new Map();
    this.viewport.addEventListener('pointerdown', function (e) {
      if (!self.doc) return;
      if (e.target.closest('input,textarea,.pd-pin,.pd-note-pop,button')) return;
      if (self._toolActive && self._toolActive !== 'hand' && self._toolActive !== 'select') return;
      self._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (self._pointers.size === 2) {
        self._pinchStart = self._pinchInfo();
      }
      if (self.panMode && self._pointers.size === 1) {
        self._panState = {
          x: e.clientX, y: e.clientY,
          left: self.viewport.scrollLeft, top: self.viewport.scrollTop
        };
        self.viewport.setPointerCapture(e.pointerId);
      }
    });
    this.viewport.addEventListener('pointermove', function (e) {
      if (!self._pointers.has(e.pointerId)) return;
      self._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (self._pointers.size === 2 && self._pinchStart) {
        var info = self._pinchInfo();
        if (!info || !self._pinchStart.dist) return;
        e.preventDefault();
        var factor = info.dist / self._pinchStart.dist;
        self._pinchStart = info;
        self._zoomPreview(info.center, factor);
        return;
      }
      if (self._panState) {
        self.viewport.scrollLeft = self._panState.left - (e.clientX - self._panState.x);
        self.viewport.scrollTop = self._panState.top - (e.clientY - self._panState.y);
      }
    });
    var endPointer = function (e) {
      self._pointers.delete(e.pointerId);
      if (self._pointers.size < 2) self._pinchStart = null;
      if (self._panState && self._pointers.size === 0) self._panState = null;
    };
    this.viewport.addEventListener('pointerup', endPointer);
    this.viewport.addEventListener('pointercancel', endPointer);

    // 尺寸变化
    var selfResize = U.raf(function () {
      if (!self.doc) return;
      self.refit();
    });
    if (w.ResizeObserver) {
      this._ro = new ResizeObserver(selfResize);
      this._ro.observe(this.viewport);
    }
    // 双保险：全屏 / 旋转屏幕 / 浏览器缩放都会触发 resize
    w.addEventListener('resize', selfResize);
  };

  Viewer.prototype._focalFromEvent = function (e) {
    var r = this.viewport.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  Viewer.prototype._pinchInfo = function () {
    var pts = Array.from(this._pointers.values());
    if (pts.length < 2) return null;
    var dx = pts[0].x - pts[1].x, dy = pts[0].y - pts[1].y;
    var r = this.viewport.getBoundingClientRect();
    return {
      dist: Math.hypot(dx, dy),
      center: { x: (pts[0].x + pts[1].x) / 2 - r.left, y: (pts[0].y + pts[1].y) / 2 - r.top }
    };
  };

  /* ---------------- 打开文档 ---------------- */
  Viewer.prototype.load = function (src) {
    var self = this;
    this.destroyDoc();
    this.fileName = src.name || 'document.pdf';
    this.fileSize = src.size || 0;

    if (typeof pdfjsLib === 'undefined') {
      return Promise.reject(new Error('pdf.js 未加载，请检查 vendor/pdf.min.js'));
    }

    var params = {
      cMapUrl: 'vendor/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: 'vendor/standard_fonts/',
      enableXfa: false
    };
    if (src.data) params.data = src.data;
    else params.url = src.url;
    if (src.password) params.password = src.password;

    var task = pdfjsLib.getDocument(params);
    this._loadTask = task;

    return task.promise.then(function (doc) {
      if (self._destroyed) { doc.destroy(); return null; }
      self.doc = doc;
      self.numPages = doc.numPages;
      self.rotation = 0;
      self.currentPage = 1;
      self.bus.emit('doc:open', {
        name: self.fileName,
        pages: doc.numPages,
        fingerprint: doc.fingerprints ? doc.fingerprints[0] : String(Date.now())
      });
      return self._buildPages();
    }).then(function () {
      if (!self.doc) return null;
      return self._loadSizes().then(function () {
        self._layoutSizes();
        self.refit();
        self.bus.emit('doc:loaded', {
          name: self.fileName,
          pages: self.numPages,
          fingerprint: self.fingerprint()
        });
        return self.doc;
      });
    });
  };

  Viewer.prototype.fingerprint = function () {
    if (!this.doc) return '';
    return (this.doc.fingerprints && this.doc.fingerprints[0]) || (this.fileName + ':' + this.numPages);
  };

  Viewer.prototype._buildPages = function () {
    var self = this;
    this.pageModels = [];
    this.pagesEl.innerHTML = '';
    var frag = document.createDocumentFragment();

    for (var i = 1; i <= this.numPages; i++) {
      var el = document.createElement('div');
      el.className = 'pd-page';
      el.setAttribute('data-page', String(i));
      el.setAttribute('data-label', '第 ' + i + ' 页');
      el.setAttribute('data-unrendered', 'true');

      var canvas = document.createElement('canvas');
      canvas.className = 'pd-canvas';

      var textEl = document.createElement('div');
      textEl.className = 'pd-text-layer';

      var inkEl = document.createElement('canvas');
      inkEl.className = 'pd-ink';

      var annoEl = document.createElement('div');
      annoEl.className = 'pd-anno-dom';

      var tag = document.createElement('span');
      tag.className = 'pd-page-tag';
      tag.textContent = i + ' / ' + this.numPages;

      el.appendChild(canvas);
      el.appendChild(textEl);
      el.appendChild(inkEl);
      el.appendChild(annoEl);
      el.appendChild(tag);

      frag.appendChild(el);

      this.pageModels.push({
        index: i,
        el: el,
        canvas: canvas,
        ctx: canvas.getContext('2d', { alpha: false }),
        textEl: textEl,
        inkEl: inkEl,
        annoEl: annoEl,
        pdfPage: null,
        baseW: 612,
        baseH: 792,
        top: 0,
        height: 0,
        rendered: false,
        renderedScale: 0,
        textRendered: false,
        task: null,
        textTask: null
      });
    }
    this.pagesEl.appendChild(frag);
    this.pagesEl.setAttribute('data-layout', this.layout);
    return Promise.resolve();
  };

  /** 读取每页真实尺寸（分批，避免一次性塞爆 worker） */
  Viewer.prototype._loadSizes = function () {
    var self = this;
    var i = 1;
    var BATCH = 16;

    function next() {
      if (i > self.numPages || !self.doc) return Promise.resolve();
      var ids = [];
      for (var k = 0; k < BATCH && i + k <= self.numPages; k++) ids.push(i + k);
      return Promise.all(ids.map(function (n) {
        return self.doc.getPage(n).then(function (page) {
          var pm = self.pageModels[n - 1];
          if (!pm || pm.pdfPage) return;
          pm.pdfPage = page;
          var vp = page.getViewport({ scale: 1, rotation: self.rotation });
          pm.baseW = vp.width;
          pm.baseH = vp.height;
        }).catch(function () {});
      })).then(function () {
        i += BATCH;
        return next();
      });
    }
    return next();
  };

  Viewer.prototype._dpr = function () {
    return Math.min(w.devicePixelRatio || 1, 2);
  };

  /* ---------------- 尺寸 / 布局 ---------------- */
  Viewer.prototype._layoutSizes = function () {
    var scale = this.scale;
    for (var i = 0; i < this.pageModels.length; i++) {
      var pm = this.pageModels[i];
      var wpx = Math.max(1, Math.round(pm.baseW * scale));
      var hpx = Math.max(1, Math.round(pm.baseH * scale));
      pm.el.style.width = wpx + 'px';
      pm.el.style.height = hpx + 'px';
      pm.w = wpx;
      pm.h = hpx;
      if (Math.abs((pm.renderedScale || 0) - scale) / scale > 0.02) pm.rendered = false;
    }
    this._applyLayoutVisibility();
    this._measure();
    this.bus.emit('pages:resize', { scale: scale, rotation: this.rotation });
  };

  Viewer.prototype._applyLayoutVisibility = function () {
    var single = this.layout !== 'scroll';
    for (var i = 0; i < this.pageModels.length; i++) {
      var pm = this.pageModels[i];
      var show = true;
      if (single) {
        if (this.layout === 'spread') {
          var a = this.currentPage;
          var b = a % 2 === 1 ? a + 1 : a - 1; // 奇数左、偶数右
          show = pm.index === a || (b >= 1 && b <= this.numPages && pm.index === b);
        } else {
          show = pm.index === this.currentPage;
        }
      }
      pm.el.style.display = show ? '' : 'none';
    }
    this.pagesEl.setAttribute('data-layout', this.layout);
  };

  Viewer.prototype._measure = function () {
    for (var i = 0; i < this.pageModels.length; i++) {
      var pm = this.pageModels[i];
      if (!pm.el) continue;
      pm.top = pm.el.offsetTop;
      pm.height = pm.el.offsetHeight;
    }
  };

  Viewer.prototype.setLayout = function (layout) {
    if (layout === this.layout) return;
    this.layout = layout;
    this.pagesEl.setAttribute('data-layout', layout);
    if (layout !== 'scroll') {
      this.currentPage = U.clamp(this.currentPage, 1, this.numPages || 1);
    }
    this._layoutSizes();
    this._applyFit(this.fitMode === 'custom' ? 'page' : this.fitMode, { keepScale: true });
    this._schedule(true);
    this.bus.emit('layout:change', layout);
  };

  /* ---------------- 缩放 ---------------- */
  Viewer.prototype.setScale = function (scale, opts) {
    opts = opts || {};
    scale = U.clamp(scale, 0.12, 8);
    if (Math.abs(scale - this.scale) < 0.001) return;

    var vpRect = this.viewport.getBoundingClientRect();
    var focal = opts.anchor || { x: vpRect.width / 2, y: vpRect.height / 2 };

    // 记录焦点所在页面及页内相对位置，缩放后还原，视觉上「放大以鼠标为中心」
    var pm = this._pageAtScreenY(focal.y);
    var ratioInPage = pm ? (this.viewport.scrollTop + focal.y - pm.top) / Math.max(1, pm.height) : 0;

    this.scale = scale;
    this.fitMode = opts.fitMode || 'custom';
    this.pagesEl.style.transform = '';
    this.pagesEl.style.transformOrigin = '';
    this._preview = scale;

    this._layoutSizes();

    if (pm && this.layout === 'scroll') {
      var newTop = pm.top + ratioInPage * pm.height - focal.y;
      this.viewport.scrollTop = Math.max(0, newTop);
    } else if (this.layout !== 'scroll' && pm) {
      // 单页模式：保持居中即可
      this.viewport.scrollTop = Math.max(0, (pm.height - vpRect.height) / 2 + pm.top);
    }

    this._schedule(true);
    this.bus.emit('zoom:change', { scale: scale, fitMode: this.fitMode });
  };

  Viewer.prototype.zoomBy = function (factor, anchor) {
    this.setScale(this.scale * factor, { anchor: anchor });
  };

  Viewer.prototype._zoomPreview = function (focal, factor) {
    if (!this.doc) return;
    this._lastFocal = focal;
    this._preview = U.clamp(this._preview * factor, 0.12, 8);

    var k = this._preview / this.scale;
    var px = this.viewport.scrollLeft + focal.x;
    var py = this.viewport.scrollTop + focal.y;
    this.pagesEl.style.transformOrigin = px + 'px ' + py + 'px';
    this.pagesEl.style.transform = 'scale(' + k.toFixed(4) + ')';

    // 手势停下 160ms 后提交为真实比例
    if (this._inertiaTimer) clearTimeout(this._inertiaTimer);
    var self = this;
    this._inertiaTimer = setTimeout(function () {
      self._inertiaTimer = 0;
      var target = self._preview;
      var f = self._lastFocal;
      self.pagesEl.style.transform = '';
      self.pagesEl.style.transformOrigin = '';
      self._preview = self.scale;
      self.setScale(target, { anchor: f });
    }, 160);
  };

  Viewer.prototype._pageAtScreenY = function (y) {
    var scrollTop = this.viewport.scrollTop;
    var abs = scrollTop + y;
    var best = null;
    for (var i = 0; i < this.pageModels.length; i++) {
      var pm = this.pageModels[i];
      if (pm.el.style.display === 'none') continue;
      if (abs >= pm.top && abs <= pm.top + pm.height) return pm;
      if (!best || Math.abs(pm.top + pm.height / 2 - abs) < Math.abs(best.top + best.height / 2 - abs)) best = pm;
    }
    return best;
  };

  Viewer.prototype._applyFit = function (mode, opts) {
    opts = opts || {};
    if (!this.pageModels.length) return;
    var vw = this.viewport.clientWidth;
    var vh = this.viewport.clientHeight;

    // 视口还没量到尺寸（挂载中/隐藏中）就先别算，等 refit 重试，
    // 否则会把缩放锁死在最小值 0.12。
    if (vw < 80 || vh < 80) return;

    var pm = this.pageModels[Math.min(this.currentPage - 1, this.pageModels.length - 1)] || this.pageModels[0];
    var padX = this.layout === 'scroll' ? 48 : 24;
    var padY = this.layout === 'scroll' ? 48 : 24;
    var s;

    if (mode === 'page') {
      s = Math.min((vw - padX) / pm.baseW, (vh - padY) / pm.baseH);
      if (this.layout === 'spread') s = Math.min(s, (vw - padX) / (pm.baseW * 2 + 12));
      this.fitMode = 'page';
    } else {
      s = (vw - padX) / pm.baseW;
      if (this.layout === 'spread') s = (vw - padX) / (pm.baseW * 2 + 12);
      this.fitMode = 'width';
    }
    if (opts.keepScale) { s = this.scale; }
    this.scale = U.clamp(s, 0.12, 8);
    this._preview = this.scale;
    this._layoutSizes();
    if (!opts.silent) this.bus.emit('zoom:change', { scale: this.scale, fitMode: this.fitMode });
  };

  /**
   * 自适应重排：视口尺寸就绪之前逐帧重试，切换场景 / 窗口变化 / 全屏后都调它。
   * 这是"缩放不会卡在 12%"的保险丝。
   */
  Viewer.prototype.refit = function (tries) {
    var self = this;
    if (!this.doc) return;

    tries = tries || 0;
    var vw = this.viewport.clientWidth;
    var vh = this.viewport.clientHeight;

    if (vw < 80 || vh < 80) {
      if (tries < 60) requestAnimationFrame(function () { self.refit(tries + 1); });
      return;
    }

    this._measure();
    if (this.fitMode !== 'custom') this._applyFit(this.fitMode, { silent: true });
    else this._layoutSizes();

    this._schedule(true);
  };

  Viewer.prototype.fitWidth = function () { this.setScale(this._calcFit('width'), { fitMode: 'width' }); };
  Viewer.prototype.fitPage = function () { this.setScale(this._calcFit('page'), { fitMode: 'page' }); };
  Viewer.prototype._calcFit = function (mode) {
    var vw = this.viewport.clientWidth, vh = this.viewport.clientHeight;
    var pm = this.pageModels[Math.min(this.currentPage - 1, this.pageModels.length - 1)] || this.pageModels[0];
    if (!pm) return 1;
    var pad = 48;
    if (mode === 'page') return Math.min((vw - pad) / pm.baseW, (vh - pad) / pm.baseH);
    return (vw - pad) / pm.baseW;
  };

  /* ---------------- 旋转 ---------------- */
  Viewer.prototype.rotate = function (delta) {
    if (!this.doc) return;
    this.rotation = (((this.rotation + (delta || 90)) % 360) + 360) % 360;
    var self = this;
    var jobs = this.pageModels.map(function (pm) {
      if (!pm.pdfPage) return Promise.resolve();
      var vp = pm.pdfPage.getViewport({ scale: 1, rotation: self.rotation });
      pm.baseW = vp.width;
      pm.baseH = vp.height;
      pm.rendered = false;
      pm.textRendered = false;
      return Promise.resolve();
    });
    Promise.all(jobs).then(function () {
      self._applyFit(self.fitMode === 'custom' ? 'width' : self.fitMode, { silent: true });
      self._schedule(true);
      self.bus.emit('rotate:change', self.rotation);
      self.bus.emit('zoom:change', { scale: self.scale, fitMode: self.fitMode });
    });
  };

  /* ---------------- 翻页 ---------------- */
  Viewer.prototype.gotoPage = function (n, opts) {
    opts = opts || {};
    if (!this.numPages) return;
    var prevPage = this.currentPage;
    n = U.clamp(Math.round(n), 1, this.numPages);
    this.currentPage = n;

    if (this.layout === 'scroll') {
      var pm = this.pageModels[n - 1];
      if (!pm) return;
      var top = pm.top - (opts.center === false ? 0 : 12);
      this.viewport.scrollTo({
        top: Math.max(0, top),
        behavior: opts.instant ? 'auto' : 'smooth'
      });
    } else {
      this._applyLayoutVisibility();
      this._schedule(true);
    }
    this.bus.emit('page:change', { page: n, total: this.numPages, dir: n >= prevPage ? 'next' : 'prev' });
  };

  Viewer.prototype.next = function () {
    if (this.currentPage >= this.numPages) return;
    if (this.layout === 'scroll') {
      var pm = this.pageModels[this.currentPage];
      if (pm) this.viewport.scrollTo({ top: pm.top - 12, behavior: 'smooth' });
      this.currentPage = Math.min(this.currentPage + 1, this.numPages);
      this.bus.emit('page:change', { page: this.currentPage, total: this.numPages, dir: 'next' });
    } else {
      this.gotoPage(this.currentPage + (this.layout === 'spread' ? 2 : 1));
    }
  };

  Viewer.prototype.prev = function () {
    if (this.currentPage <= 1) return;
    if (this.layout === 'scroll') {
      var pm = this.pageModels[this.currentPage - 2];
      if (pm) this.viewport.scrollTo({ top: pm.top - 12, behavior: 'smooth' });
      this.currentPage = Math.max(1, this.currentPage - 1);
      this.bus.emit('page:change', { page: this.currentPage, total: this.numPages, dir: 'prev' });
    } else {
      this.gotoPage(this.currentPage - (this.layout === 'spread' ? 2 : 1));
    }
  };

  Viewer.prototype._syncCurrentPage = function () {
    if (this.layout !== 'scroll' || !this.numPages) return;
    var probe = this.viewport.scrollTop + this.viewport.clientHeight * 0.38;
    var page = this.currentPage;
    for (var i = 0; i < this.pageModels.length; i++) {
      var pm = this.pageModels[i];
      if (pm.top <= probe && pm.top + pm.height > probe) { page = pm.index; break; }
    }
    if (page !== this.currentPage) {
      var prev = this.currentPage;
      this.currentPage = page;
      this.bus.emit('page:change', { page: page, total: this.numPages, dir: page >= prev ? 'next' : 'prev' });
    }
  };

  /* ---------------- 渲染调度 ---------------- */
  Viewer.prototype._schedule = function (force) {
    if (!this.doc || this._destroyed) return;
    var vh = this.viewport.clientHeight;
    var top = this.viewport.scrollTop - vh * RENDER_AHEAD;
    var bottom = this.viewport.scrollTop + vh * (1 + RENDER_AHEAD);
    var center = this.viewport.scrollTop + vh / 2;

    var candidates = [];
    for (var i = 0; i < this.pageModels.length; i++) {
      var pm = this.pageModels[i];
      if (pm.el.style.display === 'none') continue;
      if (pm.top + pm.height < top || pm.top > bottom) continue;
      if (!force && pm.rendered && Math.abs(pm.renderedScale - this.scale) / this.scale < 0.02) continue;
      candidates.push({ pm: pm, d: Math.abs(pm.top + pm.height / 2 - center) });
    }
    candidates.sort(function (a, b) { return a.d - b.d; });

    this._queue = candidates.map(function (c) { return c.pm; });
    this._pump();
  };

  Viewer.prototype._pump = function () {
    var self = this;
    while (this._running < MAX_CONCURRENT && this._queue.length) {
      var pm = this._queue.shift();
      if (!pm || pm.rendered) continue;
      this._running++;
      this._paint(pm).then(function () {
        self._running--;
        self._pump();
      }, function () {
        self._running--;
        self._pump();
      });
    }
  };

  Viewer.prototype._paint = function (pm) {
    var self = this;
    if (!pm.pdfPage) {
      return this.doc.getPage(pm.index).then(function (page) {
        pm.pdfPage = page;
        var vp = page.getViewport({ scale: 1, rotation: self.rotation });
        pm.baseW = vp.width;
        pm.baseH = vp.height;
        return self._paint(pm);
      });
    }

    var scale = this.scale;
    var dpr = this._dpr();
    var ratio = scale * dpr;
    var px = pm.baseW * ratio * pm.baseH * ratio;
    if (px > PIXEL_BUDGET) ratio *= Math.sqrt(PIXEL_BUDGET / px);

    var vp = pm.pdfPage.getViewport({ scale: ratio, rotation: this.rotation });
    var cw = Math.max(1, Math.floor(vp.width));
    var ch = Math.max(1, Math.floor(vp.height));

    if (pm.task) { try { pm.task.cancel(); } catch (e) {} pm.task = null; }

    if (pm.canvas.width !== cw || pm.canvas.height !== ch) {
      pm.canvas.width = cw;
      pm.canvas.height = ch;
    }

    var ctx = pm.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    var task = pm.pdfPage.render({ canvasContext: ctx, viewport: vp, intent: 'display' });
    pm.task = task;

    var token = ++this._renderToken;
    return task.promise.then(function () {
      if (self._destroyed) return;
      pm.task = null;
      pm.rendered = true;
      pm.renderedScale = scale;
      pm.el.removeAttribute('data-unrendered');
      self.bus.emit('page:render', { page: pm.index, pageModel: pm, scale: scale, token: token });
      // 文本层：让选择、搜索、插件都能拿到文字
      if (self.textLayerEnabled !== false) self._paintText(pm, token);
    }).catch(function (err) {
      if (err && err.name === 'RenderingCancelledException') return;
      console.warn('[PaperDeck] 页面渲染失败 #' + pm.index, err);
      pm.el.setAttribute('data-label', '第 ' + pm.index + ' 页渲染失败');
    });
  };

  Viewer.prototype._paintText = function (pm, token) {
    var self = this;
    if (pm.textRendered && Math.abs((pm.textScale || 0) - this.scale) / this.scale < 0.02) return;
    if (!pm.pdfPage || typeof pdfjsLib.renderTextLayer !== 'function') return;

    var vp = pm.pdfPage.getViewport({ scale: this.scale, rotation: this.rotation });
    var gen = ++this._textToken || (this._textToken = 1);

    pm.pdfPage.getTextContent({ includeMarkedContent: false }).then(function (tc) {
      if (self._destroyed) return;
      var container = pm.textEl;
      container.innerHTML = '';
      container.style.width = vp.width + 'px';
      container.style.height = vp.height + 'px';
      var textDivs = [];
      var opts = { container: container, viewport: vp, textDivs: textDivs };
      if ('textContentSource' in pdfjsLib.renderTextLayer) opts.textContentSource = tc;
      else opts.textContent = tc;
      try {
        var t = pdfjsLib.renderTextLayer(opts);
        if (t && t.promise) t.promise.catch(function () {});
      } catch (err) {
        try {
          pdfjsLib.renderTextLayer({ textContent: tc, container: container, viewport: vp, textDivs: textDivs });
        } catch (e) {}
      }
      pm.textRendered = true;
      pm.textScale = self.scale;
      pm.textDivs = textDivs;
      self.bus.emit('text:render', { page: pm.index, pageModel: pm, items: tc.items });
    }).catch(function () {});
  };

  /* ---------------- 文本抽取 / 搜索 ---------------- */
  Viewer.prototype.getPageText = function (n) {
    var self = this;
    if (this._textCache[n]) return Promise.resolve(this._textCache[n]);
    if (!this.doc) return Promise.resolve('');
    return this.doc.getPage(n).then(function (page) {
      return page.getTextContent({ includeMarkedContent: false });
    }).then(function (tc) {
      var out = tc.items.map(function (it) { return it.str; }).join(' ');
      self._textCache[n] = out;
      return out;
    }).catch(function () { return ''; });
  };

  Viewer.prototype.search = function (query, opts) {
    opts = opts || {};
    var self = this;
    var q = String(query || '').trim();
    if (!q || !this.doc) return Promise.resolve([]);
    var lower = q.toLowerCase();
    var hits = [];
    var i = 1;

    function step() {
      if (i > self.numPages || (opts.token && opts.token.cancelled)) return Promise.resolve(hits);
      var batch = [];
      for (var k = 0; k < 6 && i <= self.numPages; k++, i++) batch.push(i);
      return Promise.all(batch.map(function (n) {
        return self.getPageText(n).then(function (text) {
          if (!text) return;
          var idx = text.toLowerCase().indexOf(lower);
          while (idx >= 0) {
            hits.push({
              page: n,
              index: hits.length,
              snippet: text.slice(Math.max(0, idx - 34), idx + q.length + 40),
              offset: idx
            });
            idx = text.toLowerCase().indexOf(lower, idx + lower.length);
          }
        });
      })).then(function () {
        if (opts.onProgress) opts.onProgress({ scanned: Math.min(i, self.numPages), total: self.numPages });
        return step();
      });
    }
    return step();
  };

  /** 在已渲染的文本层上打高亮（dom 级，精准且零成本） */
  Viewer.prototype.highlightQuery = function (query, activeIndex) {
    this.clearHighlight();
    var q = String(query || '').trim().toLowerCase();
    if (!q) return 0;
    var count = 0;
    var spans = U.qsa('.pd-text-layer > span', this.pagesEl);
    for (var i = 0; i < spans.length; i++) {
      var span = spans[i];
      var text = (span.textContent || '').toLowerCase();
      if (text.indexOf(q) < 0) continue;
      span.classList.add('pd-found');
      if (activeIndex != null && count === activeIndex) span.classList.add('pd-found-current');
      count++;
    }
    return count;
  };

  Viewer.prototype.clearHighlight = function () {
    U.qsa('.pd-found, .pd-found-current', this.pagesEl).forEach(function (el) {
      el.classList.remove('pd-found', 'pd-found-current');
    });
  };

  /* ---------------- 缩略图 ---------------- */
  Viewer.prototype.renderThumb = function (n, canvas, width) {
    var self = this;
    if (!this.doc) return Promise.resolve();
    return this.doc.getPage(n).then(function (page) {
      var vp1 = page.getViewport({ scale: 1, rotation: self.rotation });
      var scale = (width || 132) / vp1.width;
      var vp = page.getViewport({ scale: scale * Math.min(w.devicePixelRatio || 1, 2), rotation: self.rotation });
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      var ctx = canvas.getContext('2d');
      return page.render({ canvasContext: ctx, viewport: vp }).promise;
    }).catch(function () {});
  };

  /* ---------------- 拖拽平移 ---------------- */
  Viewer.prototype.setPanMode = function (on) {
    this.panMode = !!on;
    this.viewport.style.cursor = on ? 'grab' : '';
  };

  Viewer.prototype.setActiveTool = function (tool) {
    this._toolActive = tool;
  };

  /* ---------------- 释放 ---------------- */
  Viewer.prototype.destroyDoc = function () {
    this._queue = [];
    this.pageModels.forEach(function (pm) {
      if (pm.task) { try { pm.task.cancel(); } catch (e) {} }
    });
    if (this.doc) {
      try { this.doc.destroy(); } catch (e) {}
    }
    this.doc = null;
    this.numPages = 0;
    this.pageModels = [];
    this._textCache = Object.create(null);
    if (this.pagesEl) this.pagesEl.innerHTML = '';
  };

  Viewer.prototype.destroy = function () {
    this._destroyed = true;
    this.destroyDoc();
    if (this._ro) this._ro.disconnect();
    this.viewport.removeEventListener('wheel', this._onWheel);
  };

  PD.Viewer = Viewer;

})(window);
