using System.Collections.Concurrent;
using PaperDeck.Core.Contracts;
using PaperDeck.Core.Models;

namespace PaperDeck.Core.Storage;

/// <summary>
/// 批注仓库：一份文档一份 JSON（data/annotations/{docId}.json），
/// 内存缓存 + 原子落盘，读写都走同一个锁，插件与 HTTP 并发调用安全。
/// </summary>
public sealed class AnnotationStore : IAnnotationAccess
{
    private readonly string _root;
    private readonly IEventBus _bus;
    private readonly ConcurrentDictionary<string, AnnotationDocument> _cache = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _gate = new();

    public AnnotationStore(string dataRoot, IEventBus bus)
    {
        _root = Path.Combine(dataRoot, "annotations");
        Directory.CreateDirectory(_root);
        _bus = bus;
    }

    public string Root => _root;

    private string PathOf(string docId) => Path.Combine(_root, SafeName(docId) + ".json");

    internal static string SafeName(string raw)
    {
        var chars = (raw ?? string.Empty).Select(c => char.IsLetterOrDigit(c) || c is '-' or '_' ? c : '_').ToArray();
        var name = new string(chars).Trim('_');
        return string.IsNullOrEmpty(name) ? "doc" : name[..Math.Min(name.Length, 80)];
    }

    public AnnotationDocument Get(string docId)
    {
        if (_cache.TryGetValue(docId, out var cached)) return cached;

        lock (_gate)
        {
            if (_cache.TryGetValue(docId, out cached)) return cached;

            var raw = SafeFile.ReadAllText(PathOf(docId));
            var doc = PdJson.FromJson<AnnotationDocument>(raw ?? string.Empty) ?? new AnnotationDocument();
            doc.DocId = docId;
            doc.Items ??= new List<Annotation>();
            _cache[docId] = doc;
            return doc;
        }
    }

    public Annotation Add(string docId, Annotation annotation)
    {
        lock (_gate)
        {
            var doc = Get(docId);
            var item = annotation.Clone();
            if (string.IsNullOrWhiteSpace(item.Id)) item.Id = NewId();
            if (item.CreatedAt == 0) item.CreatedAt = Now();
            item.UpdatedAt = Now();
            doc.Items.Add(item);
            Save(doc);
            _bus.Emit("annotation:add", new { docId, item });
            return item;
        }
    }

    public Annotation? Update(string docId, string annotationId, Action<Annotation> mutate)
    {
        lock (_gate)
        {
            var doc = Get(docId);
            var hit = doc.Items.FirstOrDefault(a => a.Id == annotationId);
            if (hit is null) return null;

            mutate(hit);
            hit.UpdatedAt = Now();
            Save(doc);
            _bus.Emit("annotation:update", new { docId, item = hit });
            return hit;
        }
    }

    public bool Remove(string docId, string annotationId)
    {
        lock (_gate)
        {
            var doc = Get(docId);
            var hit = doc.Items.FirstOrDefault(a => a.Id == annotationId);
            if (hit is null) return false;

            doc.Items.Remove(hit);
            Save(doc);
            _bus.Emit("annotation:remove", new { docId, item = hit });
            return true;
        }
    }

    public int Replace(string docId, IEnumerable<Annotation> items, string? docName = null, int pages = 0)
    {
        lock (_gate)
        {
            var doc = Get(docId);
            doc.Items = items.Select(a =>
            {
                var c = a.Clone();
                if (string.IsNullOrWhiteSpace(c.Id)) c.Id = NewId();
                if (c.CreatedAt == 0) c.CreatedAt = Now();
                c.UpdatedAt = Now();
                return c;
            }).ToList();

            if (!string.IsNullOrWhiteSpace(docName)) doc.DocName = docName;
            if (pages > 0) doc.Pages = pages;

            Save(doc);
            _bus.Emit("annotations:replace", new { docId, count = doc.Items.Count });
            return doc.Items.Count;
        }
    }

    public int Clear(string docId, int? page = null)
    {
        lock (_gate)
        {
            var doc = Get(docId);
            var before = doc.Items.Count;
            doc.Items = page is null
                ? new List<Annotation>()
                : doc.Items.Where(a => a.Page != page.Value).ToList();

            var removed = before - doc.Items.Count;
            if (removed > 0)
            {
                Save(doc);
                _bus.Emit("annotations:cleared", new { docId, page, removed });
            }
            return removed;
        }
    }

    public IReadOnlyList<Annotation> Query(string docId, int? page = null, string? type = null, string? keyword = null)
    {
        var items = Get(docId).Items.AsEnumerable();

        if (page is not null) items = items.Where(a => a.Page == page.Value);
        if (!string.IsNullOrWhiteSpace(type)) items = items.Where(a => string.Equals(a.Type, type, StringComparison.OrdinalIgnoreCase));
        if (!string.IsNullOrWhiteSpace(keyword))
        {
            var k = keyword.Trim();
            items = items.Where(a => a.Text is not null && a.Text.Contains(k, StringComparison.OrdinalIgnoreCase));
        }

        return items.OrderBy(a => a.Page).ThenBy(a => a.CreatedAt).ToList();
    }

    /// <summary>按页汇总条数，供缩略图角标。</summary>
    public Dictionary<int, int> PageCounts(string docId)
    {
        return Get(docId).Items
            .GroupBy(a => a.Page)
            .ToDictionary(g => g.Key, g => g.Count());
    }

    private void Save(AnnotationDocument doc)
    {
        doc.UpdatedAt = DateTimeOffset.Now;
        SafeFile.WriteAllText(PathOf(doc.DocId), PdJson.ToJson(doc));
    }

    private static string NewId() => "an_" + Guid.NewGuid().ToString("n")[..10];
    private static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
}
