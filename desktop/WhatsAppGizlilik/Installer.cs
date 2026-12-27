using System.Diagnostics;
using System.Reflection;

namespace WhatsAppGizlilik;

/// <summary>
/// Kullanıcı başına kurulum (yönetici gerekmez): exe kendi klasörüne kopyalanır,
/// Başlat menüsüne kısayol eklenir, Windows açılışında sessizce başlar.
/// </summary>
static class Installer
{
    public static string Dir { get; } = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "WhatsAppGizlilik");

    public static string Exe => Path.Combine(Dir, "WhatsAppGizlilik.exe");

    static string Shortcut => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.Programs), "WhatsApp Gizlilik.lnk");

    public static bool IsInstalled => File.Exists(Exe);

    public static bool RunningFromInstall =>
        string.Equals(Path.GetFullPath(Environment.ProcessPath ?? ""), Path.GetFullPath(Exe), StringComparison.OrdinalIgnoreCase);

    public static Version CurrentVersion => Assembly.GetExecutingAssembly().GetName().Version ?? new Version(0, 0);

    public static Version? InstalledVersion
    {
        get
        {
            if (!IsInstalled) return null;
            var v = FileVersionInfo.GetVersionInfo(Exe).FileVersion;
            return Version.TryParse(v, out var ver) ? ver : null;
        }
    }

    /// Kendini kurulum klasörüne kopyalar (varsa üzerine yazar = güncelleme).
    public static void Install()
    {
        Directory.CreateDirectory(Dir);
        bool update = IsInstalled;
        // Önce yan dosyaya: kopyalama yarıda kesilirse kurulu sürüm bozulmasın.
        var next = Exe + ".new";
        File.Copy(Environment.ProcessPath!, next, overwrite: true);
        for (int i = 0; ; i++)
        {
            try { File.Move(next, Exe, overwrite: true); break; }
            catch (Exception ex) when (i < 20 && ex is (IOException or UnauthorizedAccessException)) { Thread.Sleep(250); } // eski kopya kapanıyor
        }
        CreateShortcut();
        if (!update) WhatsAppHost.StartWithWindows = true; // güncelleme, kapatılmış otomatik başlatmayı açmasın
    }

    static void CreateShortcut()
    {
        try
        {
            var t = Type.GetTypeFromProgID("WScript.Shell");
            if (t == null) return;
            var shell = Activator.CreateInstance(t)!;
            var lnk = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { Shortcut })!;
            var lt = lnk.GetType();
            lt.InvokeMember("TargetPath", BindingFlags.SetProperty, null, lnk, new object[] { Exe });
            lt.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, lnk, new object[] { Dir });
            lt.InvokeMember("Description", BindingFlags.SetProperty, null, lnk, new object[] { "WhatsApp için gizlilik katmanı" });
            lt.InvokeMember("IconLocation", BindingFlags.SetProperty, null, lnk, new object[] { Exe + ",0" });
            lt.InvokeMember("Save", BindingFlags.InvokeMethod, null, lnk, null);
        }
        catch { /* kısayol olmasa da uygulama çalışır */ }
    }

    /// Otomatik başlatmayı ve kısayolu kaldırır, kurulum ve ayar klasörünü süreç kapandıktan sonra siler.
    public static void Uninstall()
    {
        WhatsAppHost.StartWithWindows = false;
        try { File.Delete(Shortcut); } catch { }
        try
        {
            Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "cmd.exe"),
                $"/c timeout /t 3 /nobreak >nul & rmdir /s /q \"{Dir}\" & rmdir /s /q \"{AppSettings.Dir}\"")
            {
                WorkingDirectory = Environment.SystemDirectory, // içinde durulan klasör silinemez
                CreateNoWindow = true,
                UseShellExecute = false,
                WindowStyle = ProcessWindowStyle.Hidden,
            });
        }
        catch { }
    }
}
