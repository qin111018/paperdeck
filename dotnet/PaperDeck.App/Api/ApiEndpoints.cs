using System.Text;
using System.Text.Json;
using PaperDeck.Core.Contracts;
using PaperDeck.Core.Hosting;
using PaperDeck.Core.Models;
using PaperDeck.Core.Plugins;
using PaperDeck.Core.Storage;

namespace PaperDeck.App.Api;

/// <summary>批量提交批注的载荷，兼容前端 exportData() 的形状（doc / pages / items）。</summary>
public sealed class AnnotationPayload
{
    public string? Doc { get; set; }
    public string? DocName { get; set; }
    public int Pages { get; set; }
    public bool Merge { get; set; }
    public List<Annotation> Items { get; set; } = new();
}

public sealed class EnabledPayload
{
    public bool Enabled { get; set; } = true;
}

/// <summary>
/// HTTP 层：把内核能力全部摊平成 REST，供前端、插件、外部脚本调用。
/// 所有路由都在 /api 下，除 /library 用于流式送 PDF（支持 Range，pdf.js 才能按需请求）。
/// </summary>
public static class ApiEndpoints
{
    public static void MapPaperDeckApi(this WebApplication app)
    {
        MapSystem(app);
        MapDocuments(app);
        MapAnnotations(app);
        MapCatalog(app);
        MapSessions(app);
        MapEvents(app);
    }

    /* ------------------------------------------------------------------ */
    /* 系统                                                                */
    /* ------------------------------------------------------------------ */
    private static void MapSystem(WebApplication app)
    {
        // 浏览器端错误回传：教室大屏没有 devtools，靠这个落盘排查
        app.MapPost("/api/client-log", async (HttpRequest request, PaperDeckOptions options) =>
        {
            try
            {
                using var reader = new StreamReader(request.Body);
                var raw = await reader.ReadToEndAsync();
                var dir = Path.Combine(options.DataRoot, "logs");
                Directory.CreateDirectory(dir);
                File.AppendAllText(Path.Combine(dir, "client.log"),
                    $"{DateTimeOffset.Now:yyyy-MM-dd HH:mm:ss} {raw}{Environment.NewLine}");
            }
            catch { /* 日志失败不影响前端 */ }

            return Results.Ok(new { ok = true });
        });

        app.MapGet("/api/health", (PaperDeckOptions o, IDocumentCatalog docs) => Results.Json(new
        {
            ok = true,
            app = "PaperDeck",
            edition = ".NET",
            version = Program.Version,
            dotnet = Environment.Version.ToString(),
            scene = o.Scene,
            documents = docs.List().Count
        }));

        app.MapGet("/api/info", (PaperDeckOptions o, PluginHost plugins) => Results.Json(new
        {
            app = "PaperDeck",
            edition = ".NET",
            version = Program.Version,
            runtime = new
            {
                framework = System.Runtime.InteropServices.RuntimeInformation.FrameworkDescription,
                os = System.Runtime.InteropServices.RuntimeInformation.OSDescription,
                arch = System.Runtime.InteropServices.RuntimeInformation.ProcessArchitecture.ToString(),
                cores = Environment.ProcessorCount,
                machine = Environment.MachineName
            },
            paths = new
            {
                web = o.WebRoot,
                data = o.DataRoot,
                library = o.LibraryRoot,
                annotations = o.AnnotationsRoot,
                exports = o.ExportsRoot,
                plugins = o.PluginsRoot
            },
            plugins = new { loaded = plugins.Plugins.Count, themes = plugins.Themes.Count }
        }));
    }

    /* ------------------------------------------------------------------ */
    /* 文档                                                                */
    /* ------------------------------------------------------------------ */
    private static void MapDocuments(WebApplication app)
    {
        app.MapGet("/api/documents", (IDocumentCatalog docs, IAnnotationAccess annos) =>
        {
            var list = docs.List().Select(d =>
            {
                var doc = annos.Get(d.Id);
                return new
                {
                    d.Id,
                    d.FileName,
                    d.Url,
                    d.Source,
                    d.SizeBytes,
                    d.ModifiedAt,
                    annotations = doc.Items.Count,
                    pages = doc.Pages
                };
            });

            return Results.Json(list);
        });

        app.MapPost("/api/documents", async (HttpRequest request, IDocumentCatalog docs) =>
        {
            if (!request.HasFormContentType)
                return Results.BadRequest(new { error = "需要 multipart/form-data，字段名 file" });

            var form = await request.ReadFormAsync();
            var file = form.Files.GetFile("file") ?? form.Files.FirstOrDefault();
            if (file is null || file.Length == 0)
                return Results.BadRequest(new { error = "没有收到文件" });

            await using var stream = file.OpenReadStream();
            var info = docs.Add(file.FileName, stream);
            return Results.Ok(info);
        }).DisableAntiforgery();

        app.MapDelete("/api/documents/{id}", (string id, IDocumentCatalog docs, IEventBus bus) =>
        {
            if (docs.Find(id) is null) return Results.NotFound(new { error = "文档不存在", id });

            return docs.Remove(id)
                ? Results.Ok(new { ok = true, id })
                : Results.BadRequest(new { error = "示例文档只读，不能删除" });
        });

        // pdf.js 真正取字节流的地方，必须支持 Range
        app.MapGet("/library/{id}/{name?}", (string id, IDocumentCatalog docs) =>
        {
            var path = docs.ResolvePath(id);
            if (path is null) return Results.NotFound(new { error = "文档不存在", id });

            return Results.File(path, "application/pdf", enableRangeProcessing: true);
        });
    }

