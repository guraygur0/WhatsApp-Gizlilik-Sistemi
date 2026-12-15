namespace WhatsAppGizlilik;

/// Hataları %APPDATA%\WhatsAppGizlilik\log.txt dosyasına yazar (en fazla ~256 KB, sonra baştan).
static class Log
{
    public static string FilePath => Path.Combine(AppSettings.Dir, "log.txt");
    static readonly object Gate = new();

    public static void Error(string where, Exception? ex) => Write($"HATA [{where}] {ex}");

    public static void Info(string text) => Write(text);

    static void Write(string line)
    {
        try
        {
            lock (Gate)
            {
                Directory.CreateDirectory(AppSettings.Dir);
                var fi = new FileInfo(FilePath);
                if (fi.Exists && fi.Length > 256 * 1024) fi.Delete();
                File.AppendAllText(FilePath, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} v{Installer.CurrentVersion} {line}{Environment.NewLine}");
            }
        }
        catch { }
    }
}
