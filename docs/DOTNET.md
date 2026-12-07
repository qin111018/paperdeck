# .NET 层：架构、REST 接口、C# 插件

`dotnet/` 是一个标准 .NET 8 解决方案，把浏览器的 PDF 前台和一个 C# 后台绑成一套应用。

```
PaperDeck.sln
├── PaperDeck.Core        领域内核（netstandard 风格，无 ASP.NET 依赖）
│   ├── Models/           Annotation / AnnotationDocument / DocumentInfo / ReadingSession
│   ├── Contracts/        IPaperDeckPlugin、IPluginActionHandler、IAnnotationAccess、
│   │                     IDocumentCatalog、ToolDescriptor、PanelDescriptor、ThemePack
│   ├── Storage/          AnnotationStore（原子落盘）、DocumentCatalog（id 生成）
│   ├── Plugins/          PluginHost（发现、装载、启停、动作分发）
│   ├── Bus/              EventBus（线程安全、带通配订阅）
│   └── Hosting/          PaperDeckOptions（路径、端口、场景）
├── PaperDeck.App         ASP.NET Core 宿主
│   ├── Program.cs        静态资源 + Kestrel + 插件加载 + 启动横幅
│   └── Api/              ApiEndpoints、SessionStore
└── plugins/
    └── PaperDeck.Plugin.ClassKit    示例 C# 插件（课堂助手）
```

## 一次请求怎么走

```
浏览器点击插件按钮
   → PD.backend.invoke(pluginId, action)        src/core/backend.js
   → POST /api/plugins/{id}/actions/{action}    ApiEndpoints
   → PluginHost.InvokeAsync                     PluginHost.cs
   → IPluginActionHandler.InvokeAsync(...)      你的 C# 代码
   → 返回 { message, kind, script, data }
   → 前端 toast + 执行 script + 刷新界面
```

批注同步同理：`annotation:add` 等事件触发 700ms 防抖 → `PUT /api/documents/{id}/annotations` → `AnnotationStore.Replace` → 原子写 `data/annotations/{id}.json`。

---

## 关键约定

**文档 id**：`sha1(相对路径|根目录)` 的前 10 位十六进制。稳定、可分享、不泄露磁盘结构。
示例文档固定落在 `sample/demo-course.pdf`，对应 id 可在 `/api/documents` 里看到。

**批注结构**：与前端完全相同（camelCase、毫秒时间戳、0..1 归一化坐标）。C# 侧 `Annotation` 用 `[JsonExtensionData]` 保留插件自定义字段，来回一圈不会丢数据。

**落盘**：全部在 `paperdeck/data/`（本机即 D 盘）

```
data/
├── library/            入库的 PDF
├── annotations/        每文档一份 JSON
├── plugins/            受管插件（plugin.json + dll）
├── plugins-data/<id>/  插件私有目录（含 plugin.log、roster.txt 等）
├── plugins-state.json  插件启停状态
├── sessions/           场景会话（读到第几页、缩放、主题）
├── exports/            导出留档
└── logs/client.log     浏览器端异常回传
```

---

## REST 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 存活探测（前端据此判断是否在线） |
| GET | `/api/info` | 运行时、路径、插件数量 |
| POST | `/api/client-log` | 浏览器异常落盘 |
| GET | `/api/documents` | 文档库（含每篇批注数） |
| POST | `/api/documents` | 上传 PDF（multipart，字段 `file`） |
| DELETE | `/api/documents/{id}` | 删除库内文档（示例只读） |
| GET | `/library/{id}/{name}` | PDF 字节流，支持 Range（pdf.js 必需） |
| GET | `/api/documents/{id}/annotations` | 全部批注；可带 `page` `type` `q` 过滤 |
| PUT | `/api/documents/{id}/annotations` | 整体替换（`merge:true` 则增量） |
| POST | `/api/documents/{id}/annotations` | 新增一条 |
| PATCH | `/api/documents/{id}/annotations/{annoId}` | 局部更新 |
| DELETE | `/api/documents/{id}/annotations/{annoId}` | 删除一条 |
| POST | `/api/documents/{id}/annotations/clear` | 清空（可带 `page`） |
| GET | `/api/documents/{id}/annotations/stats` | 按页 / 按类型统计 |
| GET | `/api/annotations/search?q=` | 全库批注检索 |
| GET | `/api/plugins` | 插件、工具、面板清单 |
| POST | `/api/plugins/{id}/enabled` | 运行时启停（`{"enabled":true}`） |
| POST | `/api/plugins/{id}/actions/{action}` | 执行插件动作 |
| GET | `/api/themes` | 样式包列表（C# 注册的） |
| GET/PUT | `/api/session/{scene}` | 场景会话读写 |
| GET | `/api/events` | SSE：总线事件流 |

