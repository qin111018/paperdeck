using System.Collections.Concurrent;
using PaperDeck.Core.Models;

namespace PaperDeck.App.Api;

/// <summary>
/// 场景会话：每个场景（office / classroom）一份，记录当前文档、页码、缩放、主题。
/// 本地多开窗口、换设备（--lan）都能接着上次的进度讲。
/// </summary>
public sealed class SessionStore
{
    private readonly string _root;
    private readonly ConcurrentDictionary<string, ReadingSession> _cache = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _gate = new();

    public SessionStore(string root)
    {
        _root = root;
        Directory.CreateDirectory(root);
    }

    private string PathOf(string scene) => Path.Combine(_root, Sanitize(scene) + ".json");

    private static string Sanitize(string scene)
    {
        var name = new string((scene ?? "office").Where(char.IsLetterOrDigit).ToArray()).ToLowerInvariant();
        return string.IsNullOrEmpty(name) ? "office" : name[..Math.Min(name.Length, 24)];
    }

    public ReadingSession Get(string scene)
    {
        if (_cache.TryGetValue(scene, out var cached)) return cached;

        lock (_gate)
        {
            if (_cache.TryGetValue(scene, out cached)) return cached;

            var raw = Core.Storage.SafeFile.ReadAllText(PathOf(scene));
            var session = Core.Storage.PdJson.FromJson<ReadingSession>(raw ?? string.Empty) ?? new ReadingSession();
            session.Scene = scene;
            _cache[scene] = session;
            return session;
        }
    }

    public ReadingSession Put(string scene, ReadingSession incoming)
    {
        lock (_gate)
        {
            incoming.Scene = scene;
            incoming.UpdatedAt = DateTimeOffset.Now;
            _cache[scene] = incoming;
            Core.Storage.SafeFile.WriteAllText(PathOf(scene), Core.Storage.PdJson.ToJson(incoming));
            return incoming;
        }
    }
}
