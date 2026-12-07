using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using Microsoft.Extensions.FileProviders;
using PaperDeck.App.Api;
using PaperDeck.Core.Bus;
using PaperDeck.Core.Contracts;
using PaperDeck.Core.Hosting;
using PaperDeck.Core.Plugins;
using PaperDeck.Core.Storage;

namespace PaperDeck.App;

public static class Program
{
    public const string Version = "2.0.0";

    public static async Task Main(string[] rawArgs)
    {
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions
        {
            Args = rawArgs,
            ContentRootPath = AppContext.BaseDirectory
        });

        builder.Configuration.AddJsonFile("appsettings.json", optional: true, reloadOnChange: false);
        builder.Configuration.AddEnvironmentVariables("PAPERDECK_");

        var options = BuildOptions(rawArgs, builder.Configuration);
        options.EnsureDirectories();

        builder.Services.AddSingleton(options);
        builder.Services.AddSingleton<IEventBus>(_ => new EventBus());
        builder.Services.AddSingleton(sp => new AnnotationStore(options.DataRoot, sp.GetRequiredService<IEventBus>()));
        builder.Services.AddSingleton<IAnnotationAccess>(sp => sp.GetRequiredService<AnnotationStore>());
        builder.Services.AddSingleton<IDocumentCatalog>(sp => new DocumentCatalog(
            options.LibraryRoots, options.LibraryRoot, sp.GetRequiredService<IEventBus>()));
        builder.Services.AddSingleton(sp => new PluginHost());
        builder.Services.AddSingleton(sp => new SessionStore(options.SessionsRoot));

        var port = options.Port > 0 ? options.Port : FindFreePort(5174);
        var lan = string.Equals(builder.Configuration["PaperDeck:Listen"], "lan", StringComparison.OrdinalIgnoreCase);

        builder.WebHost.ConfigureKestrel(k =>
        {
            k.AddServerHeader = false;
            k.Limits.MaxRequestBodySize = 512L * 1024 * 1024;
            k.Listen(lan ? IPAddress.Any : IPAddress.Loopback, port);
        });

        var app = builder.Build();

