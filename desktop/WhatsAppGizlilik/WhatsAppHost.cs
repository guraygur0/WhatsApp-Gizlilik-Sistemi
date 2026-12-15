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

    public static bool IsSetUp()
    {
        using var k = Registry.CurrentUser.OpenSubKey(PolicyKey);
        return k?.GetValue(ExeName) is string v && v.Contains($"--remote-debugging-port={Port}");
    }

    public static void SetUp()
    {
        using var k = Registry.CurrentUser.CreateSubKey(PolicyKey);
        k.SetValue(ExeName, Args, RegistryValueKind.String);
    }

    public static void Remove()
    {
        using var k = Registry.CurrentUser.OpenSubKey(PolicyKey, writable: true);
        k?.DeleteValue(ExeName, throwOnMissingValue: false);
    }

    public static bool IsRunning()
    {
        var ps = Process.GetProcessesByName(ProcName);
        foreach (var p in ps) p.Dispose();
        return ps.Length > 0;
    }

    public static void Launch()
    {
        try
        {
            Process.Start(new ProcessStartInfo("explorer.exe", $"shell:AppsFolder\\{Aumid}") { UseShellExecute = true });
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
            if (value) k.SetValue(RunName, $"\"{Environment.ProcessPath}\"");
            else k.DeleteValue(RunName, throwOnMissingValue: false);
        }
    }

    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);

    /// Ön plandaki pencere WhatsApp'a mı ait?
    public static bool IsForeground()
    {
        var h = GetForegroundWindow();
        if (h == IntPtr.Zero) return false;
        GetWindowThreadProcessId(h, out var pid);
        try
        {
            using var p = Process.GetProcessById((int)pid);
            return string.Equals(p.ProcessName, ProcName, StringComparison.OrdinalIgnoreCase);
        }
        catch { return false; }
    }
}
