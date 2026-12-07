using System.Reflection;
using System.Runtime.Loader;
using System.Text.Json;
using PaperDeck.Core.Contracts;
using PaperDeck.Core.Hosting;
using PaperDeck.Core.Models;
using PaperDeck.Core.Storage;

namespace PaperDeck.Core.Plugins;

/// <summary>
/// 插件宿主。发现规则（任一即可）：
///   1) data/plugins/&lt;任意目录&gt;/plugin.json —— 声明 assembly / type / enabled
///   2) data/plugins/*.dll —— 直接丢 dll，自动找第一个 IPaperDeckPlugin 实现
/// 加载后调用 OnLoad，注册的 工具 / 面板 / 样式包 会通过 /api/plugins 与 /api/themes 暴露给前端。
/// </summary>
public sealed class PluginHost
{
    private readonly Dictionary<string, IPaperDeckPlugin> _live = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, IPluginContext> _contexts = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, bool> _state = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _gate = new();

    private PaperDeckOptions _options = new();
    private IAnnotationAccess? _annotations;
    private IDocumentCatalog? _documents;
    private IEventBus _bus = new Bus.EventBus();

    public List<PluginInfo> Plugins { get; } = new();
    public List<ThemePack> Themes { get; } = new();
    public List<ToolDescriptor> Tools => Plugins.Where(p => p.Enabled).SelectMany(p => p.Tools).ToList();
    public List<PanelDescriptor> Panels => Plugins.Where(p => p.Enabled).SelectMany(p => p.Panels).ToList();

    public string? LastError { get; private set; }

    public void LoadAll(PaperDeckOptions options, IAnnotationAccess annotations, IDocumentCatalog documents, IEventBus bus)
    {
        _options = options;
        _annotations = annotations;
        _documents = documents;
        _bus = bus;

        Directory.CreateDirectory(options.PluginsRoot);
        LoadState(options);

        foreach (var dll in DiscoverAssemblies(options.PluginsRoot))
        {
            TryLoad(dll);
        }

        _bus.Emit("plugins:loaded", new { count = Plugins.Count });
    }

    private void LoadState(PaperDeckOptions options)
    {
        var path = Path.Combine(options.DataRoot, "plugins-state.json");
        var raw = SafeFile.ReadAllText(path);
        if (raw is null) return;

        try
        {
            var map = PdJson.FromJson<Dictionary<string, bool>>(raw);
            if (map is null) return;

            foreach (var kv in map) _state[kv.Key] = kv.Value;
        }
        catch (JsonException) { /* 状态文件坏了就当前不存在 */ }
    }

    private void SaveState()
    {
        var path = Path.Combine(_options.DataRoot, "plugins-state.json");
        SafeFile.WriteAllText(path, PdJson.ToJson(new Dictionary<string, bool>(_state, StringComparer.OrdinalIgnoreCase)));
    }

    private static IEnumerable<string> DiscoverAssemblies(string root)
    {
        if (!Directory.Exists(root)) yield break;

        foreach (var manifest in Directory.EnumerateFiles(root, "plugin.json", SearchOption.AllDirectories))
        {
            var dir = Path.GetDirectoryName(manifest)!;
            string? assembly = null;

            try
            {
                using var fs = File.OpenRead(manifest);
                using var doc = JsonDocument.Parse(fs);
                if (doc.RootElement.TryGetProperty("assembly", out var asm)) assembly = asm.GetString();
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine($"[plugins] 读取 {manifest} 失败: {ex.Message}");
            }

            if (string.IsNullOrWhiteSpace(assembly))
            {
                var first = Directory.EnumerateFiles(dir, "*.dll", SearchOption.TopDirectoryOnly).FirstOrDefault();
                if (first is not null) yield return first;
            }
            else
            {
                var path = Path.Combine(dir, assembly);
                if (File.Exists(path)) yield return path;
            }
        }

        foreach (var dll in Directory.EnumerateFiles(root, "*.dll", SearchOption.TopDirectoryOnly))
        {
            yield return dll;
        }
    }

    private void TryLoad(string dllPath)
    {
        Assembly? assembly;
        try
        {
            assembly = AssemblyLoadContext.Default.LoadFromAssemblyPath(Path.GetFullPath(dllPath));
        }
        catch (Exception ex)
        {
            LastError = $"加载 {Path.GetFileName(dllPath)} 失败：{ex.Message}";
            Console.Error.WriteLine("[plugins] " + LastError);
            return;
        }

        var types = assembly.GetTypes()
            .Where(t => typeof(IPaperDeckPlugin).IsAssignableFrom(t) && t is { IsAbstract: false, IsInterface: false })
            .ToList();

        if (types.Count == 0)
        {
            LastError = $"{Path.GetFileName(dllPath)} 里没有找到 IPaperDeckPlugin 实现";
            return;
        }

        foreach (var type in types)
        {
            if (Activator.CreateInstance(type) is not IPaperDeckPlugin plugin) continue;

            var info = new PluginInfo
            {
                Id = plugin.Id,
                Name = plugin.Name,
                Version = plugin.Version,
                Description = plugin.Description,
                Author = plugin.Author,
                Source = "managed",
                Enabled = _state.TryGetValue(plugin.Id, out var on) ? on : true
            };

            lock (_gate)
            {
                Plugins.RemoveAll(p => p.Id == info.Id);
                Plugins.Add(info);
                _live[info.Id] = plugin;
            }

            if (info.Enabled) Activate(plugin, info);
        }
    }

