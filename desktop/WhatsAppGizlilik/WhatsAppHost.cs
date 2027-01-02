using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace WhatsAppGizlilik;

/// <summary>
/// Microsoft Store'daki resmi WhatsApp Desktop ile ilgili işler.
/// Uygulama WebView2 içinde web.whatsapp.com çalıştırır. WebView2'nin uygulama-başına
/// "AdditionalBrowserArguments" politikasıyla yalnız WhatsApp.Root.exe için
/// 127.0.0.1'e bağlı bir hata ayıklama portu açılır.
/// </summary>
static class WhatsAppHost
{
    public const int Port = 9342;
    public const string ExeName = "WhatsApp.Root.exe";
    const string ProcName = "WhatsApp.Root";
    const string Aumid = "5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App";
    const string PolicyKey = @"Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments";
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    const string RunName = "WhatsAppGizlilik";
    static string Args => $"--remote-debugging-port={Port} --remote-debugging-address=127.0.0.1";

    /// Politika değeri (ne yazıyor olursa olsun) duruyor mu? Kaldırırken buna bakılır.
    public static bool HasPolicy()
    {
        using var k = Registry.CurrentUser.OpenSubKey(PolicyKey);
        return k?.GetValue(ExeName) != null;
    }

    public static bool IsSetUp()
    {
        using var k = Registry.CurrentUser.OpenSubKey(PolicyKey);
        // Port başka bir adrese ya da web sitelerine açılmışsa kurulu sayma: "kur / onar" düzeltsin.
        return k?.GetValue(ExeName) is string v && v.Contains($"--remote-debugging-port={Port}") &&
            v.Contains("--remote-debugging-address=127.0.0.1") && !v.Contains("remote-allow-origins");
    }

    // HKCU\Software\Policies yalnız yönetici izniyle yazılabilir. reg.exe yönetici onayıyla (UAC)
    // çalıştırılır; hedef HKEY_USERS\<SID> verilir ki başka bir yönetici hesabıyla onaylansa da
    // anahtar bu kullanıcıya yazılsın.
    static string UserKey =>
        $@"HKU\{System.Security.Principal.WindowsIdentity.GetCurrent().User!.Value}\{PolicyKey}";

    /// Kurulumu yazar. Kullanıcı UAC'yi reddederse false.
    public static bool SetUp() =>
        RunRegElevated($"add \"{UserKey}\" /v {ExeName} /t REG_SZ /d \"{Args}\" /f") && IsSetUp();

    /// Kurulumu kaldırır. Kullanıcı UAC'yi reddederse false.
    public static bool Remove() =>
        RunRegElevated($"delete \"{UserKey}\" /v {ExeName} /f") && !HasPolicy();

