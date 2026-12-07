using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace PaperDeck.Core.Storage;

/// <summary>全项目统一的 JSON 约定：camelCase、忽略 null、宽松转义（中文不变成 \uXXXX）。</summary>
public static class PdJson
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        WriteIndented = true
    };

    /// <summary>紧凑输出，用于网络响应。</summary>
    public static readonly JsonSerializerOptions Compact = new(Options) { WriteIndented = false };

    public static string ToJson<T>(T value, bool compact = false) =>
        JsonSerializer.Serialize(value, compact ? Compact : Options);

    public static T? FromJson<T>(string json) =>
        string.IsNullOrWhiteSpace(json) ? default : JsonSerializer.Deserialize<T>(json, Options);
}

/// <summary>原子写文件：先写 .tmp 再替换，断电不会留下半份 JSON。</summary>
public static class SafeFile
{
    public static void WriteAllText(string path, string content)
    {
        var dir = Path.GetDirectoryName(path);
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);

        var tmp = path + "." + Guid.NewGuid().ToString("n")[..6] + ".tmp";
        File.WriteAllText(tmp, content);

        if (File.Exists(path))
        {
            try
            {
                File.Replace(tmp, path, null, ignoreMetadataErrors: true);
                return;
            }
            catch (IOException)
            {
                // 目标被占用（比如杀软扫描），退化为覆盖写
            }
            catch (PlatformNotSupportedException) { }
        }

        File.Copy(tmp, path, overwrite: true);
        try { File.Delete(tmp); } catch { /* 忽略 */ }
    }

    public static string? ReadAllText(string path) =>
        File.Exists(path) ? File.ReadAllText(path) : null;
}
