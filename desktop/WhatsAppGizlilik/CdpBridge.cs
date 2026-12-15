using System.Net.Http;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace WhatsAppGizlilik;

/// <summary>
/// WhatsApp'ın WebView2'sine Chrome DevTools Protocol ile bağlanır,
/// gizlilik script'ini sayfaya basar ve ayarları iletir.
/// Sayfa yenilense ya da WhatsApp yeniden açılsa da kendiliğinden yeniden bağlanır.
/// </summary>
sealed class CdpBridge : IDisposable
{
    public enum State { NotSetUp, WhatsAppClosed, Waiting, Connected }

    readonly string _script;
    readonly Func<string> _settingsJson;
    readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(2) };
    readonly CancellationTokenSource _cts = new();
    readonly SemaphoreSlim _sendLock = new(1, 1);
    ClientWebSocket? _ws;
    int _id;

    public State Current { get; private set; } = State.Waiting;
    public event Action<State>? StateChanged;

    public CdpBridge(string script, Func<string> settingsJson)
    {
        _script = script;
        _settingsJson = settingsJson;
    }

    public void Start() => _ = Task.Run(LoopAsync);

    void Set(State s)
    {
        if (Current == s) return;
        Current = s;
        StateChanged?.Invoke(s);
    }

    async Task LoopAsync()
    {
        var ct = _cts.Token;
        while (!ct.IsCancellationRequested)
        {
            try
            {
                if (!WhatsAppHost.IsSetUp()) Set(State.NotSetUp);
                else if (!WhatsAppHost.IsRunning()) Set(State.WhatsAppClosed);
                else
                {
                    var wsUrl = await FindPageAsync(ct);
                    if (wsUrl == null) Set(State.Waiting);
                    else await SessionAsync(wsUrl, ct);
                }
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                if (ex is not (WebSocketException or HttpRequestException or OperationCanceledException)) Log.Error("CDP", ex);
                Set(State.Waiting);
            }
            try { await Task.Delay(2000, ct); } catch { return; }
        }
    }

    async Task<string?> FindPageAsync(CancellationToken ct)
    {
        try
        {
            var json = await _http.GetStringAsync($"http://127.0.0.1:{WhatsAppHost.Port}/json/list", ct);
            foreach (var t in JsonNode.Parse(json)!.AsArray())
            {
                if (t?["type"]?.GetValue<string>() != "page") continue;
                var url = t["url"]?.GetValue<string>() ?? "";
                if (url.StartsWith("https://web.whatsapp.com", StringComparison.OrdinalIgnoreCase))
                    return t["webSocketDebuggerUrl"]?.GetValue<string>();
            }
        }
        catch { }
        return null;
    }

    async Task SessionAsync(string wsUrl, CancellationToken ct)
    {
        using var ws = new ClientWebSocket();
        await ws.ConnectAsync(new Uri(wsUrl), ct);
        _ws = ws;
        try
        {
            // Sayfa yenilendiğinde (yeni bağlam) script yeniden basılsın diye Runtime olaylarını dinle.
            await SendAsync("Runtime.enable", null, ct);
            await InjectAsync(ct);
            Set(State.Connected);

            var buf = new byte[64 * 1024];
            var sb = new StringBuilder();
            while (ws.State == WebSocketState.Open && !ct.IsCancellationRequested)
            {
                var r = await ws.ReceiveAsync(buf, ct);
                if (r.MessageType == WebSocketMessageType.Close) break;
                sb.Append(Encoding.UTF8.GetString(buf, 0, r.Count));
                if (!r.EndOfMessage) continue;
                var msg = sb.ToString();
                sb.Clear();
                if (msg.Contains("\"Runtime.executionContextCreated\"") && msg.Contains("\"isDefault\":true"))
                    _ = Task.Run(async () => { await Task.Delay(300, ct); await InjectAsync(ct); }, ct);
            }
        }
        finally
        {
            _ws = null;
        }
    }

    async Task InjectAsync(CancellationToken ct)
    {
        var expr = $"window.__WPG_INIT = {_settingsJson()};\n{_script}\nwindow.__wpg && window.__wpg.update(window.__WPG_INIT);";
        await EvalAsync(expr, ct);
    }

    /// Ayarları canlı sayfaya ilet (bağlı değilse sessizce geç; bağlanınca zaten basılır).
    public Task Push(string? note = null)
    {
        if (_ws == null) return Task.CompletedTask;
        var n = note == null ? "" : ", " + JsonSerializer.Serialize(note);
        return EvalAsync($"window.__wpg && window.__wpg.update({_settingsJson()}{n});", _cts.Token);
    }

    Task EvalAsync(string expression, CancellationToken ct) =>
        SendAsync("Runtime.evaluate", new JsonObject { ["expression"] = expression }, ct);

    async Task SendAsync(string method, JsonObject? prm, CancellationToken ct)
    {
        var ws = _ws;
        if (ws == null || ws.State != WebSocketState.Open) return;
        var msg = new JsonObject { ["id"] = Interlocked.Increment(ref _id), ["method"] = method };
        if (prm != null) msg["params"] = prm;
        var bytes = Encoding.UTF8.GetBytes(msg.ToJsonString());
        await _sendLock.WaitAsync(ct);
        try { await ws.SendAsync(bytes, WebSocketMessageType.Text, true, ct); }
        catch { }
        finally { _sendLock.Release(); }
    }

    public void Dispose()
    {
        _cts.Cancel();
        try { _ws?.Abort(); } catch { }
        _http.Dispose();
    }
}
