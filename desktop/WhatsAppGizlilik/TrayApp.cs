using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace WhatsAppGizlilik;

/// <summary>
/// Görünmez pencere: tepsi simgesi, menü, genel kısayollar ve odak izleme.
/// Asıl arayüz resmi WhatsApp uygulamasının kendisidir.
/// </summary>
public sealed class TrayApp : Form
{
    const int HK_PANIC = 1, HK_CHATS = 2, HK_MESSAGES = 3;
    const uint MOD_ALT = 0x1, MOD_CONTROL = 0x2, MOD_NOREPEAT = 0x4000;
    const int WM_HOTKEY = 0x0312;

    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr hWnd, int id, uint mods, uint vk);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr hWnd, int id);
    [StructLayout(LayoutKind.Sequential)] struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);

    /// Sistem genelinde son klavye/fare girdisinden bu yana geçen süre.
    static TimeSpan IdleTime()
    {
        var li = new LASTINPUTINFO { cbSize = (uint)Marshal.SizeOf<LASTINPUTINFO>() };
        if (!GetLastInputInfo(ref li)) return TimeSpan.Zero;
        return TimeSpan.FromMilliseconds(unchecked((uint)Environment.TickCount - li.dwTime));
    }

    readonly AppSettings _s = AppSettings.Load();
    readonly NotifyIcon _tray = new();
    readonly ContextMenuStrip _menu = new();
    readonly System.Windows.Forms.Timer _focusTimer = new() { Interval = 250 };
    readonly CdpBridge _bridge;
    readonly Icon _icon, _iconOff;
    bool _panic, _unfocused;

    ToolStripMenuItem _miStatus = null!, _miSetup = null!, _miChats = null!, _miMessages = null!, _miPanic = null!;

    public TrayApp()
    {
        ShowInTaskbar = false;
        FormBorderStyle = FormBorderStyle.None;
        Opacity = 0;
        Size = new Size(1, 1);
        StartPosition = FormStartPosition.Manual;
        Location = new Point(-32000, -32000);
        CreateHandle(); // görünmez kalsa da kısayollar ve BeginInvoke için tutamaç gerekir

        _icon = LoadIcon();
        _iconOff = Grayscale(_icon);
        BuildMenu();
        _tray.Icon = _iconOff;
        _tray.Text = "WhatsApp Gizlilik";
        _tray.ContextMenuStrip = _menu;
        _tray.Visible = true;
        _tray.MouseClick += (_, e) => { if (e.Button == MouseButtons.Left) WhatsAppHost.Launch(); };

        _bridge = new CdpBridge(LoadScript(), SettingsJson);
        _bridge.StateChanged += s => BeginInvoke(() => ShowState(s));
        _bridge.Start();
        ShowState(_bridge.Current);

        _focusTimer.Tick += (_, _) =>
        {
            // Boşta kalınca panik: geri dönünce Ctrl+Alt+H ya da menüyle açılır.
            if (_s.IdleMinutes > 0 && !_panic && IdleTime() >= TimeSpan.FromMinutes(_s.IdleMinutes))
                _miPanic.Checked = true;

            bool unf = !WhatsAppHost.IsForeground();
            if (unf == _unfocused) return;
            _unfocused = unf;
            if (_s.BlurOnUnfocus) _bridge.Push();
        };
        _focusTimer.Start();

        if (!WhatsAppHost.IsSetUp())
            BeginInvoke(() => _tray.ShowBalloonTip(6000, "WhatsApp Gizlilik",
                "Kurulum gerekli: tepsi simgesine sağ tıklayıp \"Kurulumu yap\" seç.", ToolTipIcon.Info));
    }

    protected override void SetVisibleCore(bool value) => base.SetVisibleCore(false);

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

    string SettingsJson() => JsonSerializer.Serialize(new
    {
        blurChats = _s.BlurChats,
        previewOnly = _s.PreviewOnly,
        alwaysBlurMedia = _s.AlwaysBlurMedia,
        revealWithCtrl = _s.RevealWithCtrl,
        blurMessages = _s.BlurMessages,
        visibleMessages = _s.VisibleMessages,
        blurAmount = _s.BlurAmount,
        hideNames = _s.HideNames,
        panic = _panic,
        unfocused = _s.BlurOnUnfocus && _unfocused,
    });

    void ShowState(CdpBridge.State s)
    {
        (string text, string tip) = s switch
        {
            CdpBridge.State.Connected => ("● Bağlı — WhatsApp korunuyor", "WhatsApp Gizlilik — bağlı"),
            CdpBridge.State.NotSetUp => ("○ Kurulum gerekli", "WhatsApp Gizlilik — kurulum gerekli"),
            CdpBridge.State.WhatsAppClosed => ("○ WhatsApp kapalı", "WhatsApp Gizlilik — WhatsApp kapalı"),
            _ => ("○ Bekleniyor (WhatsApp'ı yeniden başlat)", "WhatsApp Gizlilik — bekleniyor"),
        };
        _miStatus.Text = text;
        _tray.Icon = s == CdpBridge.State.Connected ? _icon : _iconOff;
        _tray.Text = tip;
        _miSetup.Text = WhatsAppHost.IsSetUp() ? "Kurulumu kaldır" : "Kurulumu yap";
    }

    void BuildMenu()
    {
        ToolStripMenuItem Toggle(string text, Func<bool> get, Action<bool> set, string? keys = null)
        {
            var mi = new ToolStripMenuItem(text) { CheckOnClick = true, Checked = get(), ShortcutKeyDisplayString = keys };
            mi.CheckedChanged += (_, _) => { set(mi.Checked); _s.Save(); _bridge.Push(); };
            return mi;
        }

        _miStatus = new ToolStripMenuItem("…") { Enabled = false };
        _miSetup = new ToolStripMenuItem("Kurulumu yap", null, async (_, _) => await ToggleSetupAsync());

        _miPanic = new ToolStripMenuItem("Panik modu (her şeyi gizle)") { CheckOnClick = true, ShortcutKeyDisplayString = "Ctrl+Alt+H" };
        _miPanic.CheckedChanged += (_, _) => { _panic = _miPanic.Checked; _bridge.Push(_panic ? "Panik modu açık" : "Panik modu kapalı"); };

        _miChats = Toggle("Sohbet listesini gizle", () => _s.BlurChats, v => _s.BlurChats = v, "Ctrl+Alt+B");
        _miMessages = Toggle("Eski mesajları gizle", () => _s.BlurMessages, v => _s.BlurMessages = v, "Ctrl+Alt+M");
        var preview = Toggle("Listede yalnız mesaj önizlemelerini gizle", () => _s.PreviewOnly, v => _s.PreviewOnly = v);
        var media = Toggle("Fotoğraf ve videoları her zaman gizle", () => _s.AlwaysBlurMedia, v => _s.AlwaysBlurMedia = v);
        var ctrl = Toggle("Yalnız Ctrl basılıyken üzerine gelince aç", () => _s.RevealWithCtrl, v => _s.RevealWithCtrl = v);
        var names = Toggle("Sohbet başlığını (isim/foto) gizle", () => _s.HideNames, v => _s.HideNames = v);
        var unfocus = Toggle("WhatsApp odakta değilken tümünü gizle", () => _s.BlurOnUnfocus, v => _s.BlurOnUnfocus = v);

        var visible = new ToolStripMenuItem("Görünür son mesaj sayısı");
        foreach (var n in new[] { 1, 3, 5, 10, 20 })
            visible.DropDownItems.Add(Radio(visible, n.ToString(), n, () => _s.VisibleMessages, v => _s.VisibleMessages = v));

        var strength = new ToolStripMenuItem("Bulanıklık gücü");
        foreach (var (name, px) in new[] { ("Hafif", 6), ("Orta", 10), ("Güçlü", 16), ("Çok güçlü", 24) })
            strength.DropDownItems.Add(Radio(strength, name, px, () => _s.BlurAmount, v => _s.BlurAmount = v));

        var idle = new ToolStripMenuItem("Boşta kalınca panik modu");
        foreach (var (name, min) in new[] { ("Kapalı", 0), ("1 dk", 1), ("3 dk", 3), ("5 dk", 5), ("10 dk", 10) })
            idle.DropDownItems.Add(Radio(idle, name, min, () => _s.IdleMinutes, v => _s.IdleMinutes = v));

        var autostart = new ToolStripMenuItem("Windows ile başlat") { CheckOnClick = true, Checked = WhatsAppHost.StartWithWindows };
        autostart.CheckedChanged += (_, _) => WhatsAppHost.StartWithWindows = autostart.Checked;

        _menu.Items.AddRange(new ToolStripItem[]
        {
            _miStatus,
            new ToolStripMenuItem("WhatsApp'ı aç", null, (_, _) => WhatsAppHost.Launch()) { Font = new Font(_menu.Font, FontStyle.Bold) },
            new ToolStripSeparator(),
            _miPanic, _miChats, preview, _miMessages, visible, media, names,
            new ToolStripSeparator(),
            strength, ctrl, unfocus, idle,
            new ToolStripSeparator(),
            autostart,
            new ToolStripSeparator(),
            _miSetup,
            new ToolStripMenuItem("WhatsApp'ı yeniden başlat", null, async (_, _) => await WhatsAppHost.RestartAsync()),
            new ToolStripMenuItem("Çıkış", null, (_, _) => Close()),
        });
    }

    ToolStripMenuItem Radio(ToolStripMenuItem parent, string text, int value, Func<int> get, Action<int> set)
    {
        var mi = new ToolStripMenuItem(text) { Checked = get() == value };
        mi.Click += (_, _) =>
        {
            set(value);
            foreach (ToolStripMenuItem s in parent.DropDownItems) s.Checked = s == mi;
            _s.Save();
            _bridge.Push();
        };
        return mi;
    }

    async Task ToggleSetupAsync()
    {
        try
        {
            if (WhatsAppHost.IsSetUp())
            {
                if (!await Task.Run(WhatsAppHost.Remove))
                {
                    MessageBox.Show("Kurulum kaldırılamadı (yönetici onayı verilmedi).", "WhatsApp Gizlilik",
                        MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    return;
                }
                if (MessageBox.Show("Kurulum kaldırıldı. Hata ayıklama portunun kapanması için WhatsApp yeniden başlatılsın mı?",
                        "WhatsApp Gizlilik", MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes)
                    await WhatsAppHost.RestartAsync();
            }
            else
            {
                var r = MessageBox.Show(
                    "WhatsApp Gizlilik, resmi WhatsApp uygulamasına bağlanmak için ona yalnız bu bilgisayardan " +
                    $"(127.0.0.1:{WhatsAppHost.Port}) erişilebilen bir hata ayıklama portu açtırır.\n\n" +
                    "Bilmen gereken: WhatsApp açıkken bu bilgisayarda çalışan başka bir program da bu porta " +
                    "bağlanıp WhatsApp oturumunu okuyabilir. İstediğin an \"Kurulumu kaldır\" ile geri alınır.\n\n" +
                    "Ayar Windows'un politika anahtarına yazıldığı için bir kez yönetici onayı (UAC) istenecek.\n\n" +
                    "Kurulum yapılsın ve WhatsApp yeniden başlatılsın mı?",
                    "WhatsApp Gizlilik — Kurulum", MessageBoxButtons.YesNo, MessageBoxIcon.Warning);
                if (r != DialogResult.Yes) return;
                if (!await Task.Run(WhatsAppHost.SetUp))
                {
                    MessageBox.Show("Kurulum yapılamadı: yönetici onayı verilmedi ya da kayıt defterine yazılamadı.",
                        "WhatsApp Gizlilik", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    return;
                }
                await WhatsAppHost.RestartAsync();
                _tray.ShowBalloonTip(5000, "WhatsApp Gizlilik", "Kurulum tamam. WhatsApp açılınca bağlanacak.", ToolTipIcon.Info);
            }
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

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        const uint mods = MOD_CONTROL | MOD_ALT | MOD_NOREPEAT;
        RegisterHotKey(Handle, HK_PANIC, mods, (uint)Keys.H);
        RegisterHotKey(Handle, HK_CHATS, mods, (uint)Keys.B);
        RegisterHotKey(Handle, HK_MESSAGES, mods, (uint)Keys.M);
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_HOTKEY)
        {
            switch ((int)m.WParam)
            {
                case HK_PANIC: _miPanic.Checked = !_miPanic.Checked; break;
                case HK_CHATS:
                    _miChats.Checked = !_miChats.Checked;
                    _bridge.Push(_s.BlurChats ? "Sohbet listesi gizli" : "Sohbet listesi açık");
                    break;
                case HK_MESSAGES:
                    _miMessages.Checked = !_miMessages.Checked;
                    _bridge.Push(_s.BlurMessages ? "Eski mesajlar gizli" : "Eski mesajlar açık");
                    break;
            }
            return;
        }
        base.WndProc(ref m);
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        UnregisterHotKey(Handle, HK_PANIC);
        UnregisterHotKey(Handle, HK_CHATS);
        UnregisterHotKey(Handle, HK_MESSAGES);
        _focusTimer.Stop();
        // Çıkarken WhatsApp'ta blur bırakma: panik/odak katmanını kaldır.
        _panic = false; _unfocused = false;
        try { Task.Run(() => _bridge.Push()).Wait(700); } catch { }
        _tray.Visible = false;
        base.OnFormClosing(e);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _bridge.Dispose();
            _tray.Dispose();
            _menu.Dispose();
            _focusTimer.Dispose();
        }
        base.Dispose(disposing);
    }
}
