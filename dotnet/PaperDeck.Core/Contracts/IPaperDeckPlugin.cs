using PaperDeck.Core.Models;

namespace PaperDeck.Core.Contracts;

/// <summary>极简事件总线：C# 插件与 HTTP 层共用，前端通过 SSE 也能收到。</summary>
public interface IEventBus
{
    void Emit(string name, object? payload = null);
    IDisposable On(string name, Action<object?> handler);
}

/// <summary>批注读写门面。所有实现都必须线程安全。</summary>
public interface IAnnotationAccess
{
    AnnotationDocument Get(string docId);
    Annotation Add(string docId, Annotation annotation);
    Annotation? Update(string docId, string annotationId, Action<Annotation> mutate);
    bool Remove(string docId, string annotationId);
    int Replace(string docId, IEnumerable<Annotation> items, string? docName = null, int pages = 0);
    int Clear(string docId, int? page = null);
    IReadOnlyList<Annotation> Query(string docId, int? page = null, string? type = null, string? keyword = null);
}

/// <summary>文档目录：扫描 + 解析 + 上传。</summary>
public interface IDocumentCatalog
{
    IReadOnlyList<DocumentInfo> List();
    DocumentInfo? Find(string id);
    string? ResolvePath(string id);
    DocumentInfo Add(string fileName, Stream content);
    bool Remove(string id);
}

/// <summary>插件可用的宿主上下文。</summary>
public interface IPluginContext
{
    string PluginId { get; }
    IAnnotationAccess Annotations { get; }
    IDocumentCatalog Documents { get; }
    IEventBus Bus { get; }
    /// <summary>数据目录下的插件私有目录（自动创建）。</summary>
    string DataDirectory { get; }

    void RegisterTool(ToolDescriptor tool);
    void RegisterPanel(PanelDescriptor panel);
    void RegisterTheme(ThemePack pack);
    void RegisterStylePack(ThemePack pack);
    void Log(string message);
}

/// <summary>
/// C# 插件契约。把实现了本接口的 dll 丢进 data/plugins 即可被加载，
/// 与 JS 插件（plugins/*.js）享有同等的注册能力。
/// </summary>
public interface IPaperDeckPlugin
{
    string Id { get; }
    string Name { get; }
    string Version { get; }
    string? Description { get; }
    string? Author { get; }

    void OnLoad(IPluginContext context);
    void OnUnload();
}
