using System.Text.Json;
using System.Text.Json.Serialization;

namespace PaperDeck.Core.Models;

/// <summary>归一化坐标点：0..1，以页面宽高为基准。前端画布与后端存储共用同一坐标系。</summary>
public sealed class AnnotationPoint
{
    public double X { get; set; }
    public double Y { get; set; }

    public AnnotationPoint() { }
    public AnnotationPoint(double x, double y) { X = x; Y = y; }
}

/// <summary>归一化矩形框。</summary>
public sealed class AnnotationBox
{
    public double X { get; set; }
    public double Y { get; set; }
    public double W { get; set; }
    public double H { get; set; }
}

/// <summary>
/// 一条批注。字段与前端 pdf.js 画布层完全一致（camelCase），
/// 因此同一份 JSON 既能在浏览器里画，也能在 .NET 侧读写、统计、导出。
/// 类型：note / ink / marker / rect / arrow / text
/// </summary>
public sealed class Annotation
{
    public string Id { get; set; } = string.Empty;
    public int Page { get; set; } = 1;
    public string Type { get; set; } = "note";
    public string Color { get; set; } = "#e5544b";
    public double Width { get; set; } = 3;

    public AnnotationPoint? At { get; set; }
    public AnnotationPoint? From { get; set; }
    public AnnotationPoint? To { get; set; }
    public AnnotationBox? Box { get; set; }

    /// <summary>墨迹轨迹，元素为 [x, y]（归一化）。</summary>
    public List<double[]>? Points { get; set; }

    public string? Text { get; set; }
    public string? Author { get; set; }

    /// <summary>毫秒时间戳，与 JS Date.now() 对齐。</summary>
    public long CreatedAt { get; set; }
    public long UpdatedAt { get; set; }

    /// <summary>插件自定义字段（如盖章、评分、语音时长）原样保留。</summary>
    [JsonExtensionData]
    public Dictionary<string, JsonElement>? Extra { get; set; }

    public Annotation Clone() => new()
    {
        Id = Id,
        Page = Page,
        Type = Type,
        Color = Color,
        Width = Width,
        At = At is null ? null : new AnnotationPoint(At.X, At.Y),
        From = From is null ? null : new AnnotationPoint(From.X, From.Y),
        To = To is null ? null : new AnnotationPoint(To.X, To.Y),
        Box = Box is null ? null : new AnnotationBox { X = Box.X, Y = Box.Y, W = Box.W, H = Box.H },
        Points = Points?.Select(p => new[] { p.Length > 0 ? p[0] : 0, p.Length > 1 ? p[1] : 0 }).ToList(),
        Text = Text,
        Author = Author,
        CreatedAt = CreatedAt,
        UpdatedAt = UpdatedAt,
        Extra = Extra is null ? null : new Dictionary<string, JsonElement>(Extra)
    };

    /// <summary>粗略的代表点，供列表/缩略图定位使用（只算不存）。</summary>
    [JsonIgnore]
    public AnnotationPoint? Anchor =>
        At ?? From ?? (Box is null ? null : new AnnotationPoint(Box.X + Box.W / 2, Box.Y + Box.H / 2))
           ?? (Points is { Count: > 0 } pts ? new AnnotationPoint(pts[0][0], pts[0][1]) : null);
}

/// <summary>某文档的批注集合，落盘为一份 JSON。</summary>
public sealed class AnnotationDocument
{
    public string App { get; set; } = "PaperDeck";
    public int Version { get; set; } = 1;
    public string DocId { get; set; } = string.Empty;
    public string? DocName { get; set; }
    public int Pages { get; set; }
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.Now;
    public List<Annotation> Items { get; set; } = new();
}
