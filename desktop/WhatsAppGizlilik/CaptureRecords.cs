using System.Diagnostics;
using Microsoft.Win32;

namespace WhatsAppGizlilik;

/// <summary>
/// Windows'un "bu uygulama ekranı / mikrofonu ne zaman kullandı" kayıtları (Ayarlar → Gizlilik'teki liste).
/// Kullanım sürerken LastUsedTimeStop 0'dır (ölçüldü). Yalnız okunur.
/// </summary>
public static class CaptureRecords
{
    const string Root = @"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\";

    // Ekranı başkalarına gösteren ya da kaydeden uygulamalar. Kısa ekran görüntüsü araçları ve Windows
    // bileşenleri bilerek yok: yanlış alarm, gerçek alarmı görünmez yapar.
    static readonly string[] Sharers =
    {
        "discord", "discordptb", "discordcanary", "obs64", "obs32", "slack", "zoom", "ms-teams", "teams",
        "webex", "webexhost", "ciscocollabhost", "washost", "atmgr", "cpthost", "telegram", "signal", "skype", "anydesk", "teamviewer",
        "streamlabs obs", "streamlabs desktop",
    };

    // Microsoft Store sürümleri aile adıyla kaydedilir: ad başı → süreç.
    static readonly (string Family, string Process)[] Packaged = { ("MSTeams_", "ms-teams"), ("91750D7E.Slack_", "slack") };

    /// Paketli uygulama (aile adıyla) bu yeteneği şu an kullanıyor mu?
    public static bool InUse(string capability, string package)
    {
        using var k = Registry.CurrentUser.OpenSubKey(Root + capability + "\\" + package);
        return IsOpen(k?.GetValue("LastUsedTimeStart"), k?.GetValue("LastUsedTimeStop"));
    }

    /// Ekranı şu an yakalayan bilinen paylaşım/kayıt uygulaması; yoksa null.
    public static string? ActiveSharer()
    {
        foreach (var cap in new[] { "graphicsCaptureProgrammatic", "graphicsCaptureWithoutBorder" })
        {
            using var list = Registry.CurrentUser.OpenSubKey(Root + cap + @"\NonPackaged");
            foreach (var name in list?.GetSubKeyNames() ?? [])
            {
                if (SharerName(name) is not { } proc) continue;
                using var k = list!.OpenSubKey(name);
                var start = k?.GetValue("LastUsedTimeStart");
                if (IsOpen(start, k?.GetValue("LastUsedTimeStop")) && RunningSince(proc, (long)start!)) return proc;
            }
            using var root = Registry.CurrentUser.OpenSubKey(Root + cap);
            foreach (var name in root?.GetSubKeyNames() ?? [])
            {
                if (PackagedSharer(name) is not { } proc) continue;
                using var k = root!.OpenSubKey(name);
                var start = k?.GetValue("LastUsedTimeStart");
                if (IsOpen(start, k?.GetValue("LastUsedTimeStop")) && RunningSince(proc, (long)start!)) return proc;
            }
        }
        return null;
    }

    public static string? PackagedSharer(string family) =>
        Packaged.FirstOrDefault(p => family.StartsWith(p.Family, StringComparison.OrdinalIgnoreCase)).Process;

    /// Bu süreç şu an mikrofonda mı? Zoom/Teams'te paylaşım çubuğu gizlenince toplantının sürdüğü buradan anlaşılır.
    public static bool InCall(string process)
    {
        const string mic = Root + "microphone";
        foreach (var path in new[] { mic + @"\NonPackaged", mic })
        {
            using var list = Registry.CurrentUser.OpenSubKey(path);
            foreach (var name in list?.GetSubKeyNames() ?? [])
            {
                bool same = string.Equals(PackagedSharer(name) ?? SharerName(name), process, StringComparison.OrdinalIgnoreCase);
                if (!same) continue;
                using var k = list!.OpenSubKey(name);
                var start = k?.GetValue("LastUsedTimeStart");
                if (IsOpen(start, k?.GetValue("LastUsedTimeStop")) && RunningSince(process, (long)start!)) return true;
            }
        }
        return false;
    }

    /// "C:#Users#…#Discord.exe" → "Discord" (tanınan bir paylaşım uygulamasıysa).
    public static string? SharerName(string key)
    {
        var file = key[(key.LastIndexOf('#') + 1)..];
        var proc = file.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? file[..^4] : file;
        return Sharers.Contains(proc.ToLowerInvariant()) ? proc : null;
    }

    public static bool IsOpen(object? start, object? stop) => start is long s && s > 0 && stop is long e && e == 0;

    // Yakalarken zorla kapatılan uygulamanın kaydı açık kalır: süreç o andan beri yaşıyor olmalı.
    static bool RunningSince(string proc, long start)
    {
        var at = DateTime.FromFileTimeUtc(start).AddSeconds(2);
        bool alive = false;
        foreach (var p in Process.GetProcessesByName(proc))
            using (p)
                try { alive |= p.StartTime.ToUniversalTime() <= at; }
                catch { alive = true; } // yönetici olarak çalışıyor: saati okunamaz, yaşıyor say
        return alive;
    }
}
