/* ============================================================
   PaperDeck 示例插件 · 第三方样式包
   演示：registerStylePack —— 样式包 = CSS 变量 + 可选附带 CSS
   注册后会出现在顶栏「样式包」菜单里。
   ============================================================ */
PDFStudio.plugin({
  id: 'brand-packs',
  name: '品牌样式包',
  version: '1.0.0',
  author: 'PaperDeck',
  description: '把企业色/护眼色做成两个可切换的样式包',
  scenarios: ['office', 'classroom'],

  setup: function (ctx) {
    /* 企业蓝：只改主色与画布底色，其余继承默认 */
    ctx.registerStylePack({
      id: 'brand-blue',
      label: '企业蓝',
      desc: '品牌主色 #0F62FE',
      swatch: ['#ffffff', '#0f62fe'],
      vars: {
        '--pd-accent': '#0f62fe',
        '--pd-accent-2': '#0043ce',
        '--pd-accent-soft': 'rgba(15, 98, 254, 0.12)',
        '--pd-stage': '#dde7fb',
        '--pd-stage-image': 'radial-gradient(circle at 50% 0%, #ffffff, transparent 62%)'
      },
      css: 'body[data-pack="brand-blue"] .pd-viewport{background-image:radial-gradient(circle at 50% 0%,rgba(255,255,255,.85),transparent 62%)}'
    });

    /* 护眼绿：降低蓝光、柔化对比 */
    ctx.registerStylePack({
      id: 'eye-green',
      label: '护眼绿',
      desc: '豆沙绿画布，久看不累',
      swatch: ['#f2f7ee', '#5b8c5a'],
      vars: {
        '--pd-accent': '#5b8c5a',
        '--pd-accent-2': '#497349',
        '--pd-accent-soft': 'rgba(91, 140, 90, 0.14)',
        '--pd-stage': '#dfe9d8',
        '--pd-bg': '#eef4e9',
        '--pd-panel': '#f8fbf5',
        '--pd-panel-2': '#f1f7ec',
        '--pd-panel-3': '#e7f0e0',
        '--pd-text': '#1f2b1d',
        '--pd-text-2': '#3d4f3a',
        '--pd-muted': '#71856e',
        '--pd-border': '#dbe6d3',
        '--pd-paper': '#fdfefb'
      },
      css: 'body[data-pack="eye-green"] .pd-viewport{background-image:radial-gradient(circle at 50% 0%,rgba(255,255,255,.7),transparent 60%)}'
    });

    ctx.toast('已注册 2 个品牌样式包，试试顶栏「样式包」', { duration: 2200 });
  }
});