        /* ---------- 静态资源：直接吃仓库里的前端（index.html / src / assets / vendor） ---------- */
        var webRoot = options.WebRoot;
        if (Directory.Exists(webRoot))
        {
            var provider = new PhysicalFileProvider(webRoot);

            app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = provider });
            app.UseStaticFiles(new StaticFileOptions
            {
                FileProvider = provider,
                ServeUnknownFileTypes = true,
                DefaultContentType = "application/octet-stream",
                OnPrepareResponse = ctx =>
                {
                    // 源码/样式热改即时可见，vendor 走长缓存
                    var isVendor = ctx.Context.Request.Path.StartsWithSegments("/vendor");
                    ctx.Context.Response.Headers.CacheControl = isVendor
                        ? "public,max-age=604800"
                        : "no-cache";
                }
            });
        }
        else
        {
            Console.Error.WriteLine($"[PaperDeck] 警告：WebRoot 不存在 {webRoot}");
        }

        app.MapPaperDeckApi();
        app.MapFallbackToFile("index.html", new StaticFileOptions { FileProvider = new PhysicalFileProvider(webRoot) });

        /* ---------- 插件加载 ---------- */
        var plugins = app.Services.GetRequiredService<PluginHost>();
        plugins.LoadAll(options, app.Services.GetRequiredService<IAnnotationAccess>(),
            app.Services.GetRequiredService<IDocumentCatalog>(), app.Services.GetRequiredService<IEventBus>());

        await app.StartAsync();

        var url = $"http://{(lan ? "localhost" : "127.0.0.1")}:{port}/";
        Banner(url, options, plugins);

        if (options.OpenBrowser) TryOpen(url + SceneQuery(options));

        await app.WaitForShutdownAsync();
    }

    private static string SceneQuery(PaperDeckOptions o)
    {
        var q = "?scene=" + Uri.EscapeDataString(o.Scene);
        if (!string.IsNullOrWhiteSpace(o.DefaultDocumentId)) q += "&doc=" + Uri.EscapeDataString(o.DefaultDocumentId);
        return q;
    }

    private static PaperDeckOptions BuildOptions(string[] args, IConfiguration config)
    {
        var options = new PaperDeckOptions();
        config.GetSection("PaperDeck").Bind(options);

        var webRoot = config["PaperDeck:WebRoot"];
        options.WebRoot = string.IsNullOrWhiteSpace(webRoot) ? DiscoverWebRoot() : Path.GetFullPath(webRoot);

        var dataRoot = config["PaperDeck:DataRoot"];
        options.DataRoot = string.IsNullOrWhiteSpace(dataRoot)
            ? Path.Combine(options.WebRoot, "data")
            : Path.GetFullPath(dataRoot);

        options.PluginsRoot = string.IsNullOrWhiteSpace(options.PluginsRoot) || options.PluginsRoot.Contains("..")
            ? Path.Combine(options.DataRoot, "plugins")
            : options.PluginsRoot;

        if (options.LibraryRoots.Count == 0)
        {
            var sample = Path.Combine(options.WebRoot, "sample");
            if (Directory.Exists(sample)) options.LibraryRoots.Add(sample);
            var extra = Path.Combine(options.DataRoot, "library");
            if (Directory.Exists(extra)) options.LibraryRoots.Add(extra);
        }

        // 命令行覆盖：--port 5180 / --scene classroom / --open / --doc <id|path> / --lan
        for (var i = 0; i < args.Length; i++)
        {
            var a = args[i];
            string? Next() => i + 1 < args.Length ? args[++i] : null;

            switch (a)
            {
                case "--port" when Next() is { } p && int.TryParse(p, out var port):
                    options.Port = port;
                    break;
                case "--scene" when Next() is { } s:
                    options.Scene = s;
                    break;
                case "--doc" when Next() is { } d:
                    options.DefaultDocumentId = d;
                    break;
                case "--open":
                    options.OpenBrowser = true;
                    break;
                case "--lan":
                    config["PaperDeck:Listen"] = "lan";
                    break;
            }
        }

        return options;
    }

    /// <summary>从可执行目录 / 当前目录向上找 index.html，兼容 bin/Debug 与仓库根两种运行方式。</summary>
    private static string DiscoverWebRoot()
    {
        foreach (var start in new[] { Directory.GetCurrentDirectory(), AppContext.BaseDirectory })
        {
            var dir = new DirectoryInfo(start);
            for (var i = 0; i < 10 && dir is not null; i++)
            {
                if (File.Exists(Path.Combine(dir.FullName, "index.html")) &&
                    Directory.Exists(Path.Combine(dir.FullName, "src", "core")))
                {
                    return dir.FullName;
                }

                dir = dir.Parent;
            }
        }

        return Path.Combine(AppContext.BaseDirectory, "wwwroot");
    }

    private static int FindFreePort(int start)
    {
        for (var port = start; port < start + 40; port++)
        {
            try
            {
                var listener = new TcpListener(IPAddress.Loopback, port);
                listener.Start();
                listener.Stop();
                return port;
            }
            catch (SocketException) { }
        }

        return start;
    }

    private static void Banner(string url, PaperDeckOptions options, PluginHost plugins)
    {
        Console.WriteLine();
        Console.WriteLine("  ┌──────────────────────────────────────────────┐");
        Console.WriteLine("  │  PaperDeck .NET  ·  多场景 PDF 阅览/批注平台   │");
        Console.WriteLine("  └──────────────────────────────────────────────┘");
        Console.WriteLine($"   版本      {Version}   (.NET {Environment.Version})");
        Console.WriteLine($"   地址      {url}");
        Console.WriteLine($"   场景      {options.Scene}");
        Console.WriteLine($"   前端      {options.WebRoot}");
        Console.WriteLine($"   数据      {options.DataRoot}");
        Console.WriteLine($"   插件      {plugins.Plugins.Count} 个已装载，样式包 {plugins.Themes.Count} 套");
        Console.WriteLine("   退出      Ctrl + C");
        Console.WriteLine();
    }

    private static void TryOpen(string url)
    {
        try
        {
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine($"[PaperDeck] 打开浏览器失败：{ex.Message}");
        }
    }
}
