using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using PaperDeck.Core.Contracts;
using PaperDeck.Core.Models;

namespace PaperDeck.Core.Storage;

/// <summary>
/// 文档库：把 sample/ 与 data/library 两个目录下的 PDF 汇成一张目录，
/// id 用「相对路径的短哈希」生成，稳定、可分享、不会暴露磁盘结构。
/// </summary>
public sealed class DocumentCatalog : IDocumentCatalog
{
    private readonly string[] _scanRoots;
    private readonly string _libraryRoot;
    private readonly IEventBus _bus;
    private readonly ConcurrentDictionary<string, DocumentInfo> _byId = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<string, string> _pathById = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _gate = new();

    private DateTime _scannedAt = DateTime.MinValue;

    public DocumentCatalog(IEnumerable<string> scanRoots, string libraryRoot, IEventBus bus)
    {
        _scanRoots = scanRoots.Where(Directory.Exists).Select(Path.GetFullPath).Distinct().ToArray();
        _libraryRoot = Path.GetFullPath(libraryRoot);
        Directory.CreateDirectory(_libraryRoot);
        _bus = bus;
        Refresh();
    }

    public void Refresh()
    {
        lock (_gate)
        {
            _byId.Clear();
            _pathById.Clear();

            foreach (var root in _scanRoots.Append(_libraryRoot).Distinct())
            {
                if (!Directory.Exists(root)) continue;

                foreach (var file in Directory.EnumerateFiles(root, "*.pdf", SearchOption.AllDirectories))
                {
                    var full = Path.GetFullPath(file);
                    var rel = Path.GetRelativePath(root, full).Replace('\\', '/');
                    var id = MakeId(rel + "|" + root);

                    var info = new DocumentInfo
                    {
                        Id = id,
                        FileName = Path.GetFileName(full),
                        Url = "/library/" + id + "/" + Uri.EscapeDataString(Path.GetFileName(full)),
                        Source = string.Equals(root, _libraryRoot, StringComparison.OrdinalIgnoreCase) ? "library" : "sample",
                        SizeBytes = new FileInfo(full).Length,
                        ModifiedAt = File.GetLastWriteTimeUtc(full)
                    };

                    _byId[id] = info;
                    _pathById[id] = full;
                }
            }

            _scannedAt = DateTime.UtcNow;
        }
    }

    public IReadOnlyList<DocumentInfo> List()
    {
        if ((DateTime.UtcNow - _scannedAt).TotalSeconds > 3) Refresh();

        return _byId.Values
            .OrderBy(d => d.Source == "library" ? 0 : 1)
            .ThenBy(d => d.FileName, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    public DocumentInfo? Find(string id) => List().FirstOrDefault(d => d.Id == id);

    public string? ResolvePath(string id)
    {
        if (!_pathById.TryGetValue(id, out var path))
        {
            List();
            if (!_pathById.TryGetValue(id, out path)) return null;
        }

        return File.Exists(path) ? path : null;
    }

    public DocumentInfo Add(string fileName, Stream content)
    {
        var safe = SanitizeFileName(fileName);
        var target = UniquePath(Path.Combine(_libraryRoot, safe));

        using (var fs = File.Create(target))
        {
            content.CopyTo(fs);
        }

        Refresh();
        var info = List().FirstOrDefault(d => _pathById.TryGetValue(d.Id, out var p) &&
                                              string.Equals(p, target, StringComparison.OrdinalIgnoreCase));

        if (info is not null) _bus.Emit("document:added", info);
        return info ?? throw new InvalidOperationException("文档入库失败");
    }

    public bool Remove(string id)
    {
        var path = ResolvePath(id);
        if (path is null) return false;

        // 只允许删库内文件，sample 是随仓库分发的示例，不删
        if (!path.StartsWith(_libraryRoot, StringComparison.OrdinalIgnoreCase)) return false;

        try
        {
            File.Delete(path);
            Refresh();
            _bus.Emit("document:removed", id);

            var annoPath = Path.Combine(Path.GetDirectoryName(_libraryRoot)!, "annotations", AnnotationStore.SafeName(id) + ".json");
            if (File.Exists(annoPath)) File.Delete(annoPath);
            return true;
        }
        catch
        {
            return false;
        }
    }

    private static string MakeId(string seed)
    {
        var bytes = SHA1.HashData(Encoding.UTF8.GetBytes(seed));
        return Convert.ToHexString(bytes)[..10].ToLowerInvariant();
    }

    private static string SanitizeFileName(string name)
    {
        var baseName = Path.GetFileName(string.IsNullOrWhiteSpace(name) ? "document.pdf" : name);
        foreach (var c in Path.GetInvalidFileNameChars()) baseName = baseName.Replace(c, '_');
        if (!baseName.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase)) baseName += ".pdf";
        return baseName.Length > 120 ? baseName[^120..] : baseName;
    }

    private static string UniquePath(string path)
    {
        if (!File.Exists(path)) return path;

        var dir = Path.GetDirectoryName(path)!;
        var stem = Path.GetFileNameWithoutExtension(path);
        var ext = Path.GetExtension(path);

        for (var i = 2; i < 9999; i++)
        {
            var candidate = Path.Combine(dir, $"{stem} ({i}){ext}");
            if (!File.Exists(candidate)) return candidate;
        }

        return Path.Combine(dir, $"{stem}-{Guid.NewGuid():n}{ext}");
    }
}
