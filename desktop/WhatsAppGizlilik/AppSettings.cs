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
    public bool HidePreview { get; set; } = true;      // Alt+Tab / görev çubuğu önizlemesinde içerik yerine simge
    public List<string> KnownMonitors { get; set; } = new();

    public static string Dir { get; } =
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "WhatsAppGizlilik");

    static string FilePath => Path.Combine(Dir, "settings.json");

    static readonly JsonSerializerOptions Json = new() { WriteIndented = true };

    public static AppSettings Load()
    {
        for (int i = 0; i < 10; i++)
        {
            try
            {
                return File.Exists(FilePath) ? JsonSerializer.Deserialize<AppSettings>(File.ReadAllText(FilePath)) ?? new() : new();
            }
            catch (JsonException)
            {
                // Bozuk dosya: varsayılanlara dön ama eskisini sakla.
                try { File.Move(FilePath, FilePath + ".bozuk", overwrite: true); } catch { }
                Log.Info("AYAR: settings.json bozuktu, varsayılanlara dönüldü");
                return new();
            }
            catch { Thread.Sleep(200); } // yedekleme/virüs tarayıcı kısa süre kilitlemiş olabilir
        }
        Log.Info("AYAR: settings.json okunamadı");
        return new() { ReadOnly = true }; // sağlam dosyanın üstüne varsayılanları yazma
    }

    /// Dosya okunamadığı için geçici varsayılanlar mı? (Kaydedilmez, okunabilince gerçeği yüklenir.)
    [System.Text.Json.Serialization.JsonIgnore] public bool ReadOnly { get; init; }

    public void Save()
    {
        if (ReadOnly) return;
        try
        {
            Directory.CreateDirectory(Dir);
            // Önce yan dosyaya: yazarken elektrik giderse ayarlar bozulmasın.
            var tmp = FilePath + ".tmp";
            using (var f = File.Create(tmp))
            {
                JsonSerializer.Serialize(f, this, Json);
                f.Flush(flushToDisk: true);
            }
            File.Move(tmp, FilePath, overwrite: true);
        }
        catch { /* kaydedilemezse oturum boyunca bellekte kalır */ }
    }
}
