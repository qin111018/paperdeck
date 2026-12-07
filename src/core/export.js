/* ============================================================
   PaperDeck · export.js —— 导出批注后的 PDF / JSON / Markdown
   思路：把每页批注在 canvas 上按页面真实尺寸重绘为透明 PNG，
   再用 pdf-lib 覆盖到对应页上。好处：中文、手写、任意矢量都保真。
   ============================================================ */
(function (w) {
  'use strict';
  var PD = (w.PD = w.PD || {});
  var U = PD.util;

  var SCALE = 2; // 覆盖层栅格化倍率

  function makeCanvas(wd, ht) {
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(wd));
    c.height = Math.max(1, Math.round(ht));
    return c;
  }

  function roundRect(ctx, x, y, wd, ht, r) {
    var rr = Math.min(r, ht / 2, wd / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + wd, y, x + wd, y + ht, rr);
    ctx.arcTo(x + wd, y + ht, x, y + ht, rr);
    ctx.arcTo(x, y + ht, x, y, rr);
    ctx.arcTo(x, y, x + wd, y, rr);
    ctx.closePath();
  }

  function wrapText(ctx, text, maxWidth) {
    var lines = [];
    var paragraphs = String(text).split(/\n/);
    paragraphs.forEach(function (para) {
      if (!para) { lines.push(''); return; }
      var line = '';
      for (var i = 0; i < para.length; i++) {
        var ch = para[i];
        var test = line + ch;
        if (ctx.measureText(test).width > maxWidth && line) {
          lines.push(line);
          line = ch;
        } else line = test;
      }
      if (line) lines.push(line);
    });
    return lines;
  }

  /** 把一页的批注画到 canvas（坐标系：pdf 页面左上角原点，像素 = 页面磅值 × SCALE） */
  function paintPageOverlay(items, W, H, opts) {
    opts = opts || {};
    var canvas = makeCanvas(W, H);
    var ctx = canvas.getContext('2d');
    var k = W / 1000; // 线宽基准

    items.forEach(function (a) {
      if (a.type === 'ink' || a.type === 'marker') {
        var pts = a.points || [];
        if (!pts.length) return;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = a.color;
        ctx.fillStyle = a.color;
        ctx.globalAlpha = a.type === 'marker' ? 0.32 : 1;
        ctx.lineWidth = Math.max(1, a.width * W);
        if (pts.length === 1) {
          ctx.beginPath();
          ctx.arc(pts[0][0] * W, pts[0][1] * H, ctx.lineWidth / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(pts[0][0] * W, pts[0][1] * H);
          for (var i = 1; i < pts.length - 1; i++) {
            var cx = pts[i][0] * W, cy = pts[i][1] * H;
            var nx = pts[i + 1][0] * W, ny = pts[i + 1][1] * H;
            ctx.quadraticCurveTo(cx, cy, (cx + nx) / 2, (cy + ny) / 2);
          }
          ctx.lineTo(pts[pts.length - 1][0] * W, pts[pts.length - 1][1] * H);
          ctx.stroke();
        }
        ctx.restore();
      } else if (a.type === 'rect') {
        ctx.save();
        ctx.strokeStyle = a.color;
        ctx.lineWidth = Math.max(1, a.width * W);
        ctx.strokeRect(a.box.x * W, a.box.y * H, a.box.w * W, a.box.h * H);
        ctx.restore();
      } else if (a.type === 'arrow') {
        ctx.save();
        ctx.strokeStyle = a.color;
        ctx.fillStyle = a.color;
        var lw = Math.max(1.4, a.width * W);
        ctx.lineWidth = lw;
        var sx = a.from.x * W, sy = a.from.y * H, tx = a.to.x * W, ty = a.to.y * H;
        var ang = Math.atan2(ty - sy, tx - sx);
        var head = Math.max(8, lw * 4.2);
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(tx - Math.cos(ang) * head * 0.72, ty - Math.sin(ang) * head * 0.72);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx - Math.cos(ang - 0.42) * head, ty - Math.sin(ang - 0.42) * head);
        ctx.lineTo(tx - Math.cos(ang + 0.42) * head, ty - Math.sin(ang + 0.42) * head);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else if (a.type === 'note' && opts.flattenNotes !== false) {
        var fs = Math.max(11, Math.round(W * 0.019));
        var pad = Math.round(fs * 0.7);
        var maxW = Math.min(W * 0.5, W * 0.46);
        ctx.save();
        ctx.font = '500 ' + fs + 'px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
        var lines = wrapText(ctx, a.text || '', maxW - pad * 2);
        var lineH = fs * 1.45;
        var bh = pad * 2 + lines.length * lineH;
        var bx = a.at.x * W;
        var by = a.at.y * H;
        var bw = Math.min(maxW, Math.max.apply(null, lines.map(function (l) { return ctx.measureText(l).width; })) + pad * 2);
        if (bx + bw > W - 8) bx = W - bw - 8;
        if (bx < 8) bx = 8;
        if (by + bh > H - 8) by = H - bh - 8;
        if (by < 8) by = 8;

        // 引线
        ctx.strokeStyle = a.color || '#e0483d';
        ctx.lineWidth = Math.max(1, W * 0.0016);
        ctx.beginPath();
        ctx.moveTo(a.at.x * W, a.at.y * H);
        ctx.lineTo(bx + pad * 0.4, by + 6);
        ctx.stroke();

        roundRect(ctx, bx, by, bw, bh, Math.max(6, fs * 0.5));
        ctx.fillStyle = 'rgba(255,253,246,0.97)';
        ctx.fill();
        ctx.strokeStyle = a.color || '#e0483d';
        ctx.lineWidth = Math.max(1.2, W * 0.0022);
        ctx.stroke();

        ctx.fillStyle = '#242a33';
        ctx.textBaseline = 'top';
        lines.forEach(function (l, i) {
          ctx.fillText(l, bx + pad, by + pad + i * lineH);
        });
        ctx.restore();
      }
    });

    return canvas;
  }

  var exporters = (PD.exporters = {});

  /**
   * 导出带批注的 PDF
   * @param {Viewer} viewer
   * @param {Annotations} annos
   * @param {Object} opts {bytes, flattenNotes, onProgress}
   */
  exporters.annotatedPDF = function (viewer, annos, opts) {
    opts = opts || {};
    if (typeof PDFLib === 'undefined') {
      return Promise.reject(new Error('pdf-lib 未加载，无法导出 PDF'));
    }
    var items = annos.items || [];
    if (!items.length) return Promise.reject(new Error('还没有任何批注'));
    if (!opts.bytes) return Promise.reject(new Error('缺少原始 PDF 字节（URL 载入的文档请先下载到本地再打开）'));

    var PDFDocument = PDFLib.PDFDocument;
    return PDFDocument.load(opts.bytes, { ignoreEncryption: true }).then(function (pdfDoc) {
      var pages = pdfDoc.getPages();
      var byPage = {};
      items.forEach(function (a) { (byPage[a.page] || (byPage[a.page] = [])).push(a); });

      var pageNums = Object.keys(byPage).map(Number).sort(function (a, b) { return a - b; });
      var chain = Promise.resolve();
      var idx = 0;

      pageNums.forEach(function (n) {
        chain = chain.then(function () {
          var page = pages[n - 1];
          if (!page) return;
          var size = page.getSize();
          var W = Math.round(size.width * SCALE);
          var H = Math.round(size.height * SCALE);
          var canvas = paintPageOverlay(byPage[n], W, H, opts);
          var dataUrl = canvas.toDataURL('image/png');
          return pdfDoc.embedPng(dataUrl).then(function (img) {
            page.drawImage(img, { x: 0, y: 0, width: size.width, height: size.height });
          }).then(function () {
            idx++;
            if (opts.onProgress) opts.onProgress({ done: idx, total: pageNums.length });
          });
        });
      });

      return chain.then(function () {
        return pdfDoc.save({ useObjectStreams: true });
      }).then(function (bytes) {
        return new Blob([bytes], { type: 'application/pdf' });
      });
    });
  };

  exporters.annotationsJSON = function (viewer, annos) {
    return new Blob([JSON.stringify(annos.exportData(), null, 2)], { type: 'application/json' });
  };

  exporters.annotationsMarkdown = function (viewer, annos) {
    var data = annos.exportData();
    var lines = [];
    lines.push('# ' + (viewer.fileName || 'PDF') + ' · 批注清单');
    lines.push('');
    lines.push('- 导出时间：' + U.formatDate(Date.now()));
    lines.push('- 页数：' + viewer.numPages);
    lines.push('- 批注条数：' + data.items.length);
    lines.push('');
    var byPage = {};
    data.items.forEach(function (a) { (byPage[a.page] || (byPage[a.page] = [])).push(a); });
    Object.keys(byPage).map(Number).sort(function (a, b) { return a - b; }).forEach(function (n) {
      lines.push('## 第 ' + n + ' 页');
      lines.push('');
      byPage[n].forEach(function (a, i) {
        var kind = { ink: '手写', marker: '高亮', rect: '框选', arrow: '箭头', note: '批注' }[a.type] || a.type;
        if (a.type === 'note') {
          lines.push((i + 1) + '. **' + kind + '**：' + String(a.text || '').replace(/\n/g, ' '));
        } else {
          lines.push((i + 1) + '. ' + kind + '（' + (a.color || '') + '）');
        }
      });
      lines.push('');
    });
    return new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  };

  exporters.pagePNG = function (viewer, pageNum, scale) {
    var pm = viewer.pageModels[pageNum - 1];
    if (!pm || !pm.canvas) return Promise.reject(new Error('页面尚未渲染'));
    var s = scale || 2;
    var canvas = makeCanvas(pm.canvas.width * s / (Math.min(w.devicePixelRatio || 1, 2)), pm.canvas.height * s / (Math.min(w.devicePixelRatio || 1, 2)));
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(pm.canvas, 0, 0, canvas.width, canvas.height);
    if (pm.inkEl) ctx.drawImage(pm.inkEl, 0, 0, canvas.width, canvas.height);
    return new Promise(function (resolve) { canvas.toBlob(resolve, 'image/png'); });
  };

})(window);
