/* ============================================================
   PaperDeck 示例插件 · 课堂速记章
   演示：anno API（写批注）+ 快捷键 + 事件回读
   ============================================================ */
PDFStudio.plugin({
  id: 'stamp-note',
  name: '课堂速记章',
  version: '1.0.0',
  author: 'PaperDeck',
  description: '一键给当前页盖「重点 / 疑问 / 待办」批注章',
  scenarios: ['office', 'classroom'],

  setup: function (ctx) {
    var STAMPS = [
      { key: 'focus', label: '重点', color: '#e0483d', text: '⭐ 重点：' },
      { key: 'ask', label: '疑问', color: '#f2a33c', text: '❓ 疑问：' },
      { key: 'todo', label: '待办', color: '#2f6fed', text: '📌 待办：' }
    ];

    function stamp(kind) {
      var v = ctx.viewer;
      if (!v || !v.doc) { ctx.toast('先打开一份 PDF', { kind: 'warn' }); return; }
      var s = STAMPS.filter(function (x) { return x.key === kind; })[0];
      var page = v.currentPage;
      var note = ctx.anno.note(s.text + '（第 ' + page + ' 页）', page);
      if (note) {
        ctx.toast('已盖「' + s.label + '」章 · 可在批注列表里继续编辑文字', { kind: 'ok', duration: 2000 });
        ctx.bus.emit('stamp:add', { kind: kind, page: page });
      }
    }

    STAMPS.forEach(function (s, i) {
      ctx.registerTool({
        id: 'stamp-' + s.key,
        label: s.label,
        icon: 'star',
        order: 80 + i,
        scenarios: ['office', 'classroom'],
        onClick: function () { stamp(s.key); }
      });
    });

    ctx.registerShortcut({ 'mod+1': function () { stamp('focus'); }, 'mod+2': function () { stamp('ask'); } }, { scene: ['office'] });

    /* 事件回读：所有批注变化都能被插件感知 */
    ctx.on('annotation:add', function (d) {
      var notes = d.items.filter(function (a) { return a.type === 'note'; });
      if (notes.length && ctx.app && ctx.app.scene === 'classroom') {
        // 教室里盖完章给个轻盈的反馈即可
      }
    });
  }
});
