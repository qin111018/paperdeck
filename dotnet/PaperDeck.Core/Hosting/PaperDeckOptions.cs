namespace PaperDeck.Core.Hosting;

/// <summary>
/// 运行时配置。默认把所有可变数据都放在 D 盘项目目录下，
/// 不往 C:\Users 或 %TEMP% 写任何东西。
/// </summary>
public sealed class PaperDeckOptions
{
    /// <summary>监听端口，0 表示由系统分配。</summary>
    public int Port { get; set; } = 5174;

    /// <summary>前端资源根目录（index.html 所在目录）。</summary>
    public string WebRoot { get; set; } = string.Empty;

    /// <summary>数据根目录：annotations / library / plugins / exports 都在其下。</summary>
    public string DataRoot { get; set; } = string.Empty;

    /// <summary>额外的 PDF 扫描目录（默认含 WebRoot/sample）。</summary>
    public List<string> LibraryRoots { get; set; } = new();

    /// <summary>托管插件目录（含 plugin.json 的子目录或裸 dll）。</summary>
    public string PluginsRoot { get; set; } = string.Empty;

    /// <summary>启动后自动打开浏览器（桌面/教室场景）。</summary>
    public bool OpenBrowser { get; set; }

    /// <summary>启动场景：office | classroom。</summary>
    public string Scene { get; set; } = "office";

    /// <summary>默认打开的文档 id（可选）。</summary>
    public string? DefaultDocumentId { get; set; }

    public string AnnotationsRoot => Path.Combine(DataRoot, "annotations");
    public string LibraryRoot => Path.Combine(DataRoot, "library");
    public string ExportsRoot => Path.Combine(DataRoot, "exports");
    public string SessionsRoot => Path.Combine(DataRoot, "sessions");

    public void EnsureDirectories()
    {
        foreach (var dir in new[] { DataRoot, AnnotationsRoot, LibraryRoot, ExportsRoot, SessionsRoot, PluginsRoot })
        {
            if (!string.IsNullOrWhiteSpace(dir)) Directory.CreateDirectory(dir);
        }
    }

    /// <summary>把相对路径解析到 WebRoot 下，顺便挡掉 ../ 穿越。</summary>
    public string? ResolveWebPath(string relative)
    {
        if (string.IsNullOrWhiteSpace(relative)) return null;

        var root = Path.GetFullPath(WebRoot);
        var full = Path.GetFullPath(Path.Combine(root, relative.TrimStart('/', '\\')));

        return full.StartsWith(root, StringComparison.OrdinalIgnoreCase) ? full : null;
    }
}
