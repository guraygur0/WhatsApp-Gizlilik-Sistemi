# WhatsApp Gizlilik Sistemi

> Resmi değildir: WhatsApp ya da Meta ile bir bağı yoktur. WhatsApp'ın görünümünü yalnız kendi bilgisayarında değiştirir; sohbetleri okumaz, kaydetmez, internete bir şey göndermez.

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

> **Güvenlik notu:** Port yalnız `127.0.0.1`'den erişilebilir, ama WhatsApp açıkken bu bilgisayarda çalışan **herhangi bir program** (aynı anda oturumu açık başka bir Windows kullanıcısı dahil) bu porta bağlanıp WhatsApp oturumunu okuyabilir. Bilgisayarına güvenmediğin bir yazılım varsa kullanma. Kurulum tepsi menüsündeki **Gelişmiş ayarlar → Kaldır…** ile tamamen geri alınır.

## Kullanım

Tepsideki simge (saatin yanında):

- **Sol tık:** gizliliği duraklat / sürdür (evde yalnızken tek tıkla kapat). Bilgisayar kilitlenince ya da uyuyunca koruma kendiliğinden geri gelir
- **Sağ tık:** menü — **Seviye: Hafif / Normal / Sıkı** tek tıkla seçilir, ayrıntılar **Gelişmiş ayarlar** altında
- Renkli simge = koruma açık · gri = duraklatıldı ya da WhatsApp'a bağlı değil

| Seviye | Ne yapar |
|---|---|
| Hafif | Listede yalnız mesaj önizlemeleri ve eski mesajlar bulanık, son 10 mesaj açık |
| Normal (varsayılan) | Liste ve eski mesajlar bulanık, imleç sohbet tarafındayken son 5 mesajın yazısı açık; fotoğraf, GIF ve çıkartmalar her zaman bulanık; WhatsApp arkadayken bütün yazı, isim ve fotoğraflar bulanık; 5 dk boşta kalınca tümü gizli |
| Sıkı | Son mesajın yazısı dışında her şey bulanık (medya ve başlık dahil), yalnız Ctrl basılıyken açılır, 1 dk boşta kalınca tümü gizli |

**Okuma:** fare sohbet alanındayken o sohbetin bütün mesajları açılır, yukarı kaydırarak rahatça okursun. Fare çıkınca ya da WhatsApp arkaya geçince yeniden bulanıklaşır. İmleç WhatsApp penceresinden çıkarsa ya da soldaki sohbet listesine geçerse son mesajlar da kapanır; o sırada yazarsan yazdığın sürece açık kalırlar. Mesajlar anında açılır, kapanırken kısa bekler (titreme olmaz). Gelişmiş ayarlardan kapatılırsa her mesaj yalnız kendi üstüne gelince açılır.

### Kısayollar (her yerde çalışır)

| Kısayol | İş |
|---|---|
| `Ctrl+Alt+H` | Panik modu: tüm pencereyi bulanıklaştır / aç |
| `Ctrl+Alt+B` | Sohbet listesi bulanıklığı |
| `Ctrl+Alt+M` | Eski mesaj bulanıklığı |

Bir kısayol başka bir uygulamadaysa yerine `Ctrl+Alt+Shift+` aynı harf kullanılır; menüde çalışan tuş yazar.

### Tüm seçenekler (Gelişmiş ayarlar)