    static bool RunRegElevated(string args)
    {
        try
        {
            // Tam yol: yönetici onayıyla açılan program, çalışılan klasöre konmuş sahte bir reg.exe olmasın.
            using var p = Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "reg.exe"), args)
            {
                WorkingDirectory = Environment.SystemDirectory,
                UseShellExecute = true,
                Verb = "runas",
                WindowStyle = ProcessWindowStyle.Hidden,
            });
            if (p == null) return false;
            p.WaitForExit(30000);
            return true;
        }
        catch (System.ComponentModel.Win32Exception) { return false; } // UAC reddedildi
    }

    static int _pid;

    /// Son bilinen süreç hâlâ yaşıyorsa bütün süreç listesini tarama (ölçüldü: 8-14 ms yerine 0,1 ms; saniyede 4 kez sorulur).
    public static bool IsRunning()
    {
        if (_pid != 0)
            try
            {
                using var p = Process.GetProcessById(_pid);
                if (string.Equals(p.ProcessName, ProcName, StringComparison.OrdinalIgnoreCase)) return true;
            }
            catch { }
        var ps = Process.GetProcessesByName(ProcName);
        _pid = ps.Length > 0 ? ps[0].Id : 0;
        foreach (var p in ps) p.Dispose();
        return ps.Length > 0;
    }

    public static void Launch()
    {
        try
        {
            Process.Start(new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"), $"shell:AppsFolder\\{Aumid}") { UseShellExecute = true });
        }
        catch { }
    }

    /// WebView2 argümanları yalnız tarayıcı süreci başlarken okunur: tam yeniden başlatma gerekir.
    public static async Task RestartAsync()
    {
        foreach (var p in Process.GetProcessesByName(ProcName))
        {
            try { p.Kill(entireProcessTree: true); p.WaitForExit(5000); } catch { }
            p.Dispose();
        }
        await Task.Delay(1500);
        Launch();
    }

    public static bool StartWithWindows
    {
        get
        {
            using var k = Registry.CurrentUser.OpenSubKey(RunKey);
            return k?.GetValue(RunName) != null;
        }
        set
        {
            using var k = Registry.CurrentUser.CreateSubKey(RunKey);
            if (value) k.SetValue(RunName, $"\"{(Installer.IsInstalled ? Installer.Exe : Environment.ProcessPath)}\" --autostart");
            else k.DeleteValue(RunName, throwOnMissingValue: false);
        }
    }

    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hWnd, uint flags);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out Point p);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point p);
    const uint GA_ROOTOWNER = 3;

    delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hWnd, int attr, ref int value, int size);
    const int DWMWA_FORCE_ICONIC_REPRESENTATION = 7;

    /// WhatsApp'ın görünen (küçültülmüş olabilir) başlıklı pencereleri.
    static List<IntPtr> Windows()
    {
        var found = new List<IntPtr>();
        var ps = Process.GetProcessesByName(ProcName);
        var ids = ps.Select(p => (uint)p.Id).ToHashSet();
        foreach (var p in ps) p.Dispose();
        if (ids.Count > 0)
            EnumWindows((h, _) =>
            {
                GetWindowThreadProcessId(h, out var pid);
                if (ids.Contains(pid) && IsWindowVisible(h) && GetWindowTextLength(h) > 0) found.Add(h);
                return true;
            }, IntPtr.Zero);
        return found;
    }

    /// Windows, bildirim almak için WhatsApp'ı penceresiz başlatabilir: o sırada görünen bir sohbet yoktur.
    public static bool HasWindow() => Windows().Count > 0;

    /// Alt+Tab ve görev çubuğu önizlemesinde içerik yerine simge göster. Küçültülen pencerenin önizlemesi
    /// yoksa son net görüntüyü tutar. Küçültülmüş pencerede geri alınmaz: eski net görüntü geri gelirdi.
    public static void HidePreview(bool hide)
    {
        foreach (var h in Windows())
        {
            if (!hide && IsIconic(h)) continue;
            int v = hide ? 1 : 0;
            DwmSetWindowAttribute(h, DWMWA_FORCE_ICONIC_REPRESENTATION, ref v, sizeof(int));
        }
    }

    /// Ön plandaki pencere WhatsApp'a mı ait?
    public static bool IsForeground() => Owns(GetForegroundWindow());

    /// İmleç WhatsApp'ın bir penceresinin (ya da onun açtığı menünün) üstünde mi?
    public static bool IsUnderCursor() => GetCursorPos(out var p) && Owns(WindowFromPoint(p));

    // Sayfanın pencereleri ve menüleri msedgewebview2 sürecinindir: asıl sahibine bak.
    static bool Owns(IntPtr h)
    {
        if (h == IntPtr.Zero) return false;
        var root = GetAncestor(h, GA_ROOTOWNER);
        GetWindowThreadProcessId(root == IntPtr.Zero ? h : root, out var pid);
        try
        {
            using var p = Process.GetProcessById((int)pid);
            return string.Equals(p.ProcessName, ProcName, StringComparison.OrdinalIgnoreCase);
        }
        catch { return false; }
    }

    /// WhatsApp şu an mikrofonu kullanıyor mu (görüşme ya da ses kaydı)?
    public static bool IsUsingMicrophone() => CaptureRecords.InUse("microphone", Aumid.Split('!')[0]);
}
