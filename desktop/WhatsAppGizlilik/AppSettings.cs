using System.Text.Json;

namespace WhatsAppGizlilik;

public sealed class AppSettings
{
    public bool BlurChats { get; set; } = true;
    public bool BlurMessages { get; set; } = true;
    public int VisibleMessages { get; set; } = 5;
    public bool CloseOnLeave { get; set; } = true;     // imleç WhatsApp'tan çıkınca son mesajları da kapat
    public int BlurAmount { get; set; } = 10;
    public bool HideNames { get; set; }
    public bool BlurOnUnfocus { get; set; } = true;
    public bool PreviewOnly { get; set; }
    public bool AlwaysBlurMedia { get; set; } = true;
    public bool RevealWithCtrl { get; set; }
    public int IdleMinutes { get; set; } = 5;
    public bool Paused { get; set; }
    public int Schema { get; set; }
    public bool ShowAuthors { get; set; } = true;
    public bool ExemptSelf { get; set; } = true;
    public bool BlurElsewhere { get; set; } = true;
    public bool ReadWholeChat { get; set; } = true;
    public bool AutoPanicShare { get; set; } = true;   // ekran paylaşılırken gizle
    public bool AutoPanicDisplay { get; set; } = true; // tanınmayan ekran/projektör bağlanınca gizle
    public List<string> KnownMonitors { get; set; } = new();

    public static string Dir { get; } =
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "WhatsAppGizlilik");

    static string FilePath => Path.Combine(Dir, "settings.json");

    static readonly JsonSerializerOptions Json = new() { WriteIndented = true };

    public static AppSettings Load()
    {
        try
        {
            if (File.Exists(FilePath))
                return JsonSerializer.Deserialize<AppSettings>(File.ReadAllText(FilePath)) ?? new();
        }
        catch { /* bozuk dosya: varsayılanlara dön */ }
        return new();
    }

    public void Save()
    {
        try
        {
            Directory.CreateDirectory(Dir);
            // Önce yan dosyaya: yazarken elektrik giderse ayarlar bozulmasın.
            var tmp = FilePath + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(this, Json));
            File.Move(tmp, FilePath, overwrite: true);
        }
        catch { /* kaydedilemezse oturum boyunca bellekte kalır */ }
    }
}
