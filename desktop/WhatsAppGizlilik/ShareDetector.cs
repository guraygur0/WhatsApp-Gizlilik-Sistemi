using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace WhatsAppGizlilik;

/// <summary>
/// Ekranın başkalarına gösterildiğini sezer:
///  • ekran paylaşımı: paylaşan uygulamanın kendi "paylaşılıyor" çubuğu/penceresi açık mı
///    (Chrome/Edge/Brave/Opera/Firefox'ta Meet, Teams web, Discord web…; Zoom; Teams uygulaması)
///  • projektör / yeni ekran: daha önce hiç görülmemiş bir monitör etkin mi (çoğaltma kipi dahil).
/// Yalnız pencere başlıklarına ve monitör kimliklerine bakar; hiçbir şey kaydedilmez, ağa gitmez.
/// </summary>
public static class ShareDetector
{
    delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hWnd, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hWnd, int idx);
    const int GWL_EXSTYLE = -20, WS_EX_TOPMOST = 0x8, WS_EX_TOOLWINDOW = 0x80;
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct DISPLAY_DEVICE
    {
        public int cb;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceString;
        public int StateFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceID;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceKey;
    }
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern bool EnumDisplayDevices(string? device, uint i, ref DISPLAY_DEVICE dd, uint flags);
    const int DD_ATTACHED_TO_DESKTOP = 0x1, DD_MONITOR_ACTIVE = 0x1;
    const uint EDD_GET_DEVICE_INTERFACE_NAME = 0x1;

    static readonly string[] Browsers = { "chrome", "msedge", "brave", "opera", "vivaldi", "firefox", "arc", "browser" /* Yandex */, "comet", "chromium" };

    /// Tek bir pencerenin "ekran paylaşılıyor" göstergesi olup olmadığı. Saf işlev: test edilebilir.
    public static string? Classify(string process, string cls, string title, int height, int exStyle = 0)
    {
        var p = process.ToLowerInvariant();
        var t = title.ToLowerInvariant();
        var c = cls.ToLowerInvariant();
        if (t.Length == 0) return null;

        // Chromium tabanlı tarayıcılar: "meet.google.com is sharing your screen." / "… ekranınızı paylaşıyor."
        // Yalnız ince çubuk pencere; aynı sözcüğü taşıyan sekme başlıkları (büyük pencere) sayılmaz.
        if (Browsers.Contains(p) && height > 0 && height < 160 &&
            (t.Contains("is sharing") || t.Contains("sharing your screen") || t.Contains("paylaşıyor") || t.Contains("paylaşılıyor")))
            return p + " ekran paylaşımı";

        // Dilden bağımsız: Chromium paylaşım çubuğu her zaman üstte duran, başlıklı küçük bir araç penceresidir
        // (ölçüldü: 357x63, WS_EX_TOPMOST|WS_EX_TOOLWINDOW). Pencere içinde pencere (PiP) videosu hariç.
        if (Browsers.Contains(p) && c == "chrome_widgetwin_1" && height > 0 && height < 120 &&
            (exStyle & 0x88) == 0x88 && !t.Contains("picture") && !t.Contains("pencere içinde"))
            return p + " ekran paylaşımı";

        // Firefox: ayrı "Sharing Indicator" / "Paylaşım göstergesi" penceresi.
        if (p == "firefox" && (t.Contains("sharing indicator") || t.Contains("paylaşım göstergesi")))
            return "firefox ekran paylaşımı";

        // Zoom: paylaşım sırasında beliren yüzen araç çubuğu / paylaşım çerçevesi.
        if (p == "zoom" && !t.Contains("video layout") && (c.Contains("share") || c.Contains("floattoolbar") || t.Contains("share toolbar") || t.Contains("paylaşım")))
            return "zoom ekran paylaşımı";

        // Microsoft Teams (yeni ve klasik): "Sharing control bar" / "Paylaşım denetim çubuğu".
        if ((p == "ms-teams" || p == "teams") &&
            (t.Contains("sharing control") || t.Contains("sharing toolbar") || t.Contains("paylaşım denetim") || t.Contains("paylaşım çubu")))
            return "teams ekran paylaşımı";

        return null;
    }

    /// Monitörün modeli ("DISPLAY#GSM5B08"). Kimliğin kalanı takılan porta ve sürücüye göre değişir;
    /// onunla karşılaştırmak kendi ekranını "yabancı" gösterebilir.
    public static string Model(string id)
    {
        var a = id.Split('#');
        return a.Length >= 2 ? a[0] + "#" + a[1] : id;
    }

    /// Tanıdık olmayan bir ekran bağlı mı?
    public static bool HasUnknownMonitor(IEnumerable<string> active, IEnumerable<string> known)
    {
        var mine = known.ToList();
        var k = mine.GroupBy(Model, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.Count(), StringComparer.OrdinalIgnoreCase);
        // Modelini bildirmeyen ekranlar birbirinden ayırt edilemez: yalnız aynı porttaki aynı ekran tanıdıktır.
        // Tanıdık modelden fazladan bir tane daha varsa o da yabancıdır.
        return active.GroupBy(Model, StringComparer.OrdinalIgnoreCase).Any(g => g.Key.Contains("Default_Monitor", StringComparison.OrdinalIgnoreCase)
            ? g.Any(m => !mine.Contains(m, StringComparer.OrdinalIgnoreCase))
            : g.Count() > k.GetValueOrDefault(g.Key));
    }

    /// Şu an ekran paylaşılıyorsa nedeni, değilse null.
    public static string? ActiveShare() => ActiveShares().FirstOrDefault();

    /// Açık bütün "ekran paylaşılıyor" göstergeleri.
    public static List<string> ActiveShares()
    {
        var found = new List<string>();
        var sb = new StringBuilder(256);
        var cb = new StringBuilder(128);
        int self = Environment.ProcessId;
        EnumWindows((h, _) =>
        {
            if (!IsWindowVisible(h)) return true;
            sb.Clear();
            if (GetWindowText(h, sb, sb.Capacity) == 0) return true;
            var title = sb.ToString();
            var tl = title.ToLowerInvariant();
            // Ucuz ön eleme: süreç adını yalnız aday pencerelerde sor.
            int ex = GetWindowLong(h, GWL_EXSTYLE);
            bool toolTop = (ex & (WS_EX_TOPMOST | WS_EX_TOOLWINDOW)) == (WS_EX_TOPMOST | WS_EX_TOOLWINDOW);
            if (!toolTop && !(tl.Contains("shar") || tl.Contains("paylaş") || tl.Contains("indicator") || tl.Contains("gösterge") || tl.Contains("zoom")))
            {
                cb.Clear(); GetClassName(h, cb, cb.Capacity);
                var c0 = cb.ToString();
                if (!(c0.Contains("Share", StringComparison.OrdinalIgnoreCase) || c0.Contains("FloatToolbar", StringComparison.OrdinalIgnoreCase)))
                    return true;
            }
            GetWindowThreadProcessId(h, out uint pid);
            if (pid == self) return true;
            string proc;
            try { using var pr = Process.GetProcessById((int)pid); proc = pr.ProcessName; } catch { return true; }
            cb.Clear(); GetClassName(h, cb, cb.Capacity);
            GetWindowRect(h, out var r);
            if (Classify(proc, cb.ToString(), title, r.B - r.T, ex) is { } share && !found.Contains(share)) found.Add(share);
            return true;
        }, IntPtr.Zero);
        return found;
    }

    /// Etkin monitörlerin kalıcı kimlikleri (çoğaltma kipindeki ikinci ekran da ayrı sayılır).
    public static HashSet<string> ActiveMonitors()
    {
        var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var ad = new DISPLAY_DEVICE { cb = Marshal.SizeOf<DISPLAY_DEVICE>() };
        for (uint i = 0; EnumDisplayDevices(null, i, ref ad, 0); i++, ad.cb = Marshal.SizeOf<DISPLAY_DEVICE>())
        {
            if ((ad.StateFlags & DD_ATTACHED_TO_DESKTOP) == 0) continue;
            var mon = new DISPLAY_DEVICE { cb = Marshal.SizeOf<DISPLAY_DEVICE>() };
            for (uint j = 0; EnumDisplayDevices(ad.DeviceName, j, ref mon, EDD_GET_DEVICE_INTERFACE_NAME); j++, mon.cb = Marshal.SizeOf<DISPLAY_DEVICE>())
            {
                if ((mon.StateFlags & DD_MONITOR_ACTIVE) == 0) continue;
                set.Add(string.IsNullOrEmpty(mon.DeviceID) ? ad.DeviceName + "/" + mon.DeviceName : MonitorKey(mon.DeviceID));
            }
        }
        return set;
    }

    /// Sınıflandırıcının bilinen durumlarla sınaması (--diag). Başarısız olanları döndürür.
    public static List<string> SelfTest()
    {
        var cases = new (string p, string c, string t, int h, bool want)[]
        {
            ("chrome", "Chrome_WidgetWin_1", "meet.google.com is sharing your screen.", 48, true),
            ("msedge", "Chrome_WidgetWin_1", "teams.microsoft.com ekranınızı paylaşıyor.", 52, true),
            ("chrome", "Chrome_WidgetWin_1", "Ekranını paylaşıyor - YouTube - Google Chrome", 900, false), // sekme başlığı
            ("chrome", "Chrome_WidgetWin_1", "WhatsApp - Google Chrome", 900, false),
            ("firefox", "MozillaDialogClass", "Firefox — Sharing Indicator", 40, true),
            ("zoom", "ZPFloatToolbarClass", "", 60, false),        // başlıksız: sayılmaz
            ("zoom", "ZPFloatToolbarClass", "Zoom", 60, true),
            ("zoom", "ZPFloatToolbarClass", "Video layouts", 60, false),
            ("browser", "Chrome_WidgetWin_1", "meet.google.com ekranınızı paylaşıyor.", 52, true), // Yandex
            ("zoom", "ConfMultiTabContentWndClass", "Zoom Meeting", 700, false),
            ("ms-teams", "TeamsWebView", "Sharing control bar | Microsoft Teams", 70, true),
            ("ms-teams", "TeamsWebView", "Sohbet | Microsoft Teams", 800, false),
            ("explorer", "CabinetWClass", "Paylaşılıyor", 600, false),
        };
        var exCases = new (string p, string c, string t, int h, int ex, bool want)[]
        {
            ("chrome", "Chrome_WidgetWin_1", "file:/// başka-dilde çubuk.", 63, 0x200088, true), // ölçülen çubuk, yabancı dil
            ("chrome", "Chrome_WidgetWin_1", "Picture in picture", 100, 0x200088, false),
            ("chrome", "Chrome_WidgetWin_1", "Sekme - Google Chrome", 1081, 0x200100, false),
            ("chrome", "Chrome_WidgetWin_1", "Küçük pencere", 63, 0x200100, false),           // üstte değil
        };
        var fails = new List<string>();
        if (CaptureRecords.SharerName("C:#Users#x#AppData#Local#Discord#app-1.0#Discord.exe") != "Discord") fails.Add("Discord kaydı tanınmadı");
        if (CaptureRecords.SharerName("C:#Windows#System32#svchost.exe") != null) fails.Add("Windows bileşeni paylaşım sayıldı");
        if (!CaptureRecords.IsOpen(5L, 0L) || CaptureRecords.IsOpen(5L, 9L) || CaptureRecords.IsOpen(null, null)) fails.Add("yakalama kaydı yanlış yorumlandı");
        var mine = new[] { "DISPLAY#ABC1234#5&1a2b3c4d&0&UID100" };
        if (HasUnknownMonitor(new[] { "DISPLAY#ABC1234#4&99&0&UID1" }, mine)) fails.Add("aynı ekran başka portta yabancı sayıldı");
        if (!HasUnknownMonitor(new[] { mine[0], "DISPLAY#EPS1234#5&1&0&UID2" }, mine)) fails.Add("projektör tanınmadı");
        if (!HasUnknownMonitor(new[] { mine[0], "DISPLAY#ABC1234#6&7&0&UID9" }, mine)) fails.Add("aynı modelden ikinci ekran tanıdık sayıldı");
        if (!HasUnknownMonitor(new[] { "DISPLAY#Default_Monitor#2" }, new[] { "DISPLAY#Default_Monitor#1" })) fails.Add("modelsiz ekran tanıdık sayıldı");
        if (CaptureRecords.PackagedSharer("MSTeams_8wekyb3d8bbwe") != "ms-teams" || CaptureRecords.PackagedSharer("Microsoft.ScreenSketch_8wekyb3d8bbwe") != null) fails.Add("mağaza uygulaması yanlış tanındı");
        fails.AddRange(cases.Select(x => (x.p, x.c, x.t, x.h, ex: 0, x.want)).Concat(exCases)
                    .Where(x => (Classify(x.p, x.c, x.t, x.h, x.ex) != null) != x.want)
                    .Select(x => $"{x.p}/{x.c}/\"{x.t}\" beklenen={x.want}"));
        return fails;
    }

    /// "\\?\DISPLAY#GSM5B08#5&1a2b&0&UID4352#{guid}" → "DISPLAY#GSM5B08#5&1a2b&0&UID4352": aynı monitör hep aynı anahtar.
    static string MonitorKey(string id)
    {
        var s = id.StartsWith(@"\\?\") ? id[4..] : id;
        int g = s.LastIndexOf("#{", StringComparison.Ordinal);
        return g > 0 ? s[..g] : s;
    }
}
