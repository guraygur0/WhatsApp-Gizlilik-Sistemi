namespace WhatsAppGizlilik;

static class Program
{
    const string MutexName = "WhatsAppGizlilik.SingleInstance";
    const string ShowEventName = "WhatsAppGizlilik.Show";

    [STAThread]
    static void Main()
    {
        using var mutex = new Mutex(true, MutexName, out bool first);
        if (!first)
        {
            // Zaten açık: WhatsApp'ı öne getir.
            try { EventWaitHandle.OpenExisting(ShowEventName).Set(); } catch { }
            return;
        }

        using var showEvent = new EventWaitHandle(false, EventResetMode.AutoReset, ShowEventName);
        ApplicationConfiguration.Initialize();
        // Beklenmeyen bir hata uygulamayı çökertmesin; kullanıcıya kısa mesaj göster.
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, e) =>
            MessageBox.Show("Beklenmeyen hata: " + e.Exception.Message, "WhatsApp Gizlilik",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
        var form = new TrayApp();

        var listener = new Thread(() =>
        {
            while (showEvent.WaitOne())
            {
                if (form.IsDisposed) return;
                try { form.BeginInvoke(WhatsAppHost.Launch); } catch { return; }
            }
        }) { IsBackground = true };
        listener.Start();

        Application.Run(form);
    }
}
