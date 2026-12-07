namespace PaperDeck.Core.Models;

/// <summary>库里的一份 PDF。</summary>
public sealed class DocumentInfo
{
    public string Id { get; set; } = string.Empty;
    public string FileName { get; set; } = string.Empty;
    public string Url { get; set; } = string.Empty;
    public string Source { get; set; } = "library";
    public long SizeBytes { get; set; }
    public DateTimeOffset ModifiedAt { get; set; }
    public string? Sha1 { get; set; }
}

/// <summary>一次打开会话：场景、当前页、阅读进度，供多设备续读。</summary>
public sealed class ReadingSession
{
    public string Scene { get; set; } = "office";
    public string? DocId { get; set; }
    public int Page { get; set; } = 1;
    public double Zoom { get; set; } = 1;
    public string? Layout { get; set; }
    public string? Theme { get; set; }
    public bool Annotating { get; set; }
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.Now;
}