    private void Activate(IPaperDeckPlugin plugin, PluginInfo info)
    {
        var ctx = new PluginContext(this, plugin, info);
        _contexts[plugin.Id] = ctx;
        try
        {
            plugin.OnLoad(ctx);
            _bus.Emit("plugin:loaded", info);
        }
        catch (Exception ex)
        {
            info.Enabled = false;
            info.Error = ex.Message;
            Console.Error.WriteLine($"[plugins] {info.Id} OnLoad 抛错: {ex}");
        }
    }

    /// <summary>把前端的一次点击转交给 C# 插件执行。</summary>
    public async Task<PluginActionResult?> InvokeAsync(string pluginId, string actionId, JsonElement? args)
    {
        if (!_contexts.TryGetValue(pluginId, out var ctx)) return null;
        if (!_live.TryGetValue(pluginId, out var plugin)) return null;
        if (plugin is not IPluginActionHandler handler) return null;

        try
        {
            var result = await handler.InvokeAsync(actionId, args, ctx).ConfigureAwait(false);
            _bus.Emit("plugin:action", new { pluginId, actionId, result });
            return result;
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine($"[plugins] {pluginId}.{actionId} 执行失败: {ex.Message}");
            return new PluginActionResult { Kind = "error", Message = $"{plugin.Name} 执行失败：{ex.Message}" };
        }
    }

    /// <summary>运行时启停：停用会清空其注册项并调用 OnUnload，启用则重新 OnLoad。</summary>
    public bool SetEnabled(string id, bool enabled)
    {
        lock (_gate)
        {
            var info = Plugins.FirstOrDefault(p => p.Id == id);
            if (info is null) return false;

            info.Enabled = enabled;
            _state[id] = enabled;
            SaveState();

            if (!_live.TryGetValue(id, out var plugin)) return true;

            info.Tools.Clear();
            info.Panels.Clear();
            info.Themes.Clear();
            Themes.RemoveAll(t => string.Equals(t.Plugin, id, StringComparison.OrdinalIgnoreCase));

            if (enabled) Activate(plugin, info);
            else
            {
                _contexts.Remove(id);
                try { plugin.OnUnload(); }
                catch (Exception ex) { Console.Error.WriteLine($"[plugins] {id} OnUnload 抛错: {ex.Message}"); }
            }

            _bus.Emit("plugin:toggle", new { id, enabled });
            return true;
        }
    }

    private sealed class PluginContext : IPluginContext
    {
        private readonly PluginHost _host;
        private readonly PluginInfo _info;
        private readonly string _dataDir;

        public PluginContext(PluginHost host, IPaperDeckPlugin plugin, PluginInfo info)
        {
            _host = host;
            _info = info;
            PluginId = plugin.Id;
            Annotations = host._annotations ?? throw new InvalidOperationException("批注仓库未就绪");
            Documents = host._documents ?? throw new InvalidOperationException("文档库未就绪");
            Bus = host._bus;

            _dataDir = Path.Combine(host._options.DataRoot, "plugins-data", Storage.AnnotationStore.SafeName(plugin.Id));
            Directory.CreateDirectory(_dataDir);
            DataDirectory = _dataDir;
        }

        public string PluginId { get; }
        public IAnnotationAccess Annotations { get; }
        public IDocumentCatalog Documents { get; }
        public IEventBus Bus { get; }
        public string DataDirectory { get; }

        public void RegisterTool(ToolDescriptor tool)
        {
            tool.Plugin = PluginId;
            if (string.IsNullOrWhiteSpace(tool.Id)) tool.Id = PluginId + "-tool";
            _info.Tools.RemoveAll(t => t.Id == tool.Id);
            _info.Tools.Add(tool);
        }

        public void RegisterPanel(PanelDescriptor panel)
        {
            panel.Plugin = PluginId;
            if (string.IsNullOrWhiteSpace(panel.Id)) panel.Id = PluginId + "-panel";
            _info.Panels.RemoveAll(p => p.Id == panel.Id);
            _info.Panels.Add(panel);
        }

        public void RegisterTheme(ThemePack pack)
        {
            pack.Plugin = PluginId;
            pack.Origin = "plugin";
            if (string.IsNullOrWhiteSpace(pack.Id)) pack.Id = PluginId + "-theme";

            _host.Themes.RemoveAll(t => t.Id == pack.Id);
            _host.Themes.Add(pack);
            _info.Themes.Add(pack.Id);
        }

        public void RegisterStylePack(ThemePack pack) => RegisterTheme(pack);

        public void Log(string message)
        {
            var line = $"{DateTimeOffset.Now:yyyy-MM-dd HH:mm:ss} [{PluginId}] {message}{Environment.NewLine}";
            try
            {
                File.AppendAllText(Path.Combine(_dataDir, "plugin.log"), line);
            }
            catch { /* 日志失败不影响主流程 */ }
        }
    }
}
