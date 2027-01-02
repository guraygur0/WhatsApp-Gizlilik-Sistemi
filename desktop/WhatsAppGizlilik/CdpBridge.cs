using System.Collections.Concurrent;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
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
    readonly ConcurrentDictionary<int, TaskCompletionSource<JsonNode?>> _pending = new();

    /// Sayfaya bağlantı var mı (sayfa uykudaysa yanıt gecikebilir)?
    public bool HasSession => _ws != null;
    /// Katman sayfada hata verdi mi?
    public bool LayerFailed { get; private set; }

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
                    var wsUrl = PortOpen() ? await FindPageAsync(ct) : null;
                    if (wsUrl == null) Set(State.Waiting);
                    else
                    {
                        await SessionAsync(wsUrl, ct);
                        Set(State.Waiting); // sayfa kapandı: yenisini hızlı ara
                    }
                }
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                if (ex is not (WebSocketException or HttpRequestException or OperationCanceledException)) Log.Error("CDP", ex);
                Set(State.Waiting);
            }
            // WhatsApp açılırken sık bak: script mesajlar çizilmeden yetişsin. Kapalıyken seyrek yeter.
            int wait = Current == State.Waiting ? 100 : Current == State.WhatsAppClosed ? 1000 : 2000;
            try { await Task.Delay(wait, ct); } catch { return; }
        }
    }

    /// Kapalı porta HTTP isteği 2 sn sürüyor (Windows bağlantıyı yineliyor, ölçüldü); bu yoklama 1 ms.
    static bool PortOpen()
    {
        using var s = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp);
        try
        {
            s.IOControl(unchecked((int)0x98000011), [0xFF, 0xFF, 0xFE, 0], null); // SIO_TCP_INITIAL_RTO: yineleme yok
            s.Connect(IPAddress.Loopback, WhatsAppHost.Port);
            return true;
        }
        catch (SocketException) { return false; }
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
                // Görüşme penceresi de aynı adreste açılır (/call/…): sohbetler onda değil.
                if (url.StartsWith("https://web.whatsapp.com/", StringComparison.OrdinalIgnoreCase) &&
                    !url.StartsWith("https://web.whatsapp.com/call/", StringComparison.OrdinalIgnoreCase))
                    // Yanıtı veren kim olursa olsun yalnız bu bilgisayardaki bu porta bağlan.
                    return Uri.TryCreate(t["webSocketDebuggerUrl"]?.GetValue<string>(), UriKind.Absolute, out var ws) &&
                        ws is { Scheme: "ws", Host: "127.0.0.1" or "localhost", Port: WhatsAppHost.Port } ? ws.ToString() : null;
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
            await SendAsync("Runtime.enable", (JsonObject?)null, ct);
            // Sayfa yenilenince script, WhatsApp'ın kendi kodundan önce çalışsın (ilk kare bile bulanık).
            await SendAsync("Page.enable", (JsonObject?)null, ct);
            await SendAsync("Page.addScriptToEvaluateOnNewDocument", new JsonObject
            {
                // Bu kopya yenilenen sayfada eski ayarlarla koşar: güncel ayarlar gelene dek her şey kapalı başlasın.
                ["source"] = InjectSource() + "\nwindow.__wpg && window.__wpg.update({ unfocused: true });",
            }, ct);
            await InjectAsync(ct);

            var buf = new byte[64 * 1024];
            using var acc = new MemoryStream(); // çok baytlı karakterler parça sınırında bölünmesin
            while (ws.State == WebSocketState.Open && !ct.IsCancellationRequested)
            {
                var r = await ws.ReceiveAsync(buf, ct);
                if (r.MessageType == WebSocketMessageType.Close) break;
                acc.Write(buf, 0, r.Count);
                if (!r.EndOfMessage) continue;
                var msg = Encoding.UTF8.GetString(acc.GetBuffer(), 0, (int)acc.Length);
                acc.SetLength(0);
                if (msg.Contains("\"Runtime.executionContextCreated\"") && msg.Contains("\"isDefault\":true"))
                    _ = Task.Run(() => InjectAsync(ct), ct); // güncel ayarlarla
                else if (msg.StartsWith("{\"id\":")) Complete(msg);
            }
        }
        finally
        {
            _ws = null;
            foreach (var kv in _pending) kv.Value.TrySetResult(null);
            _pending.Clear();
        }
    }

    /// Katmanı bas. "Bağlı" ancak katman sayfada gerçekten çalışınca: yanıt okuma döngüsünde gelir.
    async Task InjectAsync(CancellationToken ct)
    {
        var ws = _ws;
        var ready = new TaskCompletionSource<JsonNode?>(TaskCreationOptions.RunContinuationsAsynchronously);
        _ = ready.Task.ContinueWith(t =>
        {
            if (t.Result is not JsonValue v || ws == null || _ws != ws) return;
            LayerFailed = !v.TryGetValue<int>(out _);
            if (!LayerFailed) Set(State.Connected);
        }, TaskScheduler.Default);
        await SendAsync("Runtime.evaluate", () => new JsonObject
        {
            ["expression"] = InjectSource() + "\nwindow.__wpg ? window.__wpg.version : 'yok';",
            ["returnByValue"] = true,
        }, ct, ready);
    }

    string InjectSource() =>
        $"window.__WPG_INIT = {_settingsJson()};\n{_script}\nwindow.__wpg && window.__wpg.update(window.__WPG_INIT);";

    /// Ayarları canlı sayfaya ilet (bağlı değilse sessizce geç; bağlanınca zaten basılır).
    public Task Push(string? note = null)
    {
        if (_ws == null) return Task.CompletedTask;
        var n = note == null ? "" : ", " + JsonSerializer.Serialize(note);
        return EvalAsync(() => $"window.__wpg && window.__wpg.update({_settingsJson()}{n});", _cts.Token);
    }

    /// İmlecin WhatsApp'ın dışında olduğunu bildir: sayfa çıkış olayını kaçırdıysa açık kalmasın.
    public Task PushPointerOut() => _ws == null ? Task.CompletedTask
        : EvalAsync(() => "window.__wpg && window.__wpg.update({pointerOut:true});", _cts.Token);

    /// Script'i yeniden bas (sayfada kaybolduysa).
    public Task ReinjectAsync() => _ws == null ? Task.CompletedTask : InjectAsync(_cts.Token);

    readonly ConcurrentDictionary<string, Task> _asked = new();
    /// Sayfadaki kod hata verdiğinde dönen yanıt.
    public const string Failed = "hata";

    /// Sayfada bir ifadeyi çalıştırıp sonucunu döndürür (bağlı değilse ya da 3 sn'de yanıt yoksa null).
    public async Task<JsonNode?> QueryAsync(string expression)
    {
        if (_ws == null) return null;
        // Uyuyan sayfada önceki soru hâlâ yanıtsızsa yenisini ekleme: uyanınca binlercesi birden koşmasın.
        if (_asked.TryGetValue(expression, out var open) && !open.IsCompleted) return null;
        var tcs = new TaskCompletionSource<JsonNode?>(TaskCreationOptions.RunContinuationsAsynchronously);
        int id = await SendAsync("Runtime.evaluate",
            new JsonObject { ["expression"] = expression, ["returnByValue"] = true }, _cts.Token, tcs);
        if (id == 0) return null;
        _asked[expression] = tcs.Task;
        var done = await Task.WhenAny(tcs.Task, Task.Delay(3000));
        return done == tcs.Task ? tcs.Task.Result : null;
    }

    void Complete(string msg)
    {
        try
        {
            var n = JsonNode.Parse(msg);
            int id = n?["id"]?.GetValue<int>() ?? 0;
            if (_pending.TryRemove(id, out var tcs))
                tcs.TrySetResult(n?["result"]?["exceptionDetails"] != null ? JsonValue.Create(Failed)
                    : n?["result"]?["result"]?["value"]?.DeepClone());
        }
        catch { }
    }

    // İfade gönderim sırası gelince üretilir: eski bir ayar, yenisinin üstüne yazamaz.
    Task EvalAsync(Func<string> expression, CancellationToken ct) =>
        SendAsync("Runtime.evaluate", () => new JsonObject { ["expression"] = expression() }, ct);

    Task<int> SendAsync(string method, JsonObject? prm, CancellationToken ct, TaskCompletionSource<JsonNode?>? reply = null) =>
        SendAsync(method, () => prm, ct, reply);

    async Task<int> SendAsync(string method, Func<JsonObject?> makeParams, CancellationToken ct, TaskCompletionSource<JsonNode?>? reply = null)
    {
        var ws = _ws;
        if (ws == null || ws.State != WebSocketState.Open) return 0;
        int id = Interlocked.Increment(ref _id);
        if (reply != null) _pending[id] = reply;
        await _sendLock.WaitAsync(ct);
        try
        {
            var msg = new JsonObject { ["id"] = id, ["method"] = method };
            if (makeParams() is { } prm) msg["params"] = prm;
            await ws.SendAsync(Encoding.UTF8.GetBytes(msg.ToJsonString()), WebSocketMessageType.Text, true, ct);
        }
        catch { _pending.TryRemove(id, out _); return 0; }
        finally { _sendLock.Release(); }
        return id;
    }

    public void Dispose()
    {
        _cts.Cancel();
        try { _ws?.Abort(); } catch { }
        _http.Dispose();
    }
}
