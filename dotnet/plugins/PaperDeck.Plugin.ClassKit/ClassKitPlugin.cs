using System.Text.Json;
using PaperDeck.Core.Contracts;
using PaperDeck.Core.Models;
using PaperDeck.Core.Storage;

namespace PaperDeck.Plugin.ClassKit;

/// <summary>
/// 示例 C# 插件：课堂助手。
/// 演示三件事——
///   1) 往顶栏/批注条注册工具按钮（ToolDescriptor）
///   2) 注册样式包（ThemePack，前端直接生效）
///   3) 按钮点击回到 C# 执行（IPluginActionHandler），读写批注、算统计
/// </summary>
public sealed class ClassKitPlugin : IPaperDeckPlugin, IPluginActionHandler
{
    private IPluginContext? _ctx;
    private readonly Random _rng = new();

    public string Id => "classkit";
    public string Name => "课堂助手";
    public string Version => "1.0.0";
    public string? Description => "C# 插件示例：随机点名、盖「已讲解」章、课堂报告、两套讲台主题";
    public string? Author => "PaperDeck";

    public void OnLoad(IPluginContext context)
    {
        _ctx = context;
        context.Log($"加载完成，数据目录 {context.DataDirectory}");

        context.RegisterTool(new ToolDescriptor
        {
            Id = "classkit-pick",
            Label = "随机点名",
            Icon = "user",
            Hint = "从名单里随机抽一位同学",
            Group = "class",
            Scope = SceneScope.Classroom,
            ClientAction = "invoke:classkit-pick"
        });

        context.RegisterTool(new ToolDescriptor
        {
            Id = "classkit-stamp",
            Label = "盖「已讲解」",
            Icon = "check",
            Hint = "在当前页落一个绿色的完成标记",
            Group = "class",
            Scope = SceneScope.Both,
            ClientAction = "invoke:classkit-stamp"
        });

        context.RegisterTool(new ToolDescriptor
        {
            Id = "classkit-report",
            Label = "课堂报告",
            Icon = "chart",
            Hint = "统计每页批注密度，看哪里讲透了、哪里还空着",
            Group = "class",
            Scope = SceneScope.Both,
            ClientAction = "invoke:classkit-report"
        });

        context.RegisterPanel(new PanelDescriptor
        {
            Id = "classkit-roster",
            Label = "课堂助手",
            Icon = "user",
            Slot = "sidebar",
            Scope = SceneScope.Office,
            Html =
                "<div class=\"pd-panel-hint\">C# 插件 <b>classkit</b> 已装载。<br/>" +
                "点名名单位于 <code>data/plugins-data/classkit/roster.txt</code>，每行一个名字，" +
                "改完无需重启。</div>"
        });

        /* 两套讲台主题：教室顶灯全关时用「夜读」，白天投影用「试卷纸」 */
        context.RegisterStylePack(new ThemePack
        {
            Id = "night-reading",
            Label = "夜读",
            Desc = "深色讲台，暗光教室防晃眼",
            Swatch = new[] { "#0b1020", "#7aa2ff" },
            Vars = new Dictionary<string, string>
            {
                ["--pd-accent"] = "#7aa2ff",
                ["--pd-accent-2"] = "#4f7cf0",
                ["--pd-accent-soft"] = "rgba(122,162,255,.16)",
                ["--pd-stage"] = "#080c18",
                ["--pd-ink"] = "#e8edfb"
            }
        });

        context.RegisterStylePack(new ThemePack
        {
            Id = "exam-paper",
            Label = "试卷纸",
            Desc = "暖白底 + 铅笔灰，投影更清晰",
            Swatch = new[] { "#f7f3e8", "#8a6d3b" },
            Vars = new Dictionary<string, string>
            {
                ["--pd-accent"] = "#8a6d3b",
                ["--pd-accent-2"] = "#6f5527",
                ["--pd-accent-soft"] = "rgba(138,109,59,.14)",
                ["--pd-stage"] = "#efe9da",
                ["--pd-ink"] = "#2c2418"
            }
        });
    }

    public void OnUnload() => _ctx?.Log("已卸载");

    public async Task<PluginActionResult?> InvokeAsync(string actionId, JsonElement? args, IPluginContext context)
    {
        switch (actionId)
        {
            case "classkit-pick":
                return PickName(context);

            case "classkit-stamp":
                return await StampAsync(args, context);

            case "classkit-report":
                return Report(args, context);

            default:
                return new PluginActionResult { Kind = "warn", Message = $"未知动作 {actionId}" };
        }
    }