示例：

```bash
curl http://127.0.0.1:5174/api/health
curl -X POST -H "Content-Type: application/json" \
     -d '{"docId":"76618bd501","page":2}' \
     http://127.0.0.1:5174/api/plugins/classkit/actions/classkit-pick
```

---

## 写一个 C# 插件

**1) 建项目并引用 Core**

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net8.0</TargetFramework>
    <EnableDynamicLoading>true</EnableDynamicLoading>
  </PropertyGroup>
  <ItemGroup>
    <ProjectReference Include="..\..\PaperDeck.Core\PaperDeck.Core.csproj">
      <Private>false</Private>
    </ProjectReference>
  </ItemGroup>
</Project>
```

**2) 实现 `IPaperDeckPlugin`（可选 `IPluginActionHandler`）**

```csharp
public sealed class MyPlugin : IPaperDeckPlugin, IPluginActionHandler
{
    public string Id => "my-plugin";
    public string Name => "我的插件";
    public string Version => "1.0.0";
    public string? Description => "演示";
    public string? Author => "you";

    public void OnLoad(IPluginContext ctx)
    {
        ctx.RegisterTool(new ToolDescriptor {
            Id = "my-action", Label = "统计", Icon = "chart",
            Scope = SceneScope.Both, ClientAction = "invoke:my-action"
        });

        ctx.RegisterStylePack(new ThemePack {
            Id = "my-theme", Label = "我的主题",
            Vars = new() { ["--pd-accent"] = "#ff6b35" }
        });

        ctx.Log("loaded");
    }

    public void OnUnload() { }

    public Task<PluginActionResult?> InvokeAsync(string actionId, JsonElement? args, IPluginContext ctx)
    {
        var docId = args?.GetProperty("docId").GetString();
        var page  = args?.GetProperty("page").GetInt32() ?? 1;

        var items = ctx.Annotations.Query(docId!, page, null, null);
        return Task.FromResult<PluginActionResult?>(new PluginActionResult {
            Kind = "ok",
            Message = $"第 {page} 页有 {items.Count} 条批注"
        });
    }
}
```

`PluginActionResult` 里的 `Script` 会让前端执行一段 JS，形参是
`ctx = { api, viewer, annos, scene, doc }`——例如让界面立刻画出刚在 C# 里写入的批注。

**3) 部署**

```
data/plugins/MyPlugin/
├── MyPlugin.dll
└── plugin.json
```

```json
{
  "id": "my-plugin",
  "assembly": "MyPlugin.dll",
  "enabled": true,
  "description": "演示"
}
```

`plugin.json` 也可以省略——直接把 dll 丢进 `data/plugins/` 也会被扫描。
运行时可通过 `POST /api/plugins/{id}/enabled` 启停，状态记在 `data/plugins-state.json`。

**上下文里能拿到什么**

| 成员 | 说明 |
| --- | --- |
| `ctx.Annotations` | 读写任意文档批注 |
| `ctx.Documents` | 文档目录（列表 / 解析路径 / 入库） |
| `ctx.Bus` | 事件总线（`Emit` / `On`），SSE 会转发给前端 |
| `ctx.DataDirectory` | 插件私有目录，自动创建 |
| `ctx.RegisterTool/Panel/Theme` | 注册 UI 与主题 |
| `ctx.Log(string)` | 写 `plugins-data/<id>/plugin.log` |

---

## 编译与发布

```bat
cd dotnet
build.bat                     :: Release 编译 + 部署示例插件

:: 生成单文件独立部署（目标机无需装 .NET）
"..\..\.dotnet\dotnet.exe" publish PaperDeck.App\PaperDeck.App.csproj ^
   -c Release -r win-x64 --self-contained true ^
   -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true ^
   -o ..\..\publish
```

> `publish` 首次会从 NuGet 拉 runtime pack（几十 MB，落在 `..\.cache\nuget`）。
> 只想在本机跑，`build.bat` + `run.bat` 就够了。

## 环境变量（脚本已全部设好）

| 变量 | 值 | 作用 |
| --- | --- | --- |
| `DOTNET_ROOT` | `<盘>:\...\.dotnet` | SDK 位置 |
| `NUGET_PACKAGES` | `<盘>:\...\.cache\nuget` | 包缓存 |
| `DOTNET_CLI_HOME` | `<盘>:\...\.cache\dotnet-home` | CLI 家目录 |
| `TEMP` / `TMP` | `<盘>:\...\.cache\tmp` | 编译临时文件 |
