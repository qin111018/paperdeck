# 前端 API（window.PDFStudio）

所有外部能力都从这一个门面进入，不需要摸内部 DOM。
插件、样式包、外部页面（iframe / postMessage 场景）用法一致。

```html
<script>
  const api = window.PDFStudio;
  await api.ready;                 // 等文档与插件就绪
  api.view.gotoPage(3);
  api.anno.note('这一页的重点', 3);
</script>
```

---

## 1 · 注册插件

```js
PDFStudio.plugin({
  id: 'my-plugin',
  name: '我的插件',
  version: '1.0.0',
  author: 'you',
  description: '做什么用',
  scenarios: ['office', 'classroom'],   // 省略 = 两个场景都启用

  setup(ctx) {
    // ctx 见下表
  },
  teardown() {
    // 可选：清理
  }
});
```

`ctx` 提供的能力：

| 成员 | 说明 |
| --- | --- |
| `ctx.id / name / version` | 插件身份 |
| `ctx.api` | 全局门面（同 PDFStudio） |
| `ctx.bus` | 事件总线：`on / once / off / emit` |
| `ctx.viewer` | 渲染器实例（进阶用） |
| `ctx.annos` | 批注层实例 |
| `ctx.scene` | 当前场景 `'office' \| 'classroom'` |
| `ctx.doc` | pdf.js 文档对象 |
| `ctx.registerTool(def)` | 注册工具按钮 |
| `ctx.registerPanel(def)` | 注册侧栏面板 |
| `ctx.registerStylePack(pack)` | 注册样式包 |
| `ctx.registerShortcut(map, opts)` | 注册快捷键 |
| `ctx.toast(msg, opts)` | 提示条 |
| `ctx.ui / ctx.icon / ctx.util` | UI 组件、图标、工具函数 |

**工具按钮**

```js
ctx.registerTool({
  id: 'mark-all',
  label: '全页标注',
  icon: 'check',                  // 见 src/core/icons.js
  title: '给当前页盖个标记',
  scenarios: ['office'],
  order: 50,
  onClick({ api, event, scene }) {
    api.anno.note('已检查', api.view.info().page);
  }
});
```

**样式包**（只描述变量，不动结构）

```js
ctx.registerStylePack({
  id: 'warm-paper',
  label: '暖纸',
  desc: '低对比度，长时间阅读不刺眼',
  swatch: ['#faf6ec', '#8a6d3b'],
  vars: {
    '--pd-accent': '#8a6d3b',
    '--pd-stage': '#efe9da'
  },
  css: 'body[data-pack="warm-paper"] .pd-page{border-radius:0}'
});
```

`vars` 的键可以是 `--pd-xxx`，也可以写 `accent` 这种短名（会自动补 `--pd-` 前缀）。

---

## 2 · 门面方法

### 文档

| 方法 | 说明 |
| --- | --- |
| `doc.info()` | `{ name, pages, page, fingerprint }` |
| `doc.open(src)` | `src` 可是 `File`、`ArrayBuffer`、`Uint8Array`、`{url}` |
| `doc.close()` | 关闭当前文档 |
| `doc.text(page)` | 取某页纯文本 |
| `doc.search(q)` | 全文搜索，返回命中位置 |
| `doc.thumb(page, canvas, width)` | 把某页画进缩略图 canvas |

### 视图

| 方法 | 说明 |
| --- | --- |
| `view.gotoPage(n)` / `next()` / `prev()` | 翻页 |
| `view.zoomTo(s)` / `zoomIn()` / `zoomOut()` / `zoomBy(f)` | 缩放 |
| `view.fitWidth()` / `fitPage()` | 适配 |
| `view.layout('scroll'\|'single'\|'spread')` | 布局 |
| `view.rotate(deg)` | 旋转 |
| `view.panMode(on)` | 抓手模式 |

### 批注

| 方法 | 说明 |
| --- | --- |
| `anno.list(page?)` | 取批注（不传页 = 全部） |
| `anno.add(item)` | 新增一条（结构见下） |
| `anno.note(text, page?, at?)` | 加一条文字便签 |
| `anno.remove(id)` | 删除 |
| `anno.clearPage(n)` / `clearAll()` | 清页 / 清空 |
| `anno.undo()` / `redo()` | 撤销 / 重做 |
| `anno.setTool('ink'\|'marker'\|'rect'\|'arrow'\|'note'\|'eraser')` | 切工具 |
| `anno.setColor('#e5544b')` / `anno.setWidth(3)` | 换笔 |

批注对象（坐标均为 0..1 归一化值）：

```js
{
  id: 'an_xxx',
  page: 2,
  type: 'note' | 'ink' | 'marker' | 'rect' | 'arrow',
  color: '#e5544b',
  width: 3,
  at:   { x, y },              // note
  points: [[x, y], ...],       // ink / marker
  box:  { x, y, w, h },        // rect
  from: { x, y }, to: { x, y },// arrow
  text: '内容',
  createdAt: 1700000000000,
  updatedAt: 1700000000000
}
```

### 其它

| 方法 | 说明 |
| --- | --- |
| `scene.current()` / `scene.switch('classroom')` | 场景 |
| `panel.show(id)` / `panel.hide()` | 侧栏面板 |
| `export.pdf()` / `export.json()` / `export.markdown()` / `export.png(page)` | 导出 |
| `state.get()` / `state.set(patch)` | 界面状态（主题、布局、缩放…） |
| `stylePack(id)` | 应用样式包 |
| `hook('toolbar:office', fn)` | 往工具栏插自定义节点 |
| `on(evt, fn)` / `emit(evt, data)` | 事件 |

---

## 3 · 事件

`doc:open` `doc:loaded` `page:change` `page:rendered` `zoom:change` `layout:change`
`annotation:add` `annotation:remove` `annotation:change` `annotations:loaded`
`scenario:change` `plugin:register` `plugin:enabled` `tool:register` `pack:register`
`export:pdf` `export:json` `classroom:timer`

```js
PDFStudio.on('annotation:add', ({ item }) => console.log('新增批注', item));
```

---

## 4 · .NET 后端桥（PD.backend）

跑在 ASP.NET Core 后面时自动启用（探测 `/api/health`）；纯静态模式下 `PD.backend.online === false`，其余成员仍然存在，调用会抛网络错误。

```js
PD.backend.documents()                     // 文档库列表
PD.backend.openDocument(doc)               // 打开库内文档
PD.backend.upload(file)                    // 上传 PDF 入库
PD.backend.annotations.load(docId)
PD.backend.annotations.save(docId, items)
PD.backend.annotations.search('关键词')
PD.backend.annotations.stats(docId)
PD.backend.invoke('classkit', 'classkit-pick')   // 调 C# 插件动作
PD.backend.session.get('office') / .save(...)
PD.backend.request('/api/anything')        // 通用请求
```

`PD.backend.events()` 返回一个 `EventSource`，可订阅后端总线事件（批注写入、插件动作等）。

---

## 5 · 从外部页面驱动

```js
// 父页面
const frame = document.querySelector('iframe');
frame.contentWindow.PDFStudio.view.gotoPage(5);

// 或者用 URL 参数一次性指定
// /?scene=classroom&doc=/library/<id>/课件.pdf
```
