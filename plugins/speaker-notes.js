/* ============================================================
   PaperDeck 示例插件 · 讲稿备注
   演示：registerPanel（侧栏面板） + registerTool（工具栏按钮） + 事件订阅
   ============================================================ */
PDFStudio.plugin({
  id: 'speaker-notes',
  name: '讲稿备注',
  version: '1.0.0',
  author: 'PaperDeck',
  description: '给每一页写讲稿，只在本机保存',
  scenarios: ['office', 'classroom'],

  setup: function (ctx) {
    var KEY = 'pd:speaker:';

    function key() {
      var v = ctx.viewer;
      return KEY + (v && v.doc ? v.fingerprint() : 'none');
    }
    function readAll() {
      try { return JSON.parse(localStorage.getItem(key()) || '{}'); } catch (e) { return {}; }
    }
    function writeAll(data) {
      try { localStorage.setItem(key(), JSON.stringify(data)); } catch (e) {}
    }
    function get(page) { return readAll()[page] || ''; }
    function set(page, text) {
      var d = readAll();
      d[page] = text;
      writeAll(d);
    }

    /* ---- 侧栏面板：办公场景，边看边改讲稿 ---- */
    ctx.registerPanel({
      id: 'speaker',
      label: '讲稿',
      icon: 'keyboard',
      order: 20,
      scenarios: ['office'],
      render: function (el, app) {
        el.innerHTML =
          '<div class="pd-panel-head"><span>本页讲稿</span><span class="pd-badge" id="sp-page">P1</span></div>' +
          '<textarea class="pd-textarea" id="sp-input" rows="9" placeholder="写下这一页要讲的话…\n\n支持换行，自动保存"></textarea>' +
          '<p style="font-size:11px;color:var(--pd-muted);margin:8px 2px 0">切换页面会自动保存并载入对应讲稿。</p>';

        var input = el.querySelector('#sp-input');
        var badge = el.querySelector('#sp-page');
        var current = 1;

        function load(page) {
          current = page;
          badge.textContent = 'P' + page;
          input.value = get(page);
        }
        load(ctx.viewer ? ctx.viewer.currentPage : 1);

        input.addEventListener('input', function () { set(current, input.value); });
        ctx.on('page:change', function (p) { load(p.page); });
        ctx.on('doc:loaded', function () { load(ctx.viewer.currentPage); });
      }
    });

    /* ---- 工具栏按钮：教室场景随时弹出讲稿 ---- */
    ctx.registerTool({
      id: 'speaker-modal',
      label: '讲稿',
      icon: 'keyboard',
      order: 60,
      scenarios: ['office', 'classroom'],
      onClick: function () {
        var page = ctx.viewer ? ctx.viewer.currentPage : 1;
        var wrap = document.createElement('div');
        wrap.innerHTML = '<p style="margin:0 0 8px;color:var(--pd-muted);font-size:12px">第 ' + page + ' 页 · 自动保存</p>' +
          '<textarea class="pd-textarea" id="sp-modal-input" rows="10" placeholder="这一页要讲什么？"></textarea>';
        var modal = ctx.ui.modal({
          title: '讲稿备注',
          width: 560,
          body: wrap,
          actions: [
            { label: '关闭' },
            {
              label: '清空本页', onClick: function () {
                set(page, '');
                ctx.toast('已清空第 ' + page + ' 页讲稿');
              }
            }
          ],
          onMount: function () {
            var ta = wrap.querySelector('#sp-modal-input');
            ta.value = get(page);
            setTimeout(function () { ta.focus(); }, 50);
            ta.addEventListener('input', function () { set(page, ta.value); });
          }
        });
        return modal;
      }
    });

    ctx.toast('讲稿备注已就绪：左侧「讲稿」面板 / 工具栏「讲稿」按钮', { duration: 2000 });
  }
});
