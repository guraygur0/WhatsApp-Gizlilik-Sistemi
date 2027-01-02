using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace WhatsAppGizlilik;

/// <summary>
/// Görünmez pencere: tepsi simgesi, menü, genel kısayollar, odak ve boşta kalma izleme.
/// Asıl arayüz resmi WhatsApp uygulamasının kendisidir.
/// Sol tık: gizliliği duraklat / sürdür. Sağ tık: menü.
/// </summary>
public sealed class TrayApp : Form
{
    const int HK_PANIC = 1, HK_CHATS = 2, HK_MESSAGES = 3;
    const uint MOD_ALT = 0x1, MOD_CONTROL = 0x2, MOD_SHIFT = 0x4, MOD_NOREPEAT = 0x4000;
    const int WM_HOTKEY = 0x0312;

    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr hWnd, int id, uint mods, uint vk);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr hWnd, int id);
    [StructLayout(LayoutKind.Sequential)] struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);

    // Ön plan değişimini anında yakalamak için Windows olay kancası (yoklamadan ~250 ms daha hızlı).
    delegate void WinEventProc(IntPtr hook, uint ev, IntPtr hwnd, int idObj, int idChild, uint thread, uint time);
    [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr mod, WinEventProc proc, uint pid, uint tid, uint flags);
    [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);
    const uint EVENT_SYSTEM_FOREGROUND = 0x0003, EVENT_SYSTEM_MINIMIZESTART = 0x0016, EVENT_SYSTEM_MINIMIZEEND = 0x0017;
    const uint WINEVENT_OUTOFCONTEXT = 0x0000, WINEVENT_SKIPOWNPROCESS = 0x0002;
    WinEventProc? _winEventProc; // GC toplamasın diye alanda tutulur
    IntPtr _hookFg, _hookMin;

    /// Sistem genelinde son klavye/fare girdisinden bu yana geçen süre.
    static TimeSpan IdleTime()
    {
        var li = new LASTINPUTINFO { cbSize = (uint)Marshal.SizeOf<LASTINPUTINFO>() };
        if (!GetLastInputInfo(ref li)) return TimeSpan.Zero;
        return TimeSpan.FromMilliseconds(unchecked((uint)Environment.TickCount - li.dwTime));
    }

    // Hazır seviyeler: çoğu kişi yalnız bunu seçer, ayrıntı "Gelişmiş"te.
    enum Level { Hafif, Normal, Siki, Ozel }

    static void ApplyLevel(AppSettings s, Level l)
    {
        switch (l)
        {
            case Level.Hafif:
                s.BlurChats = true; s.PreviewOnly = true; s.BlurMessages = true; s.VisibleMessages = 10;
                s.AlwaysBlurMedia = false; s.HideNames = false; s.RevealWithCtrl = false;
                s.BlurOnUnfocus = false; s.CloseOnLeave = false; s.IdleMinutes = 0; s.BlurAmount = 6; s.ReadWholeChat = true; s.ShowAuthors = true;
                break;
            case Level.Normal:
                s.BlurChats = true; s.PreviewOnly = false; s.BlurMessages = true; s.VisibleMessages = 5;
                s.AlwaysBlurMedia = true; s.HideNames = false; s.RevealWithCtrl = false;
                s.BlurOnUnfocus = true; s.CloseOnLeave = true; s.IdleMinutes = 5; s.BlurAmount = 10; s.ReadWholeChat = true; s.ShowAuthors = true;
                break;
            case Level.Siki:
                s.BlurChats = true; s.PreviewOnly = false; s.BlurMessages = true; s.VisibleMessages = 1;
                s.AlwaysBlurMedia = true; s.HideNames = true; s.RevealWithCtrl = true;
                s.BlurOnUnfocus = true; s.CloseOnLeave = true; s.IdleMinutes = 1; s.BlurAmount = 16; s.ReadWholeChat = false; s.ShowAuthors = false;
                break;
        }
    }

    static Level LevelOf(AppSettings s)
    {
        foreach (var l in new[] { Level.Hafif, Level.Normal, Level.Siki })
        {
            var t = new AppSettings();
            ApplyLevel(t, l);
            if (SameLevel(t, s)) return l;
        }
        return Level.Ozel;
    }

    static bool SameLevel(AppSettings t, AppSettings s) =>
               t.BlurChats == s.BlurChats && t.PreviewOnly == s.PreviewOnly && t.BlurMessages == s.BlurMessages &&
                t.VisibleMessages == s.VisibleMessages && t.AlwaysBlurMedia == s.AlwaysBlurMedia && t.HideNames == s.HideNames &&
                t.RevealWithCtrl == s.RevealWithCtrl && t.BlurOnUnfocus == s.BlurOnUnfocus && t.IdleMinutes == s.IdleMinutes &&
                t.BlurAmount == s.BlurAmount && t.ReadWholeChat == s.ReadWholeChat && t.ShowAuthors == s.ShowAuthors &&
                t.CloseOnLeave == s.CloseOnLeave;

    AppSettings _s = AppSettings.Load();
    readonly NotifyIcon _tray = new();
    readonly ContextMenuStrip _menu = new();
    readonly System.Windows.Forms.Timer _focusTimer = new() { Interval = 500 }; // yedek yoklama + boşta kalma
    readonly CdpBridge _bridge;
    readonly Icon _icon, _iconOff, _iconWarn;
    readonly System.Windows.Forms.Timer _healthTimer = new() { Interval = 15000 };
    string? _problem;
    readonly List<Action> _refreshers = new(); // menüyü ayarlardan yeniden okuyanlar
    bool _panic, _unfocused;
    bool _idlePanic; // panik boşta kalındığı için mi açıldı (girdi gelince kendiliğinden kapanır)
    bool _exposePanic; // panik ekran paylaşımı/projektör yüzünden mi açıldı (bitince kendiliğinden kapanır)
    string? _display; // tanınmayan ekran (null: yok)
    Dictionary<string, string> _shares = new(); // süren paylaşımlar: uygulama → açıklama
    HashSet<string> _bars = new(); // önceki yoklamada çubuğu görünen uygulamalar
    string? _exposedBy => _shares.Values.FirstOrDefault() ?? _display;
    string? _sharer; // önceki yoklamada ekranı yakalayan uygulama
    bool _idleBusy, _pointerIn;
    int _tick;
    // Gerçekte kaydedilen tuşlar (null: ikisi de başka uygulamada).
    string? _keyPanic, _keyChats, _keyMessages;
    string PanicHint => _keyPanic ?? "tepsi menüsü";

    ToolStripMenuItem _miStatus = null!, _miPause = null!, _miPanic = null!;

    public TrayApp(bool firstRun = false)
    {
        ShowInTaskbar = false;
        FormBorderStyle = FormBorderStyle.None;
        Opacity = 0;
        Size = new Size(1, 1);
        StartPosition = FormStartPosition.Manual;
        Location = new Point(-32000, -32000);
        CreateHandle(); // görünmez kalsa da kısayollar ve BeginInvoke için tutamaç gerekir

        MigrateSettings();
        _icon = LoadIcon();
        _iconOff = Grayscale(_icon);
        _iconWarn = WithDot(_icon, Color.FromArgb(230, 160, 0));
        BuildMenu();
        _tray.Icon = _iconOff;
        _tray.Text = "WhatsApp Gizlilik";
        _tray.ContextMenuStrip = _menu;
        _tray.Visible = true;
        _tray.MouseClick += (_, e) => { if (e.Button == MouseButtons.Left) TogglePause(); };
        _tray.BalloonTipClicked += async (_, _) => { if (!WhatsAppHost.IsSetUp()) await SetUpAsync(confirm: true); };

        _bridge = new CdpBridge(LoadScript(), SettingsJson);
        _bridge.StateChanged += s => { try { BeginInvoke(() => ShowState(s)); } catch (InvalidOperationException) { } }; // kapanırken
        _bridge.Start();
        ShowState(_bridge.Current);

        _focusTimer.Tick += (_, _) =>
        {
            // Boşta kalınca panik; geri dönünce (fare/klavye) ekran koruyucu gibi kendiliğinden kalkar.
            // Elle açılan panik yalnız Ctrl+Alt+H / menüyle kapanır.
            var idle = IdleTime();
            if (_s.IdleMinutes > 0 && !_s.Paused && !_panic && idle >= TimeSpan.FromMinutes(_s.IdleMinutes))
            {
                IdlePanicAsync();
            }
            else if (_idlePanic && idle < TimeSpan.FromSeconds(2))
            {
                // Hâlâ ekran paylaşılıyorsa açma: panik paylaşım bitince kalkar.
                if (_exposedBy != null) { _idlePanic = false; _exposePanic = true; }
                else SetPanic(false, "Gizleme kaldırıldı");
            }

            if (++_tick % 4 == 0) CheckExposure(); // 2 sn'de bir

            CheckFocus();
            CheckPointer();
        };
        _focusTimer.Start();

        Microsoft.Win32.SystemEvents.DisplaySettingsChanged += OnDisplayChanged;
        Microsoft.Win32.SystemEvents.SessionSwitch += OnSessionSwitch;
        Microsoft.Win32.SystemEvents.PowerModeChanged += OnPowerMode;
        CheckExposure();

        _healthTimer.Tick += async (_, _) => await CheckHealthAsync();
        _healthTimer.Start();

        _winEventProc = (_, _, _, _, _, _, _) => { CheckFocus(); ApplyPreview(); };
        _hookFg = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, _winEventProc, 0, 0,
            WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS);
        _hookMin = SetWinEventHook(EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_MINIMIZEEND, IntPtr.Zero, _winEventProc, 0, 0,
            WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS);

        if (_keyPanic == null)
            BeginInvoke(() => _tray.ShowBalloonTip(8000, "Panik kısayolu çalışmıyor",
                "Ctrl+Alt+H ve Ctrl+Alt+Shift+H'yi başka uygulamalar kullanıyor. Panik modunu tepsi menüsünden açabilirsin.", ToolTipIcon.Warning));

        // Duraklatma kalıcıdır: unutulursa günlerce korumasız kalınır.
        if (_s.Paused && !firstRun)
            BeginInvoke(() => _tray.ShowBalloonTip(8000, "Koruma duraklatılmış durumda",
                "Sohbetlerin açık görünüyor. Sürdürmek için simgeye sol tıkla.", ToolTipIcon.Warning));

        if (firstRun)
        {
            // Kurulum penceresinde onay zaten verildi: doğrudan UAC + WhatsApp yeniden başlatma.
            BeginInvoke(async () =>
            {
                if (!WhatsAppHost.IsSetUp()) await SetUpAsync(confirm: false);
                _tray.ShowBalloonTip(7000, "WhatsApp Gizlilik hazır",
                    "Artık bilgisayar açılınca kendiliğinden başlar.\nSol tık: duraklat/sürdür · Sağ tık: ayarlar · Panik: " + PanicHint,
                    ToolTipIcon.Info);
            });
        }
        else if (!WhatsAppHost.IsSetUp())
        {
            BeginInvoke(() => _tray.ShowBalloonTip(8000, "WhatsApp Gizlilik",
                "WhatsApp bağlantısı kurulmamış. Kurmak için buraya tıkla.", ToolTipIcon.Info));
        }
    }

    /// Ayar şeması değişince eski seviyedeki kullanıcıyı yeni seviyesine taşı.
    void MigrateSettings()
    {
        if (_s.Schema >= 2) return;
        if (_s.Schema == 1)
        {
            // 2.9: "imleç çıkınca kapat" eklendi (varsayılan açık). Hafif seviyedeki kullanıcı Hafif'te kalsın.
            var hafif = new AppSettings();
            ApplyLevel(hafif, Level.Hafif);
            hafif.CloseOnLeave = _s.CloseOnLeave;
            if (SameLevel(_s, hafif)) _s.CloseOnLeave = false;
            _s.Schema = 2;
            _s.Save();
            return;
        }
        // 2.2'deki Normal = bugünkü Normal'den yalnız medya farkı: o kullanıcıyı yeni Normal'e al.
        var oldNormal = new AppSettings();
        ApplyLevel(oldNormal, Level.Normal);
        oldNormal.AlwaysBlurMedia = false;
        // 2.1/2.2 ilk açılış varsayılanları (hiç seviye seçilmemiş): boşta panik kapalı, medya açık.
        var oldDefault = new AppSettings { AlwaysBlurMedia = false, IdleMinutes = 0 };
        if (SameLevel(_s, oldNormal) || SameLevel(_s, oldDefault)) ApplyLevel(_s, Level.Normal);
        _s.Schema = 2;
        _s.Save();
    }

    // Duraklatma unutulmasın: bilgisayar kilitlenince ya da uyuyunca koruma geri gelir.
    void OnSessionSwitch(object? sender, Microsoft.Win32.SessionSwitchEventArgs e)
    {
        if (e.Reason == Microsoft.Win32.SessionSwitchReason.SessionLock) ResumeLater();
    }

    void OnPowerMode(object? sender, Microsoft.Win32.PowerModeChangedEventArgs e)
    {
        if (e.Mode == Microsoft.Win32.PowerModes.Suspend) ResumeLater();
    }

    void ResumeLater()
    {
        try { BeginInvoke(() => { if (_s.Paused) { Log.Info("KORUMA: kilit/uyku sonrası yeniden açıldı"); TogglePause(); } }); } catch { }
    }

    void ApplyPreview() => WhatsAppHost.HidePreview(_s.HidePreview && !_s.Paused);

    void OnDisplayChanged(object? sender, EventArgs e)
    {
        try { BeginInvoke(CheckExposure); } catch { }
    }

    /// Ekran başkalarına gösteriliyor mu (paylaşım / yeni ekran)? Başlayınca panik, bitince kendiliğinden kalkar.
    void CheckExposure()
    {
        var shares = new Dictionary<string, string>();
        var bars = new HashSet<string>();
        string? display = null;
        try
        {
            if (_s.AutoPanicShare) FindShares(shares, bars);
            if (_s.AutoPanicDisplay)
            {
                var mons = ShareDetector.ActiveMonitors();
                if (_s.KnownMonitors.Count == 0)
                {
                    // İlk çalışma: şu an bağlı ekranlar senin ekranların.
                    if (mons.Count > 0 && !_s.ReadOnly) { _s.KnownMonitors = mons.ToList(); _s.Save(); }
                }
                else if (ShareDetector.HasUnknownMonitor(mons, _s.KnownMonitors))
                    display = "yeni ekran / projektör";
            }
        }
        catch (Exception ex) { Log.Error("CheckExposure", ex); return; }

        // Yeni: listede olmayan bir uygulama ya da çubuğu kaybolup yeniden beliren (aynı toplantıda ikinci paylaşım).
        var added = shares.Keys.FirstOrDefault(k => !_shares.ContainsKey(k) || (bars.Contains(k) && !_bars.Contains(k)));
        bool newShare = added != null, newDisplay = display != null && _display == null;
        bool had = _exposedBy != null;
        (_shares, _bars, _display) = (shares, bars, display);
        if (!newShare && !newDisplay && (!had || _exposedBy != null)) return;
        // Biri sürerken öteki başlarsa (Discord açıkken projektör) yeniden gizle: önceki için elle açılmış olabilir.
        if (newShare || newDisplay)
        {
            Log.Info("GÖSTERİM başladı: " + (newShare ? shares[added!] : display));
            HideForExposure(newShare);
        }
        else
        {
            Log.Info("GÖSTERİM bitti");
            if (_exposePanic) SetPanic(false, "Ekran gösterimi bitti — WhatsApp açıldı");
        }
        ShowState(_bridge.Current);
    }

    void HideForExposure(bool share)
    {
        if (_s.Paused) return;
        if (!_panic)
        {
            SetPanic(true, (share ? "Ekran paylaşılıyor" : "Yeni ekran bağlandı") + " — WhatsApp gizlendi (açmak için: " + PanicHint + ")");
            _exposePanic = true;
        }
        else if (_idlePanic) { _idlePanic = false; _exposePanic = true; }
    }

    void FindShares(Dictionary<string, string> shares, HashSet<string> bars)
    {
        static string Key(string app) => app.Split(' ')[0].ToLowerInvariant().Replace("ms-teams", "teams");

        foreach (var bar in ShareDetector.ActiveShares()) { shares[Key(bar)] = bar; bars.Add(Key(bar)); }
        // Paylaşım çubuğu göstermeyenler (Discord yayını, OBS): Windows'un ekran yakalama kaydı.
        // Anlık bir yakalama saymasın diye iki yoklama üst üste görülmeli.
        var sharer = CaptureRecords.ActiveSharer();
        if (sharer != null && (sharer == _sharer || _shares.ContainsKey(Key(sharer)))) shares.TryAdd(Key(sharer), sharer + " ekranı yakalıyor");
        _sharer = sharer;
        // Zoom ve Teams'te çubuk gizlenebilir, paylaşım sürer: toplantı bitene dek paylaşılıyor say.
        foreach (var (key, proc) in new[] { ("zoom", "zoom"), ("teams", "ms-teams"), ("teams", "teams") })
            if (_shares.TryGetValue(key, out var was) && !shares.ContainsKey(key) && CaptureRecords.InCall(proc)) shares[key] = was;
    }

    /// Sessiz bozulma kontrolü: WhatsApp arayüzü değiştiyse ve koruma çalışmıyorsa uyar.
    async Task CheckHealthAsync()
    {
        if (_s.ReadOnly && AppSettings.Load() is { ReadOnly: false } real) { _s = real; Changed(); } // ayar dosyası artık okunuyor
        ApplyPreview();
        // WhatsApp'ın penceresi açık ama katman çalışmıyorsa sohbetler korumasızdır: sessiz kalma.
        bool lost = _bridge.Current == CdpBridge.State.Waiting && (!_bridge.HasSession || _bridge.LayerFailed) && WhatsAppHost.HasWindow();
        _lost = lost ? _lost + 1 : 0;
        if (_lost >= 2 && !_s.Paused) { SetProblem(Lost); return; }
        if (_bridge.Current != CdpBridge.State.Connected || _s.Paused) { _suspect = false; SetProblem(null); return; }
        var h = await _bridge.QueryAsync("window.__wpg && window.__wpg.health ? window.__wpg.health() : 'yok'");
        // Yanıt yok: Windows arka plandaki sayfayı askıya almış. Komut yığmak yerine sonraki turda bak.
        if (h == null) return;
        if (h is System.Text.Json.Nodes.JsonValue v && v.TryGetValue<string>(out var t) && t == CdpBridge.Failed)
        {
            if (_suspect) SetProblem("koruma katmanı hata veriyor");
            _suspect = true;
            return;
        }
        if (h is not System.Text.Json.Nodes.JsonObject)
        {
            if (_suspect) SetProblem("koruma katmanı sayfada tutunamıyor");
            _suspect = true;
            await _bridge.ReinjectAsync(); // script sayfada yok: yeniden bas
            return;
        }
        var problems = h["problems"]?.AsArray().Select(x => x?.GetValue<string>()).Where(x => x != null).ToList() ?? new();
        // Sayfa değişirken bir an bozuk görünebilir: ancak üst üste ikinci kez görülürse uyar.
        bool again = _suspect;
        _suspect = problems.Count > 0;
        if (problems.Count == 0) SetProblem(null);
        else if (again) SetProblem(string.Join("; ", problems));
    }
    bool _suspect;
    int _lost;
    const string Lost = "WhatsApp'a bağlanılamıyor, sohbetler açık";

    void SetProblem(string? p)
    {
        if (p == _problem) return;
        var was = _problem;
        _problem = p;
        if (p != null)
        {
            Log.Info("SAĞLIK: " + p);
            _tray.ShowBalloonTip(8000, "WhatsApp Gizlilik — koruma eksik olabilir",
                p == Lost ? "WhatsApp'a bağlanılamıyor: sohbetler korunmuyor, panik modu da çalışmaz. WhatsApp'ı yeniden başlat (Gelişmiş ayarlar)."
                    : p + "\nWhatsApp arayüzü değişmiş olabilir. Panik (" + PanicHint + ") yine çalışır.", ToolTipIcon.Warning);
        }
        else if (was != null) Log.Info("SAĞLIK: düzeldi");
        ShowState(_bridge.Current);
    }

    static Icon WithDot(Icon src, Color c)
    {
        using var bmp = src.ToBitmap();
        using (var g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            int d = bmp.Width * 5 / 12;
            using var br = new SolidBrush(c);
            g.FillEllipse(br, bmp.Width - d - 1, bmp.Height - d - 1, d, d);
        }
        return Icon.FromHandle(bmp.GetHicon());
    }

    void CheckFocus()
    {
        bool unf = !WhatsAppHost.IsForeground();
        if (unf == _unfocused) return;
        _unfocused = unf;
        if (_s.BlurOnUnfocus && !_s.Paused) _bridge.Push();
    }

    /// İmleç WhatsApp'tan çıktıysa sayfaya bildir. Sayfa bunu kendi de görür; bu, kaçan olaya karşı ikinci göz.
    void CheckPointer()
    {
        if (MouseButtons != MouseButtons.None) return; // sürüklerken imleç sayfaya bağlı sayılır
        bool inside = WhatsAppHost.IsUnderCursor();
        if (_pointerIn && !inside) _bridge.PushPointerOut();
        _pointerIn = inside;
    }

    /// Boşta kalınca panik; görüşme sürerken ya da WhatsApp'ta video izlerken araya girmez.
    async void IdlePanicAsync()
    {
        if (_idleBusy) return;
        _idleBusy = true;
        try
        {
            if (WhatsAppHost.IsUsingMicrophone()) return;
            var playing = await _bridge.QueryAsync("!!(window.__wpg && window.__wpg.playing && window.__wpg.playing())");
            if (playing is System.Text.Json.Nodes.JsonValue v && v.TryGetValue<bool>(out var yes) && yes) return;
            // Yanıt beklenirken durum değişmiş olabilir.
            if (_panic || _s.Paused || _s.IdleMinutes == 0 || IdleTime() < TimeSpan.FromMinutes(_s.IdleMinutes)) return;
            SetPanic(true, "Boşta kalındı — fareyi oynatınca açılır");
            _idlePanic = true;
        }
        catch (Exception ex) { Log.Error("Boşta", ex); }
        finally { _idleBusy = false; }
    }

    protected override void SetVisibleCore(bool value) => base.SetVisibleCore(false);

    /// İkinci kez açılmaya çalışıldığında: zaten çalıştığını göster.
    public void ShowMenuHint() =>
        _tray.ShowBalloonTip(4000, "WhatsApp Gizlilik zaten çalışıyor",
            "Simge sağ altta, saatin yanında. Sol tık: duraklat/sürdür · Sağ tık: ayarlar.", ToolTipIcon.Info);

    static Icon LoadIcon()
    {
        using var st = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.ico");
        return st != null ? new Icon(st) : SystemIcons.Application;
    }

    static Icon Grayscale(Icon src)
    {
        using var bmp = src.ToBitmap();
        var g = new Bitmap(bmp.Width, bmp.Height);
        for (int y = 0; y < bmp.Height; y++)
            for (int x = 0; x < bmp.Width; x++)
            {
                var c = bmp.GetPixel(x, y);
                int l = (int)(c.R * .3 + c.G * .59 + c.B * .11);
                g.SetPixel(x, y, Color.FromArgb(c.A / 2, l, l, l));
            }
        return Icon.FromHandle(g.GetHicon());
    }

    static string LoadScript()
    {
        using var st = Assembly.GetExecutingAssembly().GetManifestResourceStream("privacy.js")!;
        using var r = new StreamReader(st);
        return r.ReadToEnd();
    }

    string SettingsJson()
    {
        bool on = !_s.Paused;
        return JsonSerializer.Serialize(new
        {
            blurChats = on && _s.BlurChats,
            previewOnly = _s.PreviewOnly,
            alwaysBlurMedia = on && _s.AlwaysBlurMedia,
            revealWithCtrl = _s.RevealWithCtrl,
            readWholeChat = _s.ReadWholeChat,
            showAuthors = _s.ShowAuthors,
            exemptSelf = _s.ExemptSelf,
            blurElsewhere = on && _s.BlurElsewhere,
            blurMessages = on && _s.BlurMessages,
            visibleMessages = _s.VisibleMessages,
            closeOnLeave = _s.CloseOnLeave,
            blurAmount = _s.BlurAmount,
            hideNames = on && _s.HideNames,
            panic = _panic, // panik, duraklatılmışken de çalışır
            unfocused = on && _s.BlurOnUnfocus && _unfocused,
        });
    }

    void ShowState(CdpBridge.State s)
    {
        bool connected = s == CdpBridge.State.Connected;
        (string text, string tip) = s switch
        {
            CdpBridge.State.Connected when _s.Paused => ("⏸ Duraklatıldı — sol tıkla sürdür", "WhatsApp Gizlilik — duraklatıldı"),
            CdpBridge.State.Connected => ("● Açık — WhatsApp korunuyor", "WhatsApp Gizlilik — açık"),
            CdpBridge.State.NotSetUp => ("○ WhatsApp bağlantısı kurulmamış", "WhatsApp Gizlilik — bağlantı kurulmamış"),
            CdpBridge.State.WhatsAppClosed => ("○ WhatsApp kapalı — açılınca bağlanır", "WhatsApp Gizlilik — WhatsApp kapalı"),
            _ => ("○ Bağlanıyor…", "WhatsApp Gizlilik — bağlanıyor"),
        };
        if (connected && _exposedBy != null && _panic)
            text = "🔒 Ekran gösteriliyor (" + _exposedBy + ") — WhatsApp gizli";
        else if (!_s.Paused && _problem != null)
        {
            text = (_problem == Lost ? "⚠ " : "⚠ Koruma eksik olabilir — ") + (_problem.Length > 60 ? _problem[..60] + "…" : _problem);
            tip = "WhatsApp Gizlilik — koruma eksik olabilir";
        }
        _miStatus.Text = text;
        _tray.Icon = _s.Paused ? _iconOff : _problem != null ? _iconWarn : connected ? _icon : _iconOff;
        _tray.Text = tip;
        _miPause.Text = _s.Paused ? "Korumayı sürdür" : "Korumayı duraklat";
    }

    void TogglePause()
    {
        _s.Paused = !_s.Paused;
        _s.Save();
        ApplyPreview();
        _bridge.Push(_s.Paused ? "Koruma duraklatıldı" : "Koruma açık");
        // Duraklatılmışken paylaşım başladıysa atlanmıştı: sürdürünce hemen gizle.
        if (_exposedBy != null) HideForExposure(_shares.Count > 0);
        ShowState(_bridge.Current);
    }

    void SetPanic(bool on, string? note = null)
    {
        _idlePanic = false;
        _exposePanic = false;
        _panic = on;
        _miPanic.Checked = on;
        _bridge.Push(note ?? (on ? "Panik modu açık" : "Panik modu kapalı"));
    }

    void Changed()
    {
        _s.Save();
        foreach (var r in _refreshers) r();
        ApplyPreview();
        _bridge.Push();
        ShowState(_bridge.Current);
    }

    void BuildMenu()
    {
        ToolStripMenuItem Toggle(string text, Func<bool> get, Action<bool> set)
        {
            var mi = new ToolStripMenuItem(text) { Checked = get() };
            mi.Click += (_, _) => { set(!get()); Changed(); };
            _refreshers.Add(() => mi.Checked = get());
            return mi;
        }

        ToolStripMenuItem Choice<T>(string text, (string name, T value)[] items, Func<T> get, Action<T> set)
        {
            var parent = new ToolStripMenuItem(text);
            foreach (var (name, value) in items)
            {
                var mi = new ToolStripMenuItem(name);
                mi.Click += (_, _) => { set(value); Changed(); };
                _refreshers.Add(() => mi.Checked = EqualityComparer<T>.Default.Equals(get(), value));
                parent.DropDownItems.Add(mi);
            }
            return parent;
        }

        static string Hint(string? key) => key == null ? "" : $"  ({key})";

        _miStatus = new ToolStripMenuItem("…") { Enabled = false };
        _miPause = new ToolStripMenuItem("Korumayı duraklat", null, (_, _) => TogglePause())
        { ShortcutKeyDisplayString = "sol tık", Font = new Font(_menu.Font, FontStyle.Bold) };
        _miPanic = new ToolStripMenuItem("Panik modu", null, (_, _) => SetPanic(!_panic)) { ShortcutKeyDisplayString = _keyPanic ?? "" };

        // Seviyeler doğrudan ana menüde: tek tıkla seç.
        var levelItems = new List<ToolStripItem>();
        foreach (var (name, lvl, hint) in new[]
        {
            ("Hafif", Level.Hafif, "yalnız mesaj önizlemeleri ve eski mesajlar"),
            ("Normal", Level.Normal, "liste, eski mesajlar ve tüm medya; odak dışında ve 5 dk boşta gizle"),
            ("Sıkı", Level.Siki, "son mesaj dışında her şey; yalnız Ctrl ile açılır, 1 dk boşta gizlenir"),
        })
        {
            var mi = new ToolStripMenuItem($"Seviye: {name}") { ToolTipText = hint };
            mi.Click += (_, _) => { ApplyLevel(_s, lvl); Changed(); _bridge.Push($"Seviye: {name}"); };
            _refreshers.Add(() => mi.Checked = LevelOf(_s) == lvl);
            levelItems.Add(mi);
        }

        var custom = new ToolStripMenuItem("Seviye: Özel (gelişmiş ayarlardan)") { Enabled = false, Checked = true };
        _refreshers.Add(() => custom.Visible = LevelOf(_s) == Level.Ozel);
        levelItems.Add(custom);

        var adv = new ToolStripMenuItem("Gelişmiş ayarlar");
        adv.DropDownItems.AddRange(new ToolStripItem[]
        {
            Toggle("Sohbet listesini gizle" + Hint(_keyChats), () => _s.BlurChats, v => _s.BlurChats = v),
            Toggle("Listede yalnız mesaj önizlemelerini gizle", () => _s.PreviewOnly, v => _s.PreviewOnly = v),
            Toggle("Eski mesajları gizle" + Hint(_keyMessages), () => _s.BlurMessages, v => _s.BlurMessages = v),
            Choice("Görünür son mesaj sayısı", new[] { ("1", 1), ("3", 3), ("5", 5), ("10", 10), ("20", 20) },
                () => _s.VisibleMessages, v => _s.VisibleMessages = v),
            Toggle("İmleç sohbetten çıkınca son mesajları da gizle", () => _s.CloseOnLeave, v => _s.CloseOnLeave = v),
            Toggle("Kendime mesaj sohbetini hiç bulanıklaştırma", () => _s.ExemptSelf, v => _s.ExemptSelf = v),
            Toggle("Medya penceresi, yıldızlılar, arama ve bilgi panelini gizle", () => _s.BlurElsewhere, v => _s.BlurElsewhere = v),
            Toggle("Bulanık mesajlarda gönderen adını göster", () => _s.ShowAuthors, v => _s.ShowAuthors = v),
            Toggle("Fotoğraf, video, GIF, çıkartma ve belgeleri her zaman gizle", () => _s.AlwaysBlurMedia, v => _s.AlwaysBlurMedia = v),
            Toggle("Sohbet başlığını (isim/foto) gizle", () => _s.HideNames, v => _s.HideNames = v),
            new ToolStripSeparator(),
            Toggle("Okuma modu: fare sohbetteyken tüm mesajları aç", () => _s.ReadWholeChat, v => _s.ReadWholeChat = v),
            Toggle("Yalnız Ctrl basılıyken üzerine gelince aç", () => _s.RevealWithCtrl, v => _s.RevealWithCtrl = v),
            Toggle("WhatsApp arkadayken yazı, isim ve fotoğrafları gizle", () => _s.BlurOnUnfocus, v => _s.BlurOnUnfocus = v),
            Choice("Boşta kalınca panik modu", new[] { ("Kapalı", 0), ("1 dk", 1), ("3 dk", 3), ("5 dk", 5), ("10 dk", 10) },
                () => _s.IdleMinutes, v => _s.IdleMinutes = v),
            Toggle("Ekran paylaşılırken gizle (Meet, Teams, Zoom, Discord, OBS…)", () => _s.AutoPanicShare, v => _s.AutoPanicShare = v),
            Toggle("Alt+Tab ve görev çubuğu önizlemesinde içeriği gizle", () => _s.HidePreview, v => _s.HidePreview = v),
            Toggle("Projektör / tanınmayan ekran bağlanınca gizle", () => _s.AutoPanicDisplay, v => _s.AutoPanicDisplay = v),
            new ToolStripMenuItem("Şu an bağlı ekranları tanıdık say", null, (_, _) =>
            {
                _s.KnownMonitors = ShareDetector.ActiveMonitors().ToList(); _s.Save(); CheckExposure();
                _tray.ShowBalloonTip(4000, "WhatsApp Gizlilik", $"{_s.KnownMonitors.Count} ekran tanıdık sayıldı.", ToolTipIcon.Info);
            }),
            Choice("Bulanıklık gücü", new[] { ("Az", 6), ("Orta", 10), ("Çok", 16), ("En çok", 24) },
                () => _s.BlurAmount, v => _s.BlurAmount = v),
            new ToolStripSeparator(),
            Toggle("Windows açılınca başlat", () => WhatsAppHost.StartWithWindows, v => WhatsAppHost.StartWithWindows = v),
            new ToolStripMenuItem("WhatsApp'ı yeniden başlat", null, async (_, _) => await WhatsAppHost.RestartAsync()),
            new ToolStripMenuItem("WhatsApp bağlantısını kur / onar", null, async (_, _) => await SetUpAsync(confirm: true)),
            new ToolStripSeparator(),
            new ToolStripMenuItem("Kaldır…", null, async (_, _) => await UninstallAsync()),
        });

        _menu.Items.Add(_miStatus);
        _menu.Items.Add(new ToolStripSeparator());
        _menu.Items.Add(_miPause);
        _menu.Items.Add(_miPanic);
        _menu.Items.Add(new ToolStripSeparator());
        _menu.Items.AddRange(levelItems.ToArray());
        _menu.Items.Add(adv);
        _menu.Items.Add(new ToolStripSeparator());
        _menu.Items.Add(new ToolStripMenuItem("WhatsApp'ı aç", null, (_, _) => WhatsAppHost.Launch()));
        _menu.Items.Add(new ToolStripMenuItem("Çıkış", null, (_, _) => Close()));

        _menu.Opening += (_, _) => { foreach (var r in _refreshers) r(); };
        foreach (var r in _refreshers) r();
    }

    async Task SetUpAsync(bool confirm)
    {
        try
        {
            if (confirm && MessageBox.Show(
                    "WhatsApp'a yalnız bu bilgisayardan erişilebilen bir hata ayıklama portu " +
                    $"(127.0.0.1:{WhatsAppHost.Port}) açtırılacak. WhatsApp açıkken bu bilgisayardaki başka bir program da " +
                    "bu porttan WhatsApp oturumunu okuyabilir.\n\nBir kez yönetici onayı (UAC) istenecek ve WhatsApp yeniden başlatılacak. Devam edilsin mi?",
                    "WhatsApp Gizlilik", MessageBoxButtons.YesNo, MessageBoxIcon.Warning) != DialogResult.Yes)
                return;

            if (!WhatsAppHost.IsSetUp() && !await Task.Run(WhatsAppHost.SetUp))
            {
                MessageBox.Show("Bağlantı kurulamadı: yönetici onayı verilmedi.\nSonra tepsi menüsünden " +
                    "Gelişmiş ayarlar → \"WhatsApp bağlantısını kur / onar\" ile tekrar deneyebilirsin.",
                    "WhatsApp Gizlilik", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            await WhatsAppHost.RestartAsync();
        }
        catch (Exception ex)
        {
            MessageBox.Show("Beklenmeyen hata: " + ex.Message, "WhatsApp Gizlilik", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        finally
        {
            ShowState(_bridge.Current);
        }
    }

    async Task UninstallAsync()
    {
        if (MessageBox.Show("WhatsApp Gizlilik kaldırılsın mı?\n\nWhatsApp bağlantısı, otomatik başlatma, Başlat menüsü kısayolu, " +
                "ayarların ve kurulum klasörü silinir; WhatsApp yeniden başlatılır. Yönetici onayı istenecek.",
                "WhatsApp Gizlilik — Kaldır", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes)
            return;

        if (WhatsAppHost.HasPolicy() && !await Task.Run(WhatsAppHost.Remove))
        {
            MessageBox.Show("Yönetici onayı verilmediği için WhatsApp bağlantısı kaldırılamadı. Kaldırma iptal edildi.",
                "WhatsApp Gizlilik", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }
        _panic = false; _s.Paused = true; // sayfada bulanıklık bırakma
        try { await _bridge.Push(); } catch { }
        if (WhatsAppHost.IsRunning()) await WhatsAppHost.RestartAsync();
        Installer.Uninstall(); // en son: silme sayacı bu süreç kapanırken işler
        Close();
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        _keyPanic = Register(HK_PANIC, Keys.H);
        _keyChats = Register(HK_CHATS, Keys.B);
        _keyMessages = Register(HK_MESSAGES, Keys.M);
    }

    /// Ctrl+Alt+harf başka uygulamadaysa Ctrl+Alt+Shift+harf. Çalışan tuşun adını, ikisi de doluysa null döndürür.
    string? Register(int id, Keys key)
    {
        const uint mods = MOD_CONTROL | MOD_ALT | MOD_NOREPEAT;
        if (RegisterHotKey(Handle, id, mods, (uint)key)) return $"Ctrl+Alt+{key}";
        bool ok = RegisterHotKey(Handle, id, mods | MOD_SHIFT, (uint)key);
        Log.Info($"KISAYOL: Ctrl+Alt+{key} başka bir uygulamada, " + (ok ? $"yerine Ctrl+Alt+Shift+{key}" : "yedeği de dolu"));
        return ok ? $"Ctrl+Alt+Shift+{key}" : null;
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_HOTKEY)
        {
            switch ((int)m.WParam)
            {
                // Boşta paniği sürerken basılan tuş "gizle" demektir: açma, elle panikte kal.
                case HK_PANIC: SetPanic(_idlePanic || !_panic); break;
                case HK_CHATS:
                    _s.BlurChats = !_s.BlurChats; Changed();
                    _bridge.Push(_s.BlurChats ? "Sohbet listesi gizli" : "Sohbet listesi açık");
                    break;
                case HK_MESSAGES:
                    _s.BlurMessages = !_s.BlurMessages; Changed();
                    _bridge.Push(_s.BlurMessages ? "Eski mesajlar gizli" : "Eski mesajlar açık");
                    break;
            }
            return;
        }
        base.WndProc(ref m);
    }

    // Closing değil Closed: iptal edilen bir Windows kapatmasında uygulama çalışmaya devam eder.
    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        UnregisterHotKey(Handle, HK_PANIC);
        UnregisterHotKey(Handle, HK_CHATS);
        UnregisterHotKey(Handle, HK_MESSAGES);
        _focusTimer.Stop();
        _healthTimer.Stop();
        Microsoft.Win32.SystemEvents.DisplaySettingsChanged -= OnDisplayChanged;
        Microsoft.Win32.SystemEvents.SessionSwitch -= OnSessionSwitch;
        Microsoft.Win32.SystemEvents.PowerModeChanged -= OnPowerMode;
        WhatsAppHost.HidePreview(false);
        if (_hookFg != IntPtr.Zero) UnhookWinEvent(_hookFg);
        if (_hookMin != IntPtr.Zero) UnhookWinEvent(_hookMin);
        // Çıkarken WhatsApp'ta panik/odak katmanı bırakma.
        _panic = false; _unfocused = false;
        try { Task.Run(() => _bridge.Push()).Wait(700); } catch { }
        _tray.Visible = false;
        base.OnFormClosed(e);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _bridge.Dispose();
            _tray.Dispose();
            _menu.Dispose();
            _focusTimer.Dispose();
            _healthTimer.Dispose();
        }
        base.Dispose(disposing);
    }
}