    /* ---------------- 随机点名 ---------------- */
    private PluginActionResult PickName(IPluginContext ctx)
    {
        var names = LoadRoster(ctx);
        if (names.Count == 0)
            return new PluginActionResult { Kind = "warn", Message = "名单是空的，先往 roster.txt 里写几个名字" };

        var name = names[_rng.Next(names.Count)];
        return new PluginActionResult
        {
            Kind = "ok",
            Message = $"请 {name} 来回答",
            Data = new { name, total = names.Count, at = DateTimeOffset.Now.ToString("HH:mm:ss") }
        };
    }

    private List<string> LoadRoster(IPluginContext ctx)
    {
        var path = Path.Combine(ctx.DataDirectory, "roster.txt");

        if (!File.Exists(path))
        {
            var seed = new[]
            {
                "陈嘉禾", "林晓棠", "周牧之", "赵一诺", "沈砚青", "许知遥",
                "何砚舟", "苏戊", "韩澄", "孟秋白", "叶南舟", "顾青梧"
            };
            File.WriteAllLines(path, seed);
            return seed.ToList();
        }

        return File.ReadAllLines(path)
            .Select(l => l.Trim())
            .Where(l => l.Length > 0 && !l.StartsWith('#'))
            .ToList();
    }

    /* ---------------- 盖「已讲解」 ---------------- */
    private Task<PluginActionResult?> StampAsync(JsonElement? args, IPluginContext ctx)
    {
        var docId = args is { } a && a.TryGetProperty("docId", out var d) ? d.GetString() : null;
        var page = args is { } b && b.TryGetProperty("page", out var pg) && pg.TryGetInt32(out var p) ? p : 1;

        if (string.IsNullOrWhiteSpace(docId))
            return Task.FromResult<PluginActionResult?>(new PluginActionResult
            {
                Kind = "warn",
                Message = "当前文档不在 .NET 库里（示例文档要先通过 /api/documents 入库）"
            });

        var count = ctx.Annotations.Get(docId).Items.Count(x => x.Page == page);
        var stamp = new Annotation
        {
            Id = "an_" + Guid.NewGuid().ToString("n")[..10],
            Page = page,
            Type = "note",
            Color = "#2f9e63",
            Text = $"✅ 第 {page} 页 已讲解",
            Author = "classkit",
            At = new AnnotationPoint(0.86, 0.12 + (count % 5) * 0.08),
            CreatedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
        };

        var saved = ctx.Annotations.Add(docId, stamp);
        var json = PdJson.ToJson(saved, compact: true);

        return Task.FromResult<PluginActionResult?>(new PluginActionResult
        {
            Kind = "ok",
            Message = $"已在第 {page} 页盖章",
            Data = saved,
            Script = $"window.PD && PD.app && PD.app.annos && PD.app.annos.importData({{ items: [{json}] }});"
        });
    }

    /* ---------------- 课堂报告 ---------------- */
    private PluginActionResult Report(JsonElement? args, IPluginContext ctx)
    {
        var docId = args is { } a && a.TryGetProperty("docId", out var d) ? d.GetString() : null;
        if (string.IsNullOrWhiteSpace(docId))
            return new PluginActionResult { Kind = "warn", Message = "先打开一份库内的文档" };

        var items = ctx.Annotations.Get(docId).Items;
        if (items.Count == 0)
            return new PluginActionResult { Kind = "info", Message = "这一节课还没留下批注，干净得像新黑板" };

        var byPage = items.GroupBy(i => i.Page).OrderBy(g => g.Key).ToList();
        var top = byPage.OrderByDescending(g => g.Count()).First();
        var byType = items.GroupBy(i => i.Type)
            .Select(g => $"{TypeName(g.Key)}×{g.Count()}")
            .ToList();

        var message = $"共 {items.Count} 条批注，覆盖 {byPage.Count} 页；" +
                      $"最密集的是第 {top.Key} 页（{top.Count()} 条）；构成：{string.Join("、", byType)}";

        return new PluginActionResult
        {
            Kind = "info",
            Message = message,
            Data = new
            {
                total = items.Count,
                pages = byPage.Select(g => new { page = g.Key, count = g.Count() }),
                byType = items.GroupBy(i => i.Type).ToDictionary(g => g.Key, g => g.Count())
            }
        };
    }

    private static string TypeName(string type) => type switch
    {
        "note" => "便签",
        "ink" => "手写",
        "marker" => "荧光",
        "rect" => "框选",
        "arrow" => "箭头",
        _ => type
    };
}
