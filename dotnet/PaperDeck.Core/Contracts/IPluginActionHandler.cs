using System.Text.Json;

namespace PaperDeck.Core.Contracts;

/// <summary>插件动作的返回值：消息 + 可选的前端脚本片段。</summary>
public sealed class PluginActionResult
{
    /// <summary>直接弹给用户看的一句话（toast）。</summary>
    public string? Message { get; set; }

    /// <summary>info / ok / warn / error，决定 toast 样式。</summary>
    public string? Kind { get; set; }

    /// <summary>前端执行的 JS 片段，形参为 ctx = { api, viewer, annos, scene, doc }。</summary>
    public string? Script { get; set; }

    /// <summary>结构化结果，原样回传给调用方。</summary>
    public object? Data { get; set; }
}

/// <summary>
/// 可选接口：插件注册的工具被点击时，前端会把 actionId 回传给 .NET 侧执行。
/// 这样按钮的"大脑"可以完全写在 C# 里（读名单、算统计、写批注），前端只负责画。
/// </summary>
public interface IPluginActionHandler
{
    Task<PluginActionResult?> InvokeAsync(string actionId, JsonElement? args, IPluginContext context);
}