    /* ------------------------------------------------------------------ */
    /* 批注                                                                */
    /* ------------------------------------------------------------------ */
    private static void MapAnnotations(WebApplication app)
    {
        app.MapGet("/api/documents/{id}/annotations", (string id, string? page, string? type, string? q, IAnnotationAccess annos) =>
        {
            if (int.TryParse(page, out var pageNum) || !string.IsNullOrWhiteSpace(type) || !string.IsNullOrWhiteSpace(q))
            {
                var items = annos.Query(id, int.TryParse(page, out var p) ? p : null, type, q);
                return Results.Json(new { docId = id, count = items.Count, items });
            }

            return Results.Json(annos.Get(id));
        });

        app.MapPut("/api/documents/{id}/annotations", (string id, AnnotationPayload payload, IAnnotationAccess annos) =>
        {
            var name = payload.DocName ?? payload.Doc;

            if (payload.Merge)
            {
                var existing = annos.Get(id).Items.Select(a => a.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);
                var added = payload.Items.Where(a => !existing.Contains(a.Id)).Select(a => annos.Add(id, a)).ToList();
                return Results.Json(new { ok = true, added = added.Count, items = added });
            }

            var count = annos.Replace(id, payload.Items, name, payload.Pages);
            return Results.Json(new { ok = true, count });
        });

        app.MapPost("/api/documents/{id}/annotations", (string id, Annotation annotation, IAnnotationAccess annos) =>
        {
            var saved = annos.Add(id, annotation);
            return Results.Json(saved);
        });

        app.MapPatch("/api/documents/{id}/annotations/{annoId}", (string id, string annoId, Annotation patch, IAnnotationAccess annos) =>
        {
            var updated = annos.Update(id, annoId, target =>
            {
                if (!string.IsNullOrWhiteSpace(patch.Type)) target.Type = patch.Type;
                if (!string.IsNullOrWhiteSpace(patch.Color)) target.Color = patch.Color;
                if (patch.Text is not null) target.Text = patch.Text;
                if (patch.Width > 0) target.Width = patch.Width;
                if (patch.Page > 0) target.Page = patch.Page;
                if (patch.At is not null) target.At = patch.At;
                if (patch.Box is not null) target.Box = patch.Box;
                if (patch.From is not null) target.From = patch.From;
                if (patch.To is not null) target.To = patch.To;
                if (patch.Points is { Count: > 0 }) target.Points = patch.Points;
            });

            return updated is null ? Results.NotFound(new { error = "批注不存在", id = annoId }) : Results.Json(updated);
        });

        app.MapDelete("/api/documents/{id}/annotations/{annoId}", (string id, string annoId, IAnnotationAccess annos) =>
            annos.Remove(id, annoId)
                ? Results.Ok(new { ok = true, id = annoId })
                : Results.NotFound(new { error = "批注不存在", id = annoId }));

        app.MapPost("/api/documents/{id}/annotations/clear", (string id, string? page, IAnnotationAccess annos) =>
        {
            var removed = annos.Clear(id, int.TryParse(page, out var p) ? p : null);
            return Results.Json(new { ok = true, removed });
        });

        app.MapGet("/api/documents/{id}/annotations/stats", (string id, IAnnotationAccess annos) =>
        {
            var doc = annos.Get(id);
            var byType = doc.Items.GroupBy(a => a.Type).ToDictionary(g => g.Key, g => g.Count());

            return Results.Json(new
            {
                docId = id,
                total = doc.Items.Count,
                byType,
                byPage = doc.Items.GroupBy(a => a.Page).ToDictionary(g => g.Key, g => g.Count()),
                updatedAt = doc.UpdatedAt
            });
        });

        // 全库全文检索批注（办公场景侧栏用）
        app.MapGet("/api/annotations/search", (string q, IDocumentCatalog docs, IAnnotationAccess annos) =>
        {
            if (string.IsNullOrWhiteSpace(q)) return Results.Json(Array.Empty<object>());

            var hits = new List<object>();
            foreach (var doc in docs.List())
            {
                foreach (var item in annos.Query(doc.Id, null, null, q))
                {
                    hits.Add(new { docId = doc.Id, doc.FileName, item.Page, item.Id, item.Type, item.Text, item.Color });
                }
            }

            return Results.Json(hits);
        });
    }

