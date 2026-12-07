/* ============================================================
   PaperDeck 示例插件 · 文本洞察
   演示：doc.text() 取文本、快捷键注册、toast / modal
   ============================================================ */
PDFStudio.plugin({
  id: 'text-insight',
  name: '文本洞察',
  version: '1.0.0',
  author: 'PaperDeck',
  description: '统计当前页字数、估算朗读时长、一键复制全文',
  scenarios: ['office', 'classroom'],

  setup: function (ctx) {
    function stats(text) {
      var clean = String(text || '').replace(/\s+/g, ' ').trim();
      var cjk = (clean.match(/[\u4e00-\u9fa5]/g) || []).length;
      var words = (clean.match(/[A-Za-z0-9]+/g) || []).length;
      var total = clean.length;
      // 中文 260 字/分钟，英文 160 词/分钟
      var minutes = cjk / 260 + words / 160;
      return {
        chars: total,
        cjk: cjk,
        words: words,
        minutes: Math.max(0.2, minutes)
      };
    }

    function show() {
      var v = ctx.viewer;
      if (!v || !v.doc) { ctx.toast('先打开一份 PDF', { kind: 'warn' }); return; }
      var page = v.currentPage;
      ctx.doc.getPageText(page).then(function (text) {
        var s = stats(text);
        var body = document.createElement('div');
        body.innerHTML =
          '<dl class="pd-kv" style="grid-template-columns:110px 1fr">' +
          '<dt>页码</dt><dd>第 ' + page + ' / ' + v.numPages + ' 页</dd>' +
          '<dt>总字符</dt><dd>' + s.chars + '</dd>' +
          '<dt>中文字</dt><dd>' + s.cjk + '</dd>' +
          '<dt>英文词</dt><dd>' + s.words + '</dd>' +
          '<dt>预计朗读</dt><dd>' + s.minutes.toFixed(1) + ' 分钟</dd>' +
          '</dl>' +
          '<pre class="pd-code" style="margin-top:12px;max-height:220px;white-space:pre-wrap">' +
          (text ? text.slice(0, 800).replace(/</g, '&lt;') + (text.length > 800 ? '\n…' : '') : '（这一页没有可提取的文字，可能是扫描件）') +
          '</pre>';
        ctx.ui.modal({
          title: '文本洞察 · 第 ' + page + ' 页',
          width: 560,
          body: body,
          actions: [
            {
              label: '复制全文', onClick: function () {
                var ta = document.createElement('textarea');
                ta.value = text;
                document.body.appendChild(ta);
                ta.select();
                try { document.execCommand('copy'); ctx.toast('已复制本页文字', { kind: 'ok' }); }
                catch (e) { ctx.toast('复制失败', { kind: 'warn' }); }
                ta.remove();
              }
            },
            { label: '关闭', primary: true }
          ]
        });
      });
    }

    ctx.registerTool({
      id: 'text-insight',
      label: '文本洞察',
      icon: 'fx',
      order: 70,
      scenarios: ['office', 'classroom'],
      onClick: show
    });

    ctx.registerShortcut({ 'mod+i': show }, { scene: ['office'] });
    ctx.registerShortcut({ 'i': show }, { scene: ['classroom'] });
  }
});
