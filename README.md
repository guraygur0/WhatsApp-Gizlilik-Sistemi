# WhatsApp Gizlilik

Bilgisayardaki **resmi WhatsApp Desktop** (Microsoft Store) uygulamasında sohbet listesini, eski mesajları ve sohbet başlığını bulanıklaştırır. Yanındaki biri ekranına baktığında sohbetlerin okunmasın diye yapıldı.

İki parçası var:

| Klasör | Ne |
|---|---|
| `desktop/` | Windows tepsi uygulaması. Resmi WhatsApp Desktop'a bağlanır ve gizlilik katmanını içine yerleştirir. |
| `extension/` | Aynı fikrin tarayıcı (WhatsApp Web) için Chrome eklentisi. |

## Nasıl çalışıyor

Yeni WhatsApp Desktop (`WhatsApp.Root.exe`) içeride bir **WebView2** penceresinde `web.whatsapp.com`'u çalıştırıyor. WebView2, uygulama başına ek tarayıcı argümanı vermeye izin veriyor:

```
HKCU\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments
  WhatsApp.Root.exe = --remote-debugging-port=9342 --remote-debugging-address=127.0.0.1
```

Bu ayar **yalnız WhatsApp'ı** etkiler. Tepsi uygulaması bu yerel porttan (Chrome DevTools Protocol) WhatsApp sayfasına bağlanır, `web/privacy.js` dosyasını içine yerleştirir ve ayarları canlı olarak gönderir. WhatsApp sayfası yenilendiğinde ya da uygulama yeniden açıldığında kendiliğinden tekrar bağlanır. WhatsApp'ın dosyalarına dokunulmaz, uygulama güncellense de çalışmaya devam eder.

> **Güvenlik notu:** Port yalnız `127.0.0.1`'den erişilebilir, ama WhatsApp açıkken bu bilgisayarda çalışan **herhangi bir program** bu porta bağlanıp WhatsApp oturumunu okuyabilir. Bilgisayarına güvenmediğin bir yazılım varsa kullanma. Kurulum tepsi menüsündeki **Kurulumu kaldır** ile tamamen geri alınır.

## Özellikler

- Sohbet listesini bulanıklaştırma (fareyle üstüne gelince açılır)
- **Yalnız önizleme modu:** listede kişi adları görünür kalır, yalnız son mesaj önizlemeleri bulanıklaşır
- Eski mesajları bulanıklaştırma; son **N** mesaj görünür kalır (1 / 3 / 5 / 10 / 20)
- Fotoğraf ve videoları, görünür mesajlarda da her zaman bulanıklaştırma
- Sohbet başlığını (isim ve profil fotoğrafı) gizleme
- **Ctrl ile açma:** fare yanlışlıkla üstte dururken bir şey açılmasın diye, bulanık öğe yalnız Ctrl basılıyken açılır
- **Panik modu:** tüm pencereyi bir tuşla bulanıklaştırır
- **Boşta kalınca panik:** 1 / 3 / 5 / 10 dakika klavye ve fare kullanılmazsa panik modu kendiliğinden açılır (geri açmak için `Ctrl+Alt+H`)
- WhatsApp ön planda değilken her şeyi bulanıklaştırma
- Bulanıklık gücünü seçme (hafif / orta / güçlü / çok güçlü)
- Tepsi simgesi bağlıyken renkli, bağlı değilken gri
- Windows ile birlikte başlatma
- Ayarlar `%APPDATA%\WhatsAppGizlilik\settings.json` dosyasında saklanır
- Script güncellenince WhatsApp'ı yeniden başlatmak gerekmez, eski sürüm sayfadan sökülür

### Kısayollar (her yerde çalışır)

| Kısayol | İş |
|---|---|
| `Ctrl+Alt+H` | Panik modunu aç/kapa |
| `Ctrl+Alt+B` | Sohbet listesi bulanıklığını aç/kapa |
| `Ctrl+Alt+M` | Eski mesaj bulanıklığını aç/kapa |

## Kurulum

Gerekenler: Windows 10/11, Microsoft Store'dan WhatsApp, [.NET 10 SDK](https://dotnet.microsoft.com/download).

```powershell
cd desktop\WhatsAppGizlilik
dotnet publish -c Release -r win-x64 --self-contained false -o ..\..\dist
..\..\dist\WhatsAppGizlilik.exe
```

1. Uygulama sistem tepsisine yerleşir.
2. Tepsi simgesine sağ tıkla, **Kurulumu yap**'ı seç. Ayar Windows'un politika anahtarına (`HKCU\Software\Policies`) yazıldığı için bir kez yönetici onayı (UAC) istenir. Ardından WhatsApp yeniden başlatılır.
3. Menünün en üstünde **● Bağlı** yazısı görünürse hazırsın.

## Kaldırma

Tepsi menüsünden **Kurulumu kaldır**'ı seç, WhatsApp'ı yeniden başlat ve uygulamadan çık. **Windows ile başlat** açıksa önce onu kapat.

## Bilinen sınırlar

- WhatsApp'ın kendi bildirimleri (Windows bildirimi) bu uygulamanın dışında kalıyor. Mesaj önizlemesini kapatmak için WhatsApp'ta: *Ayarlar → Bildirimler → Önizlemeyi göster*.
- WhatsApp arayüz kodunu değiştirirse seçiciler (`#pane-side`, `#main`, `div[role="row"]`) güncellenmeli: `desktop/WhatsAppGizlilik/web/privacy.js`.

## Chrome eklentisi (WhatsApp Web)

`chrome://extensions` → *Geliştirici modu* → *Paketlenmemiş öğe yükle* → `extension/` klasörünü seç.
