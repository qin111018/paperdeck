namespace PaperDeck.Core.Contracts;

/// <summary>工具/面板在哪个场景出现。</summary>
public enum SceneScope
{
    Both = 0,
    Office = 1,
    Classroom = 2
}

/// <summary>注册到顶栏 / 底部批注条的一个工具按钮。</summary>
public sealed class ToolDescriptor
{
    public string Id { get; set; } = string.Empty;
    public string Label { get; set; } = string.Empty;
    /// <summary>图标名，见前端 src/core/icons.js，如 pen / highlight / laser。</summary>
    public string Icon { get; set; } = "spark";
    public string? Hint { get; set; }
    public string Group { get; set; } = "plugin";
    public SceneScope Scope { get; set; } = SceneScope.Both;
    /// <summary>true 表示开关型（如激光笔），false 表示点击即执行。</summary>
    public bool Toggle { get; set; }
    /// <summary>前端可直接执行的 JS 片段（可选）；留空则由插件 C# 侧处理。</summary>
    public string? ClientAction { get; set; }
    /// <summary>归属插件 id，由宿主填充。</summary>
    public string Plugin { get; set; } = string.Empty;
}

/// <summary>注册到侧栏 / 批注条 / 浮层的一个面板。</summary>
public sealed class PanelDescriptor
{
    public string Id { get; set; } = string.Empty;
    public string Label { get; set; } = string.Empty;
    public string Icon { get; set; } = "panel";
    /// <summary>sidebar / notes / overlay</summary>
    public string Slot { get; set; } = "sidebar";
    public SceneScope Scope { get; set; } = SceneScope.Both;
    /// <summary>面板 HTML 片段（可选，前端直接注入）。</summary>
    public string? Html { get; set; }
    public string Plugin { get; set; } = string.Empty;
}

/// <summary>
/// 样式包：一组 CSS 变量 + 可选 CSS 文本。
/// 与前端 ctx.registerStylePack 的结构一致，因此 C# 插件产出的主题
/// 可以在浏览器里直接生效，反之亦然。
/// </summary>
public sealed class ThemePack
{
    public string Id { get; set; } = string.Empty;
    public string Label { get; set; } = string.Empty;
    public string? Desc { get; set; }
    public string[] Swatch { get; set; } = Array.Empty<string>();
    public Dictionary<string, string> Vars { get; set; } = new();
    public string? Css { get; set; }
    /// <summary>builtin / plugin</summary>
    public string Origin { get; set; } = "plugin";
    public string? Plugin { get; set; }
}

/// <summary>插件元信息（供 /api/plugins 返回给前端渲染）。</summary>
public sealed class PluginInfo
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Version { get; set; } = "1.0.0";
    public string? Description { get; set; }
    public string? Author { get; set; }
    public string Source { get; set; } = "managed";
    public bool Enabled { get; set; } = true;
    public string? Error { get; set; }
    public List<ToolDescriptor> Tools { get; set; } = new();
    public List<PanelDescriptor> Panels { get; set; } = new();
    public List<string> Themes { get; set; } = new();
}
