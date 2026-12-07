using System.Collections.Concurrent;
using PaperDeck.Core.Contracts;

namespace PaperDeck.Core.Bus;

/// <summary>线程安全的内存事件总线。异常不会打断其它订阅者。</summary>
public sealed class EventBus : IEventBus
{
    private readonly ConcurrentDictionary<string, List<Action<object?>>> _map = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _gate = new();

    public event Action<string, object?>? Any;

    public void Emit(string name, object? payload = null)
    {
        List<Action<object?>>? handlers;
        lock (_gate)
        {
            handlers = _map.TryGetValue(name, out var list) ? list.ToList() : null;
        }

        if (handlers is not null)
        {
            foreach (var h in handlers)
            {
                try { h(payload); }
                catch (Exception ex) { Console.Error.WriteLine($"[bus] handler for '{name}' failed: {ex.Message}"); }
            }
        }

        try { Any?.Invoke(name, payload); }
        catch (Exception ex) { Console.Error.WriteLine($"[bus] wildcard handler failed: {ex.Message}"); }
    }

    public IDisposable On(string name, Action<object?> handler)
    {
        lock (_gate)
        {
            var list = _map.GetOrAdd(name, _ => new List<Action<object?>>());
            list.Add(handler);
        }

        return new Subscription(() =>
        {
            lock (_gate)
            {
                if (_map.TryGetValue(name, out var list)) list.Remove(handler);
            }
        });
    }

    private sealed class Subscription : IDisposable
    {
        private Action? _dispose;
        public Subscription(Action dispose) => _dispose = dispose;

        public void Dispose()
        {
            var d = Interlocked.Exchange(ref _dispose, null);
            d?.Invoke();
        }
    }
}
