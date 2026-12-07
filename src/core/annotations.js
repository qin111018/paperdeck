/* ============================================================
   PaperDeck · annotations.js —— 批注引擎
   数据模型（存储 = 未旋转页面的归一化坐标，0..1）：
     ink   : { points:[[x,y],…], width }
     marker: 同 ink，半透明粗线
     rect  : { box:{x,y,w,h} }
     arrow : { from:{x,y}, to:{x,y} }
     note  : { at:{x,y}, text }
   坐标归一化到「未旋转」页面，旋转只影响显示 → 旋转、缩放、导出都不丢位。
   ============================================================ */
(function (w) {
  'use strict';
  var PD = (w.PD = w.PD || {});
  var U = PD.util;

  var TOOLS = {
    ink: { label: '画笔', icon: 'pencil', alpha: 1, widthScale: 1 },
    marker: { label: '荧光笔', icon: 'marker', alpha: 0.34, widthScale: 4.2 },
    rect: { label: '框选', icon: 'rect' },
    arrow: { label: '箭头', icon: 'arrow' },
    note: { label: '便签', icon: 'note' },
    eraser: { label: '橡皮', icon: 'eraser' }
  };

  function Annotations(viewer, opts) {
    opts = opts || {};
    this.viewer = viewer;
    this.bus = viewer.bus;
    this.enabled = true;
    this.tool = null;
    this.color = opts.color || '#e0483d';
    this.width = 0.0032; // 归一化笔宽（相对页面宽度）
    this.items = [];
    this.history = [];
    this.redoStack = [];
    this._draft = null;
    this._drawing = false;
    this._fp = null;
    this._save = U.debounce(this._persist.bind(this), 500);
    this._bind();
  }

  Annotations.TOOLS = TOOLS;

  /* ---------------- 绑定 ---------------- */
  Annotations.prototype._bind = function () {
    var self = this;
    var el = this.viewer.pagesEl;

    el.addEventListener('pointerdown', function (e) { self._onDown(e); });
    el.addEventListener('pointermove', function (e) { self._onMove(e); });
    el.addEventListener('pointerup', function (e) { self._onUp(e); });
    el.addEventListener('pointercancel', function (e) { self._onUp(e); });

    this.viewer.bus.on('pages:resize', function () {
      self.redrawAll();
    });
    this.viewer.bus.on('page:render', function (p) {
      self._syncCanvas(p.pageModel);
      self.redraw(p.pageModel.index);
    });
    this.viewer.bus.on('doc:loaded', function (d) {
      self.load(d.fingerprint, d.name);
    });
    this.viewer.bus.on('doc:open', function () {
      self.items = [];
      self.history = [];
      self.redoStack = [];
    });
  };

  /* ---------------- 工具 ---------------- */
  Annotations.prototype.setTool = function (tool) {
    this.tool = tool || null;
    document.body.setAttribute('data-tool', tool || 'select');
    this.viewer.setActiveTool(tool);
    if (this.viewer.panMode) this.viewer.setPanMode(false);
    this.bus.emit('tool:change', { tool: tool, label: tool ? TOOLS[tool] && TOOLS[tool].label : '浏览' });
  };

  Annotations.prototype.setColor = function (c) {
    this.color = c;
    this.bus.emit('anno:color', c);
  };

  Annotations.prototype.setWidth = function (nw) {
    this.width = nw;
    this.bus.emit('anno:width', nw);
  };

  Annotations.prototype.setEnabled = function (on) {
    this.enabled = !!on;
    if (!on) this.setTool(null);
  };

  /* ---------------- 坐标换算 ---------------- */
  Annotations.prototype._pmOf = function (target) {
    var el = target && target.closest ? target.closest('.pd-page') : null;
    if (!el) return null;
    var idx = parseInt(el.getAttribute('data-page'), 10) - 1;
    return this.viewer.pageModels[idx] || null;
  };

  Annotations.prototype._toBase = function (e, pm) {
    var r = pm.el.getBoundingClientRect();
    var vx = (e.clientX - r.left) / Math.max(1, r.width);
    var vy = (e.clientY - r.top) / Math.max(1, r.height);
    return U.rotBackward({ x: U.clamp(vx, 0, 1), y: U.clamp(vy, 0, 1) }, this.viewer.rotation);
  };

  Annotations.prototype._baseToCanvas = function (p, pm, cw, ch) {
    var v = U.rotForward(p, this.viewer.rotation);
    return { x: v.x * cw, y: v.y * ch };
  };

  Annotations.prototype._unit = function (pm, cw, ch) {
    return this.viewer.rotation % 180 === 0 ? cw : ch;
  };

  /* ---------------- 画布同步 ---------------- */
  Annotations.prototype._syncCanvas = function (pm) {
    if (!pm || !pm.inkEl) return;
    var dpr = Math.min(w.devicePixelRatio || 1, 2);
    var cw = Math.max(1, Math.round((pm.w || pm.el.clientWidth) * dpr));
    var ch = Math.max(1, Math.round((pm.h || pm.el.clientHeight) * dpr));
    if (pm.inkEl.width !== cw || pm.inkEl.height !== ch) {
      pm.inkEl.width = cw;
      pm.inkEl.height = ch;
    }
    pm._inkCw = cw;
    pm._inkCh = ch;
  };

  /* ---------------- 绘制 ---------------- */
  Annotations.prototype.redrawAll = function () {
    for (var i = 0; i < this.viewer.pageModels.length; i++) this.redraw(i + 1);
  };

  Annotations.prototype.redraw = function (pageNum) {
    var pm = this.viewer.pageModels[pageNum - 1];
    if (!pm || !pm.inkEl) return;
    this._syncCanvas(pm);
    var ctx = pm.inkEl.getContext('2d');
    var cw = pm.inkEl.width, ch = pm.inkEl.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    var list = this.items.filter(function (a) { return a.page === pageNum; });
    for (var i = 0; i < list.length; i++) this._drawItem(ctx, pm, list[i], cw, ch);
    if (this._draft && this._draft.page === pageNum) {
      this._drawItem(ctx, pm, this._draft, cw, ch);
    }
    this.renderDom(pageNum);
  };

  Annotations.prototype._drawItem = function (ctx, pm, a, cw, ch) {
    var self = this;
    var unit = this._unit(pm, cw, ch);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (a.type === 'ink' || a.type === 'marker') {
      var pts = a.points;
      if (!pts || !pts.length) { ctx.restore(); return; }
      var alpha = a.type === 'marker' ? 0.34 : 1;
      ctx.strokeStyle = a.color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = Math.max(1, a.width * unit);
      if (pts.length === 1) {
        var p0 = this._baseToCanvas({ x: pts[0][0], y: pts[0][1] }, pm, cw, ch);
        ctx.beginPath();
        ctx.arc(p0.x, p0.y, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fillStyle = a.color;
        ctx.fill();
      } else {
        ctx.beginPath();
        var start = this._baseToCanvas({ x: pts[0][0], y: pts[0][1] }, pm, cw, ch);
        ctx.moveTo(start.x, start.y);
        for (var i = 1; i < pts.length - 1; i++) {
          var c1 = this._baseToCanvas({ x: pts[i][0], y: pts[i][1] }, pm, cw, ch);
          var c2 = this._baseToCanvas({ x: pts[i + 1][0], y: pts[i + 1][1] }, pm, cw, ch);
          ctx.quadraticCurveTo(c1.x, c1.y, (c1.x + c2.x) / 2, (c1.y + c2.y) / 2);
        }
        var last = this._baseToCanvas({ x: pts[pts.length - 1][0], y: pts[pts.length - 1][1] }, pm, cw, ch);
        ctx.lineTo(last.x, last.y);
        ctx.stroke();
      }
    } else if (a.type === 'rect') {
      var b = a.box;
      var p1 = this._baseToCanvas({ x: b.x, y: b.y }, pm, cw, ch);
      var p2 = this._baseToCanvas({ x: b.x + b.w, y: b.y + b.h }, pm, cw, ch);
      ctx.strokeStyle = a.color;
      ctx.lineWidth = Math.max(1, a.width * unit);
      ctx.strokeRect(Math.min(p1.x, p2.x), Math.min(p1.y, p2.y), Math.abs(p2.x - p1.x), Math.abs(p2.y - p1.y));
    } else if (a.type === 'arrow') {
      var s = this._baseToCanvas(a.from, pm, cw, ch);
      var t = this._baseToCanvas(a.to, pm, cw, ch);
      var lw = Math.max(1.4, a.width * unit);
      ctx.strokeStyle = a.color;
      ctx.fillStyle = a.color;
      ctx.lineWidth = lw;
      var ang = Math.atan2(t.y - s.y, t.x - s.x);
      var head = Math.max(9, lw * 4.2);
      var bx = t.x - Math.cos(ang) * head * 0.72;
      var by = t.y - Math.sin(ang) * head * 0.72;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(t.x, t.y);
      ctx.lineTo(t.x - Math.cos(ang - 0.42) * head, t.y - Math.sin(ang - 0.42) * head);
      ctx.lineTo(t.x - Math.cos(ang + 0.42) * head, t.y - Math.sin(ang + 0.42) * head);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  };

  /* ---------------- DOM：便签 ---------------- */
  Annotations.prototype.renderDom = function (pageNum) {
    var pm = this.viewer.pageModels[pageNum - 1];
    if (!pm || !pm.annoEl) return;
    var host = pm.annoEl;

    // 清理旧的 pin / pop（保留其它插件插入的内容）
    U.qsa('.pd-pin, .pd-note-pop', host).forEach(function (n) { n.remove(); });

    var notes = this.items.filter(function (a) { return a.page === pageNum && a.type === 'note'; });
    var self = this;
    notes.forEach(function (a, i) {
      var v = U.rotForward(a.at, self.viewer.rotation);
      var pin = document.createElement('button');
      pin.className = 'pd-pin';
      pin.setAttribute('data-id', a.id);
      pin.style.left = v.x * 100 + '%';
      pin.style.top = v.y * 100 + '%';
      pin.style.background = a.color || '#e0483d';
      pin.innerHTML = '<span>' + (i + 1) + '</span>';
      pin.title = a.text || '';
      pin.addEventListener('click', function (e) {
        e.stopPropagation();
        self._toggleNotePop(pm, a, pin);
      });
      host.appendChild(pin);
    });
  };

  Annotations.prototype._toggleNotePop = function (pm, a, pin) {
    var self = this;
    var exist = pm.annoEl.querySelector('.pd-note-pop');
    if (exist) exist.remove();
    if (pin.getAttribute('data-open') === 'true') {
      pin.setAttribute('data-open', 'false');
      return;
    }
    U.qsa('.pd-pin[data-open="true"]').forEach(function (p) { p.setAttribute('data-open', 'false'); });
    pin.setAttribute('data-open', 'true');

    var pop = document.createElement('div');
    pop.className = 'pd-note-pop';
    pop.innerHTML =
      '<div class="pd-note-head"><span>' + U.escapeHtml(U.formatDate(a.createdAt)) + '</span>' +
      '<span>第 ' + a.page + ' 页</span></div>' +
      '<div class="pd-note-body">' + U.escapeHtml(a.text || '（空批注）') + '</div>';
    var left = parseFloat(pin.style.left);
    pop.style.left = Math.min(72, Math.max(0, left)) + '%';
    pop.style.top = 'calc(' + pin.style.top + ' + 18px)';
    pm.annoEl.appendChild(pop);

    var close = function (e) {
      if (pop.contains(e.target) || pin.contains(e.target)) return;
      pop.remove();
      pin.setAttribute('data-open', 'false');
      document.removeEventListener('pointerdown', close, true);
    };
    setTimeout(function () { document.addEventListener('pointerdown', close, true); }, 0);
  };

  /* ---------------- 交互 ---------------- */
  Annotations.prototype._onDown = function (e) {
    if (!this.enabled || !this.tool) return;
    if (e.button !== undefined && e.button !== 0) return;
    var pm = this._pmOf(e.target);
    if (!pm) return;
    if (!pm.pdfPage) return;

    this._lastClick = { page: pm.index, pt: this._toBase(e, pm) };

    if (!TOOLS[this.tool]) return;
    e.preventDefault();
    e.stopPropagation();

    if (this.tool === 'eraser') {
      this._drawing = true;
      pm.el.setPointerCapture && pm.el.setPointerCapture(e.pointerId);
      this._eraseAt(pm, e);
      return;
    }

    if (this.tool === 'note') {
      this._createNote(pm, this._lastClick.pt);
      return;
    }

    this._drawing = true;
    this._activePm = pm;
    try { pm.el.setPointerCapture(e.pointerId); } catch (err) {}

    var base = this._lastClick.pt;
    if (this.tool === 'ink' || this.tool === 'marker') {
      this._draft = {
        id: U.uid('an'),
        page: pm.index,
        type: this.tool,
        color: this.color,
        width: this.width * (TOOLS[this.tool].widthScale || 1),
        points: [[base.x, base.y]],
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      var ctx = pm.inkEl.getContext('2d');
      this._syncCanvas(pm);
      ctx.save();
      ctx.beginPath();
      var p0 = this._baseToCanvas(base, pm, pm.inkEl.width, pm.inkEl.height);
      ctx.arc(p0.x, p0.y, Math.max(1, this._draft.width * this._unit(pm, pm.inkEl.width, pm.inkEl.height)) / 2, 0, Math.PI * 2);
      ctx.fillStyle = this.color;
      ctx.globalAlpha = this.tool === 'marker' ? 0.34 : 1;
      ctx.fill();
      ctx.restore();
    } else if (this.tool === 'rect') {
      this._draft = { id: U.uid('an'), page: pm.index, type: 'rect', color: this.color, width: this.width, box: { x: base.x, y: base.y, w: 0, h: 0 }, createdAt: Date.now() };
      this._start = base;
    } else if (this.tool === 'arrow') {
      this._draft = { id: U.uid('an'), page: pm.index, type: 'arrow', color: this.color, width: this.width * 1.6, from: base, to: base, createdAt: Date.now() };
      this._start = base;
    }
  };

  Annotations.prototype._onMove = function (e) {
    if (!this._drawing || !this.enabled) return;
    var pm = this._activePm;
    if (!pm) return;

    if (this.tool === 'eraser') {
      this._eraseAt(pm, e);
      return;
    }
    if (!this._draft) return;

    // 合并高刷新率指针事件，笔画更顺
    var events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    var ctx = pm.inkEl.getContext('2d');

    for (var i = 0; i < events.length; i++) {
      var p = this._toBase(events[i], pm);
      if (this._draft.points) {
        var pts = this._draft.points;
        var prev = pts[pts.length - 1];
        if (Math.hypot(p.x - prev[0], p.y - prev[1]) < 0.0012) continue;
        pts.push([p.x, p.y]);
        // 增量绘制：只画新增的一段，绝不整页重绘
        var a = this._baseToCanvas({ x: prev[0], y: prev[1] }, pm, pm.inkEl.width, pm.inkEl.height);
        var b = this._baseToCanvas(p, pm, pm.inkEl.width, pm.inkEl.height);
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = this._draft.color;
        ctx.globalAlpha = this._draft.type === 'marker' ? 0.34 : 1;
        ctx.lineWidth = Math.max(1, this._draft.width * this._unit(pm, pm.inkEl.width, pm.inkEl.height));
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.restore();
      } else if (this._draft.type === 'rect') {
        var s = this._start;
        this._draft.box = {
          x: Math.min(s.x, p.x), y: Math.min(s.y, p.y),
          w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y)
        };
        this.redraw(pm.index);
      } else if (this._draft.type === 'arrow') {
        this._draft.to = p;
        this.redraw(pm.index);
      }
    }
  };

  Annotations.prototype._onUp = function (e) {
    if (!this._drawing) return;
    this._drawing = false;
    var pm = this._activePm;
    this._activePm = null;

    if (this.tool === 'eraser') {
      if (pm) this.redraw(pm.index);
      return;
    }
    if (!pm || !this._draft) return;

    var d = this._draft;
    this._draft = null;

    var valid = true;
    if (d.points) valid = d.points.length > 0;
    if (d.type === 'rect') valid = d.box.w > 0.004 && d.box.h > 0.004;
    if (d.type === 'arrow') valid = Math.hypot(d.to.x - d.from.x, d.to.y - d.from.y) > 0.01;
    if (!valid) { this.redraw(pm.index); return; }

    d.updatedAt = Date.now();
    this._commit({ type: 'add', items: [d] });
    this.redraw(pm.index);
  };

  Annotations.prototype._eraseAt = function (pm, e) {
    var p = this._toBase(e, pm);
    var unit = 1;
    var hit = null;
    var self = this;
    var list = this.items.filter(function (a) { return a.page === pm.index; });
    var tol = 0.012;

    for (var i = list.length - 1; i >= 0; i--) {
      var a = list[i];
      if (a.points) {
        for (var k = 1; k < a.points.length; k++) {
          var d = U.distToSegment(p.x, p.y, a.points[k - 1][0], a.points[k - 1][1], a.points[k][0], a.points[k][1]);
          if (d < Math.max(tol, a.width * 1.6)) { hit = a; break; }
        }
      } else if (a.box) {
        if (p.x > a.box.x - tol && p.x < a.box.x + a.box.w + tol && p.y > a.box.y - tol && p.y < a.box.y + a.box.h + tol) hit = a;
      } else if (a.at) {
        if (Math.hypot(p.x - a.at.x, p.y - a.at.y) < 0.035) hit = a;
      } else if (a.from) {
        if (U.distToSegment(p.x, p.y, a.from.x, a.from.y, a.to.x, a.to.y) < tol) hit = a;
      }
      if (hit) break;
    }
    if (hit) {
      this.items = this.items.filter(function (x) { return x !== hit; });
      this._pushHistory({ type: 'remove', items: [hit] });
      this.redraw(pm.index);
      this._save();
      this.bus.emit('annotation:remove', { item: hit });
    }
  };

  /* ---------------- 便签 ---------------- */
  Annotations.prototype._createNote = function (pm, pt) {
    var self = this;
    PD.ui.prompt({
      title: '添加批注',
      hint: '第 ' + pm.index + ' 页 · 批注会保存到本地并与该文档绑定',
      placeholder: '写下你的想法…',
      multiline: true,
      width: 480
    }).then(function (text) {
      if (text == null) return;
      var note = {
        id: U.uid('an'),
        page: pm.index,
        type: 'note',
        color: self.color,
        at: pt,
        text: String(text).trim() || '（空批注）',
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      self._commit({ type: 'add', items: [note] });
      self.redraw(pm.index);
      self.bus.emit('anno:auto-tool', null);
    });
  };

  /** 由外部（教室批注条 / 插件）写入文字批注 */
  Annotations.prototype.addNote = function (text, pageNum, pt) {
    var page = pageNum || this.viewer.currentPage;
    var pm = this.viewer.pageModels[page - 1];
    var count = this.items.filter(function (a) { return a.page === page; }).length;
    var at = pt;
    if (!at) {
      if (this._lastClick && this._lastClick.page === page) at = this._lastClick.pt;
      else at = { x: 0.78, y: 0.12 + (count % 6) * 0.09 };
    }
    var note = {
      id: U.uid('an'),
      page: page,
      type: 'note',
      color: this.color,
      at: at,
      text: String(text || '').trim() || '（空批注）',
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    this._commit({ type: 'add', items: [note] });
    if (pm) this.redraw(page);
    return note;
  };

  /* ---------------- 集合操作 ---------------- */
  Annotations.prototype.add = function (anno) {
    this._commit({ type: 'add', items: [anno] });
    this.redraw(anno.page);
    return anno;
  };

  Annotations.prototype.remove = function (id) {
    var hit = this.items.filter(function (a) { return a.id === id; })[0];
    if (!hit) return;
    this.items = this.items.filter(function (a) { return a.id !== id; });
    this._pushHistory({ type: 'remove', items: [hit] });
    this.redraw(hit.page);
    this._save();
    this.bus.emit('annotation:remove', { item: hit });
  };

  Annotations.prototype.clearPage = function (n) {
    var page = n || this.viewer.currentPage;
    var removed = this.items.filter(function (a) { return a.page === page; });
    if (!removed.length) return 0;
    this.items = this.items.filter(function (a) { return a.page !== page; });
    this._pushHistory({ type: 'remove', items: removed });
    this.redraw(page);
    this._save();
    this.bus.emit('annotation:remove', { items: removed });
    return removed.length;
  };

  Annotations.prototype.clearAll = function () {
    var removed = this.items.slice();
    this.items = [];
    this._pushHistory({ type: 'remove', items: removed });
    this.redrawAll();
    this._save();
    this.bus.emit('annotation:clear', { items: removed });
    return removed.length;
  };

  Annotations.prototype.byPage = function (n) {
    return this.items.filter(function (a) { return a.page === n; });
  };

  Annotations.prototype.count = function () { return this.items.length; };

  Annotations.prototype.pageCounts = function () {
    var map = Object.create(null);
    this.items.forEach(function (a) { map[a.page] = (map[a.page] || 0) + 1; });
    return map;
  };

  /* ---------------- 撤销 / 重做 ---------------- */
  Annotations.prototype._commit = function (op) {
    this.items = this.items.concat(op.items);
    this._pushHistory(op);
    this._save();
    this.bus.emit('annotation:add', { items: op.items });
  };

  Annotations.prototype._pushHistory = function (op) {
    this.history.push(op);
    if (this.history.length > 200) this.history.shift();
    this.redoStack = [];
    this.bus.emit('history:change', { canUndo: this.history.length > 0, canRedo: false });
  };

  Annotations.prototype.undo = function () {
    var op = this.history.pop();
    if (!op) return false;
    if (op.type === 'add') {
      var ids = op.items.map(function (a) { return a.id; });
      this.items = this.items.filter(function (a) { return ids.indexOf(a.id) < 0; });
    } else {
      this.items = this.items.concat(op.items);
    }
    this.redoStack.push(op);
    this.redrawAll();
    this._save();
    this.bus.emit('history:change', { canUndo: this.history.length > 0, canRedo: true });
    this.bus.emit('annotation:change', { reason: 'undo' });
    return true;
  };

  Annotations.prototype.redo = function () {
    var op = this.redoStack.pop();
    if (!op) return false;
    if (op.type === 'add') this.items = this.items.concat(op.items);
    else {
      var ids = op.items.map(function (a) { return a.id; });
      this.items = this.items.filter(function (a) { return ids.indexOf(a.id) < 0; });
    }
    this.history.push(op);
    this.redrawAll();
    this._save();
    this.bus.emit('history:change', { canUndo: true, canRedo: this.redoStack.length > 0 });
    this.bus.emit('annotation:change', { reason: 'redo' });
    return true;
  };

  /* ---------------- 持久化 ---------------- */
  Annotations.prototype._key = function () { return 'pd:anno:' + this._fp; };

  Annotations.prototype.load = function (fp, name) {
    this._fp = fp || 'unknown';
    this.items = [];
    try {
      var raw = localStorage.getItem(this._key());
      if (raw) {
        var data = JSON.parse(raw);
        if (data && data.items) this.items = data.items;
      }
    } catch (e) {
      console.warn('[PaperDeck] 批注读取失败', e);
    }
    this.history = [];
    this.redoStack = [];
    this.redrawAll();
    this.bus.emit('annotations:loaded', { count: this.items.length, fingerprint: this._fp });
  };

  Annotations.prototype._persist = function () {
    if (!this._fp) return;
    try {
      localStorage.setItem(this._key(), JSON.stringify({
        version: 1,
        doc: this.viewer.fileName,
        updatedAt: Date.now(),
        items: this.items
      }));
    } catch (e) {
      if (PD.ui) PD.ui.toast('批注保存失败：本地存储已满', { kind: 'warn' });
    }
  };

  Annotations.prototype.exportData = function () {
    return {
      app: 'PaperDeck',
      version: 1,
      doc: this.viewer.fileName,
      pages: this.viewer.numPages,
      exportedAt: new Date().toISOString(),
      items: this.items
    };
  };

  Annotations.prototype.importData = function (data) {
    if (!data || !data.items) return 0;
    var incoming = data.items.map(function (a) {
      a.id = a.id || U.uid('an');
      return a;
    });
    this.items = this.items.concat(incoming);
    this._pushHistory({ type: 'add', items: incoming });
    this.redrawAll();
    this._save();
    this.bus.emit('annotation:add', { items: incoming });
    return incoming.length;
  };

  PD.Annotations = Annotations;

})(window);