- Sohbet listesini (arşiv, kilitli sohbetler ve sesli mesaj mini oynatıcısı dahil) gizle; ya da listede yalnız mesaj önizlemelerini gizle (isimler görünür)
- Eski mesajları gizle; görünür son mesaj sayısı (1 / 3 / 5 / 10 / 20)
- İmleç WhatsApp'tan çıkınca ya da sohbet listesine geçince son mesajları da gizle (Normal ve Sıkı'da açık)
- Kendime mesaj sohbetini hiç bulanıklaştırma (varsayılan açık)
- Medya penceresi (tüm sohbetlerin medyası), yıldızlı mesajlar, sohbet içi arama ve kişi/grup bilgisinde içeriği gizle; yuvarlak profil fotoğrafları ve kendin açtığın tam ekran fotoğraf/video açık kalır
- Bulanık mesajlarda gönderen adını göster (grup sohbetlerinde kimin yazdığı görünür, ne yazdığı bulanık; Sıkı seviyede kapalı)
- Fotoğraf, video, GIF, çıkartma ve belgeleri (dosya adı ve önizleme) her zaman gizle (emoji ve simgeler açık kalır)
- Sohbet başlığını (isim ve profil fotoğrafı) gizle
- Okuma modu (fare sohbetteyken tüm mesajlar açık)
- Yalnız Ctrl basılıyken aç
- WhatsApp odakta değilken bütün yazı, isim ve fotoğrafları bulanıklaştır (pencere düzeni görünür kalır; panik ve ekran paylaşımı pencerenin tamamını örter)
- Boşta kalınca panik modu (1 / 3 / 5 / 10 dk): fareyi oynatınca ya da bir tuşa basınca kendiliğinden kalkar (ekran koruyucu gibi); elle açılan panik yalnız `Ctrl+Alt+H` ile kapanır. WhatsApp görüşmesi sürerken ya da WhatsApp'ta video izlerken devreye girmez
- Ekran paylaşılırken gizle (varsayılan açık): Meet, Teams, Zoom ya da tarayıcıdan (Chrome, Edge, Brave, Opera, Firefox) ekran paylaşmaya başlayınca WhatsApp kendiliğinden tamamen gizlenir; paylaşım bitince geri açılır. Göstermek istersen `Ctrl+Alt+H`. Paylaşan uygulamanın "paylaşılıyor" çubuğuna, çubuğu olmayanlar (Discord yayını, OBS kaydı…) için Windows'un ekran yakalama kaydına bakar
- Alt+Tab ve görev çubuğu önizlemesinde içeriği gizle (varsayılan açık): önizlemede yalnız WhatsApp simgesi görünür
- Projektör / tanınmayan ekran bağlanınca gizle (varsayılan açık): ilk açılışta bağlı ekranlar tanıdık sayılır; daha önce görülmemiş bir ekran (projektör, toplantı odası TV'si, çoğaltma kipi dahil) bağlanınca gizler, çıkarılınca açar. Yeni monitörünü "Şu an bağlı ekranları tanıdık say" ile ekle
- Sabitlenmiş mesaj şeridi de eski mesajlarla birlikte gizlenir
- Yanıtlardaki alıntı kutusu, mesaj son 5'in içinde olsa da gizlenir; yanıt yazarken üstte çıkan alıntı da. Alıntılanan kişinin adı açık kalır
- Bulanıklık gücü
- Windows açılınca başlat, WhatsApp bağlantısını kur / onar, Kaldır

Ayarlar `%APPDATA%\WhatsAppGizlilik\settings.json` dosyasında. Script güncellenince WhatsApp'ı yeniden başlatmak gerekmez.

## Kurulum

Gerekenler: Windows 10/11, Microsoft Store'dan WhatsApp, [.NET 10](https://dotnet.microsoft.com/download) (derlemek için SDK).

Hazır bir exe yok, kendin derlersin:

```powershell
git clone https://github.com/guraygur0/WhatsApp-Gizlilik-Sistemi.git
cd WhatsApp-Gizlilik-Sistemi\desktop\WhatsAppGizlilik
dotnet publish -c Release -o ..\..\dist
..\..\dist\WhatsAppGizlilik.exe
```

`WhatsAppGizlilik.exe`'yi açınca tek bir pencere sorar. **Evet** dersen:

1. Uygulama `%LOCALAPPDATA%\Programs\WhatsAppGizlilik` klasörüne kurulur ve Başlat menüsüne eklenir.
2. Windows açılınca kendiliğinden, sessizce başlar.
3. WhatsApp bağlantısı için bir kez yönetici onayı (UAC) istenir; ayar `HKCU\Software\Policies` altına yazıldığı için gerekir. Ardından WhatsApp yeniden başlatılır.

Yeni bir sürümü aynı şekilde açınca kurulu sürümü günceller.

## Sorun olursa

Uygulama 15 saniyede bir korumanın gerçekten çalıştığını denetler (sohbet listesi bulunuyor mu, eski mesajlar bulanık mı, stil yüklü mü). WhatsApp arayüzü değişip koruma sessizce bozulursa tepsi simgesine turuncu nokta gelir ve bildirim çıkar. Liste ya da mesajlar hiç tanınmazsa o bölge açık kalmak yerine tümüyle bulanıklaşır, imleç üstüne gelince açılır. Panik modu (`Ctrl+Alt+H`) her durumda çalışır.

Panik ya da odak dışı gizleme açıkken katmanın sayfayı gerçekten örttüğü de denetlenir. `Ctrl+Alt+H` da yedeği de başka bir uygulamadaysa açılışta uyarı çıkar.

Hatalar `%APPDATA%\WhatsAppGizlilik\log.txt` dosyasına yazılır.

## Test

```powershell
node tests/privacy.test.mjs
```

Bulanıklaştırma katmanını görünmez Chrome'da sahte bir WhatsApp sayfasında sınar (Node 22+ ve Chrome gerekir); gerçek WhatsApp'a bağlanmaz.

## Kaldırma

Tepsi menüsü → **Gelişmiş ayarlar → Kaldır…** WhatsApp bağlantısını, otomatik başlatmayı, kısayolu, ayarları ve kurulum klasörünü siler, WhatsApp'ı yeniden başlatır.

Uygulama açılmıyorsa elle: yönetici PowerShell'de aşağıdaki komutu çalıştır, WhatsApp'ı yeniden başlat ve Görev Yöneticisi → Başlangıç'tan WhatsAppGizlilik'i kapat.

```powershell
reg delete "HKCU\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments" /v WhatsApp.Root.exe /f
```

## Bilinen sınırlar

- WhatsApp'ın kendi bildirimleri (Windows bildirimi) bu uygulamanın dışında kalıyor. Mesaj önizlemesini kapatmak için WhatsApp'ta: *Siz → Bildirimler → Önizlemeleri göster* kapalı olmalı.
- Bazı tam ekran paylaşımları (örneğin Slack ya da OBS'in varsayılan yakalama yöntemi) Windows'ta iz bırakmayabilir ve algılanmaz. Önemli bir sunumdan önce `Ctrl+Alt+H` ile kendin gizle. OBS'te yakalama yöntemi olarak "Windows 10 (1903 ve üstü)" seçilirse algılanır.
- Kişi/grup bilgisi panelindeki ad ve telefon, WhatsApp öndeyken yalnız "Sohbet başlığını gizle" açıksa bulanıktır.
- Chrome eklentisinde panik kısayolu, boşta kalma ve ekran paylaşımı koruması yoktur; bunlar tepsi uygulamasının işi.
- WhatsApp arayüz kodunu değiştirirse seçiciler (`#pane-side`, `#main`, `div[role="row"]`) güncellenmeli: `desktop/WhatsAppGizlilik/web/privacy.js`.

## Chrome eklentisi (WhatsApp Web)

`chrome://extensions` → *Geliştirici modu* → *Paketlenmemiş öğe yükle* → `extension/` klasörünü seç. Masaüstü uygulamasıyla aynı bulanıklaştırma katmanını (`privacy.js`) kullanır; ayarları eklenti simgesinden açılır.