    /* ------------------------------------------------------------------ */
    /* 插件 / 样式包                                                       */
    /* ------------------------------------------------------------------ */
    private static void MapCatalog(WebApplication app)
    {
        app.MapGet("/api/plugins", (PluginHost host) => Results.Json(new
        {
            count = host.Plugins.Count,
            plugins = host.Plugins,
            tools = host.Tools,
            panels = host.Panels,
            error = host.LastError
        }));

        app.MapPost("/api/plugins/{id}/enabled", (string id, EnabledPayload payload, PluginHost host) =>
            host.SetEnabled(id, payload.Enabled)
                ? Results.Ok(new { ok = true, id, enabled = payload.Enabled })
                : Results.NotFound(new { error = "插件不存在", id }));

        app.MapGet("/api/themes", (PluginHost host) => Results.Json(new
        {
            count = host.Themes.Count,
            themes = host.Themes
        }));

        // 前端点击插件按钮 → 回到 C# 执行（读名单、统计、写批注都在后端）
        app.MapPost("/api/plugins/{id}/actions/{actionId}", async (string id, string actionId, HttpContext ctx, PluginHost host) =>
        {
            JsonElement? args = null;
            try
            {
                if (ctx.Request.ContentLength is > 0)
                {
                    using var doc = await JsonDocument.ParseAsync(ctx.Request.Body);
                    args = doc.RootElement.Clone();
                }
            }
            catch (JsonException)
            {
                // 空/非 JSON 请求体按"无参数"处理
            }

            var result = await host.InvokeAsync(id, actionId, args);
            return result is null
                ? Results.NotFound(new { error = "插件或动作不存在", id, actionId })
                : Results.Json(result);
        });
    }

    /* ------------------------------------------------------------------ */
    /* 会话                                                                */
    /* ------------------------------------------------------------------ */
    private static void MapSessions(WebApplication app)
    {
        app.MapGet("/api/session/{scene}", (string scene, SessionStore store) => Results.Json(store.Get(scene)));

        app.MapPut("/api/session/{scene}", (string scene, ReadingSession body, SessionStore store) =>
            Results.Json(store.Put(scene, body)));
    }

    /* ------------------------------------------------------------------ */
    /* SSE 事件流                                                          */
    /* ------------------------------------------------------------------ */
    private static void MapEvents(WebApplication app)
    {
        app.MapGet("/api/events", async (HttpContext ctx, IEventBus bus) =>
        {
            ctx.Response.Headers.ContentType = "text/event-stream; charset=utf-8";
            ctx.Response.Headers.CacheControl = "no-cache,no-store";
            ctx.Response.Headers["X-Accel-Buffering"] = "no";

            var channel = System.Threading.Channels.Channel.CreateUnbounded<string>();

            // 通配订阅：总线上发生的任何事都推给浏览器
            void Forward(string name, object? payload)
            {
                try
                {
                    var json = JsonSerializer.Serialize(payload, PdJson.Compact);
                    channel.Writer.TryWrite($"event: {name}\ndata: {json}\n\n");
                }
                catch { /* 序列化失败就跳过这一条 */ }
            }

            var concrete = bus as Core.Bus.EventBus;
            if (concrete is not null) concrete.Any += Forward;

            try
            {
                while (!ctx.RequestAborted.IsCancellationRequested)
                {
                    var read = channel.Reader.ReadAsync().AsTask();
                    var finished = await Task.WhenAny(read, Task.Delay(15000, ctx.RequestAborted));

                    if (finished != read)
                    {
                        // 空闲心跳，防代理掐断
                        await ctx.Response.WriteAsync(": ping\n\n", Encoding.UTF8);
                        await ctx.Response.Body.FlushAsync();
                        continue;
                    }

                    var chunk = await read;
                    await ctx.Response.WriteAsync(chunk, Encoding.UTF8);
                    await ctx.Response.Body.FlushAsync();
                }
            }
            catch (OperationCanceledException) { }
            finally
            {
                if (concrete is not null) concrete.Any -= Forward;
            }
        });
    }
}
