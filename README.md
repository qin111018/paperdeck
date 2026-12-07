# PaperDeck · 多场景 PDF 阅览台

一套 PDF 阅览 + 批注工具，两个场景、一套内核、三层扩展接口：

| 场景 | 给谁用 | 关键能力 |
| --- | --- | --- |
| **办公 / 修改** | 桌面办公、审稿 | 目录 / 缩略图 / 全文搜索 / 多布局 / 主题 / 批注列表 / 导出批注 PDF·JSON·Markdown |
| **教室讲台** | 班级触控大屏 | 底部批注条、手写 / 高亮 / 激光笔 / 聚光灯 / 幕布 / 放大镜、手势翻页、计时器、大字点名、超大触控热区 |

- 前端：原生 JS + pdf.js + pdf-lib，零构建、零框架、直接跑。
- 后端：**.NET 8 / ASP.NET Core**（`dotnet/`），提供文档库、批注持久化、插件宿主、样式包注册表、REST API。
- 扩展：JS 插件与 **C# 插件** 都能注册工具 / 面板 / 样式包，能力对等。

---

## 快速开始

### 方式 A：.NET 应用（推荐，完整能力）

```bat
:: 1) 把 .NET 8 SDK 装到 D 盘工作区（只写 D 盘）
setup-dotnet.bat

:: 2) 编译（顺手把示例 C# 插件部署到 data\plugins）
cd dotnet
build.bat

:: 3) 启动
run.bat             :: 办公场景
run.bat classroom   :: 教室讲台场景
run.bat lan         :: 允许局域网访问（平板/手机连讲台）
```

启动后浏览器打开 `http://127.0.0.1:5174/`，控制台会打印前端目录、数据目录、插件与样式包数量。

常用参数（`run.bat` 之后追加或直接 `dotnet run`）：

```
--port 5180          换端口
--scene classroom    启动即进教室场景
--doc <id|url>       指定默认打开的文档
--open               启动后自动开浏览器
--lan                监听 0.0.0.0，便于平板投屏
```

### 方式 B：纯前端静态模式（无后端）

```bat
start-web.bat        :: 或 node serve.mjs
```

前端会自动探测 `/api/health`；没有后端时全部功能照旧可用，只是批注只存在浏览器本地、没有服务器文档库。

---

## 目录结构

```
paperdeck/
├── index.html              页面骨架（两个场景共用）
├── assets/css/             样式：core / office / classroom / packs
├── src/core/               内核
│   ├── viewer.js           渲染：虚拟化页面、平滑缩放、文本层、搜索、缩略图
│   ├── annotations.js      批注：画布覆盖层、撤销重做、本地持久化
│   ├── registry.js         注册中心：工具 / 面板 / 样式包 / 场景 / 快捷键 / 钩子
│   ├── api.js              对外门面 window.PDFStudio
│   ├── backend.js          .NET 后端桥：文档库、批注同步、C# 插件工具、会话
│   └── export.js          导出：批注 PDF / JSON / Markdown / 单页 PNG
├── src/scenarios/          office.js（办公）/ classroom.js（讲台）
├── plugins/                JS 插件示例（讲稿、文本洞察、盖章便签、品牌样式包）
├── dotnet/                 ★ .NET 解决方案
│   ├── PaperDeck.Core/     领域内核：批注模型、存储、插件契约与宿主
│   ├── PaperDeck.App/      ASP.NET Core 宿主：静态资源 + REST + SSE
│   └── plugins/            C# 插件示例（课堂助手 ClassKit）
├── docs/                   API.md（前端 API）/ DOTNET.md（后端与 C# 插件）
├── data/                   运行期数据（文档库、批注、插件、日志）—— 全在 D 盘
└── sample/                 示例课件（8 页）
```

---

## 设计要点

**1. 流畅优先**
页面按视口虚拟化渲染，只画看得见的那几页；缩放走「预览变换 + 停手后重绘」，滚轮 / 双指捏合都不掉帧。视口尺寸没量到之前不计算适配，避免缩放被锁死（`viewer.refit()` 会逐帧重试）。

**2. 两套场景共用一份状态**
切场景不重载 PDF、不丢批注。教室模式把工具栏换成底部大按钮条，文字层默认关闭以免误触选中。

**3. 扩展是一等公民**
JS 插件、C# 插件拿到的是同一组注册能力：`registerTool / registerPanel / registerStylePack`。样式包只描述 CSS 变量，所以一套「夜读」主题在浏览器和 C# 里写法完全一致。

**4. 数据在本地，不往 C 盘写**
SDK、NuGet 缓存、临时目录、文档库、批注 JSON、插件日志全部落在项目所在磁盘（本机为 D 盘）。

---

## 文档

- 前端 API / JS 插件 / 样式包：[docs/API.md](docs/API.md)
- .NET 架构 / REST 接口 / C# 插件开发：[docs/DOTNET.md](docs/DOTNET.md)

## 快捷键（办公场景）

`O` 打开 · `←/→` 翻页 · `Ctrl +/-` 缩放 · `Ctrl 0` 实际大小 · `F` 全屏 · `R` 旋转 · `Ctrl Z / Ctrl Shift Z` 撤销重做 · `?` 查看全部与 API 面板
