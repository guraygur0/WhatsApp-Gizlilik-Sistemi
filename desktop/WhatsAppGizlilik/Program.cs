using System.Diagnostics;

namespace WhatsAppGizlilik;

static class Program
{
    const string MutexName = "WhatsAppGizlilik.SingleInstance";
    const string ShowEventName = "WhatsAppGizlilik.Show";
    const string ExitEventName = "WhatsAppGizlilik.Exit";

    // Komut satırı: --autostart (Windows açılışı, sessiz)  --setup (kurulumdan hemen sonra bağlantıyı kur)
    [STAThread]
    static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, e) =>
        {
            Log.Error("UI", e.Exception);
            MessageBox.Show("Beklenmeyen hata: " + e.Exception.Message + "\n\nAyrıntı: " + Log.FilePath, "WhatsApp Gizlilik",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
        };
        AppDomain.CurrentDomain.UnhandledException += (_, e) => Log.Error("AppDomain", e.ExceptionObject as Exception);
        TaskScheduler.UnobservedTaskException += (_, e) => { Log.Error("Task", e.Exception); e.SetObserved(); };

        if (args.Contains("--diag"))
        {
            // Tanı: paylaşım/ekran algılayıcının bu makinedeki sonucunu log'a yazar, çıkar.
            var fails = ShareDetector.SelfTest();
            Log.Info($"DIAG selftest: {(fails.Count == 0 ? "tamam" : string.Join(" | ", fails))}");
            Log.Info($"DIAG paylaşım: {ShareDetector.ActiveShare() ?? "yok"}");
            Log.Info($"DIAG ekranı yakalayan: {CaptureRecords.ActiveSharer() ?? "yok"}, WhatsApp mikrofonda: {WhatsAppHost.IsUsingMicrophone()}, " +
                     $"imleç WhatsApp'ta: {WhatsAppHost.IsUnderCursor()}, önde: {WhatsAppHost.IsForeground()}");
            Log.Info($"DIAG monitörler: {string.Join(", ", ShareDetector.ActiveMonitors())}");
            Log.Info($"DIAG tanıdık: {string.Join(", ", AppSettings.Load().KnownMonitors)}");
            return;
        }

        bool autostart = args.Contains("--autostart");
        bool setup = args.Contains("--setup");

        // Kurulum klasörü dışından açıldıysa: kur ya da güncelle, kurulu kopyayı başlat.
        if (!autostart && !Installer.RunningFromInstall && OfferInstall()) return;

        using var mutex = new Mutex(true, MutexName, out bool first);
        if (!first && setup)
        {
            // Güncellemede eski kopya kapanırken kısa bir yarış olabilir.
            try { first = mutex.WaitOne(TimeSpan.FromSeconds(5)); } catch (AbandonedMutexException) { first = true; }
        }
        if (!first)
        {
            try { EventWaitHandle.OpenExisting(ShowEventName).Set(); } catch { }
            return;
        }

        using var showEvent = new EventWaitHandle(false, EventResetMode.AutoReset, ShowEventName);
        using var exitEvent = new EventWaitHandle(false, EventResetMode.AutoReset, ExitEventName);
        var form = new TrayApp(firstRun: setup);

        void Listen(EventWaitHandle h, Action a) => new Thread(() =>
        {
            while (h.WaitOne())
            {
                if (form.IsDisposed) return;
                try { form.BeginInvoke(a); } catch { return; }
            }
        }) { IsBackground = true }.Start();

        Listen(showEvent, form.ShowMenuHint);
        Listen(exitEvent, form.Close);

        Application.Run(form);
    }

    /// true: kurulu kopya başlatıldı, bu süreç kapanmalı.
    static bool OfferInstall()
    {
        var installed = Installer.InstalledVersion;
        bool update = installed != null;
        string text = update
            ? $"WhatsApp Gizlilik zaten kurulu (sürüm {installed}).\n\nBu sürümle ({Installer.CurrentVersion}) güncellensin mi?"
            : "WhatsApp Gizlilik kurulsun mu?\n\n" +
              "• Bilgisayar açılınca kendiliğinden, sessizce başlar\n" +
              "• Başlat menüsüne eklenir\n" +
              "• WhatsApp'a bağlanıp sohbetlerini bulanıklaştırır\n\n" +
              "Bağlantı için WhatsApp'a yalnız bu bilgisayardan erişilebilen bir hata ayıklama portu " +
              $"(127.0.0.1:{WhatsAppHost.Port}) açtırılır. WhatsApp açıkken bu bilgisayardaki başka bir program da " +
              "bu porttan WhatsApp oturumunu okuyabilir. Tepsi menüsündeki \"Kaldır\" hepsini geri alır.\n\n" +
              "Bir kez yönetici onayı (UAC) istenecek ve WhatsApp yeniden başlatılacak.";

        var r = MessageBox.Show(text, "WhatsApp Gizlilik", MessageBoxButtons.YesNo,
            update ? MessageBoxIcon.Question : MessageBoxIcon.Information);
        if (r != DialogResult.Yes)
        {
            if (!update) return false; // kurulmadan, bu kopyayla çalış
            // Güncelleme istenmedi: kurulu sürümü kullan.
            try { Process.Start(new ProcessStartInfo(Installer.Exe) { UseShellExecute = true }); } catch { }
            return true;
        }

        try
        {
            StopRunningInstance();
            Installer.Install();
            Process.Start(new ProcessStartInfo(Installer.Exe, "--setup") { UseShellExecute = true });
            return true;
        }
        catch (Exception ex)
        {
            // Kapattığımız eski sürüm yeniden çalışsın: korumasız kalma.
            if (update) try { Process.Start(new ProcessStartInfo(Installer.Exe) { UseShellExecute = true }); } catch { }
            MessageBox.Show("Kurulum yapılamadı: " + ex.Message, "WhatsApp Gizlilik", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return true;
        }
    }

    static void StopRunningInstance()
    {
        try { EventWaitHandle.OpenExisting(ExitEventName).Set(); } catch { return; }
        // Kapanıp exe dosyasını bırakmasını bekle.
        for (int i = 0; i < 50; i++)
        {
            if (Process.GetProcessesByName("WhatsAppGizlilik").All(p => p.Id == Environment.ProcessId)) return;
            Thread.Sleep(100);
        }
    }
}
