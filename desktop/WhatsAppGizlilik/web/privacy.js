// WhatsApp Gizlilik — resmi WhatsApp Desktop'ın (WebView2) sayfasına yerleştirilen gizlilik katmanı.
// Ayarlar yardımcı uygulamadan CDP ile window.__wpg.update(...) çağrısıyla gelir.
// Seçiciler gerçek WhatsApp Desktop 2.2647 sayfasında ölçüldü (data-testid öncelikli, eski seçiciler yedek).
(() => {
    const VERSION = 8;
    if (location.hostname !== 'web.whatsapp.com') return;
    if (window.__wpg && window.__wpg.version === VERSION) return;
    // Eski sürüm sayfada kaldıysa sök: güncelleme yeniden yükleme gerektirmesin.
    if (window.__wpg && window.__wpg.teardown) { try { window.__wpg.teardown(); } catch (e) { } }
    // İlk sürümün (v1) sökme işlevi yok: gözlemcisi kapanana dek (sayfa yenilenince) ayarlarını eşit tut.
    const legacy = window.__wpg && !window.__wpg.version ? window.__wpg : null;

    const settings = {
        blurChats: true,        // sohbet listesi
        previewOnly: false,     // true: listede yalnız mesaj önizlemeleri (isimler görünür)
        blurMessages: true,     // eski mesajlar
        visibleMessages: 5,
        alwaysBlurMedia: false, // görünür mesajlardaki fotoğraf/video da bulanık
        blurAmount: 10,
        hideNames: false,       // açık sohbetin başlığı (isim + foto)
        revealWithCtrl: false,  // true: yalnız Ctrl basılıyken üzerine gelince açılır
        readWholeChat: true,    // true: fare sohbet alanındayken tüm mesajlar açılır (okuma modu)
        showAuthors: true,      // true: bulanık mesajlarda gönderen adı (ve balon dışı profil resmi) açık
        panic: false,
        unfocused: false,
    };

    // Açılabilir (hover) hedefler. "R" = açma kuralı otomatik eklenir.
    const CHAT_FULL = ['#pane-side', '[data-testid="chat-list"]'];
    const CHAT_PREVIEW = [
        '#pane-side [data-testid="cell-frame-secondary"]',
        '#pane-side [data-testid="last-msg-status"]',
    ];
    const HEADER = [
        '[data-testid="conversation-header-avatar"]',
        '[data-testid="conversation-info-header"]',
        '#main header span[dir="auto"]',
        '#main header img',
    ];

    const blurRule = (scope, sels, amount) =>
        sels.map(s => `${scope} ${s}`).join(',\n') +
        ` { filter: blur(${amount}) !important; transition: filter .1s ease-out .1s !important; }`;

    // Açma: varsayılan fareyle üzerine gelince; revealWithCtrl açıksa yalnız Ctrl basılıyken.
    const revealRule = (scope, sels) =>
        sels.map(s => `body:not(.wpg-reveal-ctrl)${scope} ${s}:hover, body.wpg-reveal-ctrl.wpg-ctrl${scope} ${s}:hover`).join(',\n') +
        ' { filter: none !important; transition: filter .06s ease-out !important; }';

    const CSS = `
:root { --wpg-blur: 10px; }
${blurRule('body.wpg-blur-chats:not(.wpg-preview-only)', CHAT_FULL, 'var(--wpg-blur)')}
${revealRule('.wpg-blur-chats:not(.wpg-preview-only)', CHAT_FULL)}
${blurRule('body.wpg-blur-chats.wpg-preview-only', CHAT_PREVIEW, 'calc(var(--wpg-blur) * .6)')}
${revealRule('.wpg-blur-chats.wpg-preview-only', CHAT_PREVIEW)}
${blurRule('body.wpg-hide-names', HEADER, 'var(--wpg-blur)')}
${revealRule('.wpg-hide-names', HEADER)}

/* Mesajlar varsayılan BULANIK doğar; yalnız son N mesaj .wpg-keep ile açılır.
   Böylece yukarı kaydırınca yüklenen eski mesajlar bir an bile açık görünmez.
   İsim modu (wpg-authors): satır yerine balonun parçaları bulanıklaşır; gönderen adına giden yol
   (.wpg-has-author) açık kalır, yoldaki kardeşler .wpg-bl ile bulanıklaşır. İşaretlenene dek
   balonun tamamı bulanık kalır. Balonsuz satırlar (sistem mesajı) tamamen bulanık. */
body.wpg-blur-msgs:not(.wpg-authors) #main [role="row"]:not(.wpg-keep) {
    filter: blur(calc(var(--wpg-blur) * .8)) !important;
    opacity: .6;
    transition: filter .1s ease-out .1s, opacity .1s ease-out .1s !important; /* kapanırken çok kısa bekle: titreme yok */
}
body.wpg-blur-msgs:not(.wpg-authors):not(.wpg-reveal-ctrl) #main [role="row"]:not(.wpg-keep):hover,
body.wpg-blur-msgs:not(.wpg-authors).wpg-reveal-ctrl.wpg-ctrl #main [role="row"]:not(.wpg-keep):hover,
body.wpg-blur-msgs:not(.wpg-authors).wpg-read-chat:not(.wpg-reveal-ctrl) #main:hover [role="row"]:not(.wpg-keep),
body.wpg-blur-msgs:not(.wpg-authors).wpg-read-chat.wpg-reveal-ctrl.wpg-ctrl #main:hover [role="row"]:not(.wpg-keep) {
    filter: none !important; opacity: 1 !important;
    transition: filter .06s ease-out, opacity .06s ease-out !important;
}
body.wpg-blur-msgs.wpg-authors #main [role="row"]:not(.wpg-keep) :is([data-testid="msg-container"]:not(.wpg-has-author), .wpg-bl),
body.wpg-blur-msgs.wpg-authors #main [role="row"]:not(.wpg-keep):not(:has([data-testid="msg-container"])) {
    filter: blur(calc(var(--wpg-blur) * .8)) !important;
    opacity: .6;
    transition: filter .1s ease-out .1s, opacity .1s ease-out .1s !important; /* kapanırken çok kısa bekle: titreme yok */
}
body.wpg-blur-msgs.wpg-authors:not(.wpg-reveal-ctrl) #main [role="row"]:not(.wpg-keep):hover :is([data-testid="msg-container"]:not(.wpg-has-author), .wpg-bl),
body.wpg-blur-msgs.wpg-authors.wpg-reveal-ctrl.wpg-ctrl #main [role="row"]:not(.wpg-keep):hover :is([data-testid="msg-container"]:not(.wpg-has-author), .wpg-bl),
body.wpg-blur-msgs.wpg-authors.wpg-read-chat:not(.wpg-reveal-ctrl) #main:hover [role="row"]:not(.wpg-keep) :is([data-testid="msg-container"]:not(.wpg-has-author), .wpg-bl),
body.wpg-blur-msgs.wpg-authors.wpg-read-chat.wpg-reveal-ctrl.wpg-ctrl #main:hover [role="row"]:not(.wpg-keep) :is([data-testid="msg-container"]:not(.wpg-has-author), .wpg-bl),
body.wpg-blur-msgs.wpg-authors:not(.wpg-reveal-ctrl) #main [role="row"]:not(.wpg-keep):not(:has([data-testid="msg-container"])):hover,
body.wpg-blur-msgs.wpg-authors.wpg-reveal-ctrl.wpg-ctrl #main [role="row"]:not(.wpg-keep):not(:has([data-testid="msg-container"])):hover,
body.wpg-blur-msgs.wpg-authors.wpg-read-chat:not(.wpg-reveal-ctrl) #main:hover [role="row"]:not(.wpg-keep):not(:has([data-testid="msg-container"])),
body.wpg-blur-msgs.wpg-authors.wpg-read-chat.wpg-reveal-ctrl.wpg-ctrl #main:hover [role="row"]:not(.wpg-keep):not(:has([data-testid="msg-container"])) {
    filter: none !important; opacity: 1 !important;
    transition: filter .06s ease-out, opacity .06s ease-out !important;
}

/* Medya (foto, GIF, çıkartma) varsayılan BULANIK doğar; yalnız ölçülüp küçük çıkanlar
   (emoji, tik, simge < 32 px) .wpg-small ile açık kalır. Yüklenmemiş GIF bir an bile açık görünmez. */
body.wpg-media #main [role="row"] :is(img, video, canvas, [style*="background-image"], [data-testid^="document-thumb"]):not(.wpg-small) {
    filter: blur(calc(var(--wpg-blur) * 1.6)) !important;
    transition: filter .1s ease-out .1s !important;
}
body.wpg-media:not(.wpg-reveal-ctrl) #main [role="row"]:hover :is(img, video, canvas, [style*="background-image"], [data-testid^="document-thumb"]):not(.wpg-small),
body.wpg-media.wpg-reveal-ctrl.wpg-ctrl #main [role="row"]:hover :is(img, video, canvas, [style*="background-image"], [data-testid^="document-thumb"]):not(.wpg-small),
body.wpg-media.wpg-read-chat:not(.wpg-reveal-ctrl) #main:hover [role="row"] :is(img, video, canvas, [style*="background-image"], [data-testid^="document-thumb"]):not(.wpg-small),
body.wpg-media.wpg-read-chat.wpg-reveal-ctrl.wpg-ctrl #main:hover [role="row"] :is(img, video, canvas, [style*="background-image"], [data-testid^="document-thumb"]):not(.wpg-small) {
    filter: none !important; transition: filter .06s ease-out !important;
}

body.wpg-panic #app,
body.wpg-unfocused #app {
    filter: blur(28px) !important;
    transition: none !important; /* gizleme anında: biri yaklaşınca yarım saniye bile görünmesin */
}
#wpg-badge {
    position: fixed; bottom: 14px; left: 50%; transform: translateX(-50%);
    z-index: 2147483647; pointer-events: none;
    font: 600 13px 'Segoe UI', sans-serif; color: #fff;
    background: rgba(0,168,132,.94); padding: 6px 14px; border-radius: 16px;
    opacity: 0; transition: opacity .2s ease;
}
#wpg-badge.show { opacity: 1; }
`;

    function injectStyle() {
        let s = document.getElementById('wpg-style');
        if (s && s.dataset.v === String(VERSION)) return;
        if (!s) {
            s = document.createElement('style');
            s.id = 'wpg-style';
            (document.head || document.documentElement).appendChild(s);
        }
        s.dataset.v = String(VERSION);
        s.textContent = CSS;
    }

    let timer = null;
    // MutationObserver geri çağrısı ekran çizilmeden önce koşar: yeni satırlar ilk karede doğru görünür.
    function schedule() { apply(); }

    function apply() {
        timer = null;
        if (!document.body) return;
        injectStyle();
        const b = document.body.classList;
        document.documentElement.style.setProperty('--wpg-blur', (settings.blurAmount | 0) + 'px');
        b.toggle('wpg-blur-chats', !!settings.blurChats);
        b.toggle('wpg-preview-only', !!settings.previewOnly);
        b.toggle('wpg-hide-names', !!settings.hideNames);
        b.toggle('wpg-media', !!settings.alwaysBlurMedia);
        b.toggle('wpg-reveal-ctrl', !!settings.revealWithCtrl);
        b.toggle('wpg-read-chat', !!settings.readWholeChat);
        b.toggle('wpg-authors', !!settings.showAuthors);
        b.toggle('wpg-panic', !!settings.panic);
        b.toggle('wpg-unfocused', !!settings.unfocused);
        b.toggle('wpg-blur-msgs', !!settings.blurMessages);

        const pane = document.querySelector('#main');
        if (!pane) return;
        const rows = pane.querySelectorAll('div[role="row"]');
        const keep = Math.max(0, settings.visibleMessages | 0);
        const cut = Math.max(0, rows.length - keep);
        // Yalnız değişen satırlara dokun: titreme olmaz.
        for (let i = 0; i < rows.length; i++) {
            const want = i >= cut;
            const c = rows[i].classList;
            if (c.contains('wpg-keep') !== want) c.toggle('wpg-keep', want);
            if (c.contains('wpg-msg-blur')) c.remove('wpg-msg-blur'); // eski sürümden kalan
        }
        if (settings.alwaysBlurMedia) markSmallMedia(pane);
        if (settings.showAuthors) markAuthors(pane);
    }

    // Emoji/simge gibi küçük görselleri ölç ve açık bırak. Boyutu henüz 0 olanlar (yükleniyor)
    // bulanık kalır ve yüklenince yeniden ölçülür.
    const MEDIA = 'img, video, canvas, [style*="background-image"]';
    function markSmallMedia(pane) {
        const els = pane.querySelectorAll(`[role="row"] :is(${MEDIA}):not([data-wpg-m])`);
        for (const el of els) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 && r.height === 0) continue; // henüz yüklenmedi
            el.setAttribute('data-wpg-m', '1');
            if (r.width < 32 && r.height < 32) el.classList.add('wpg-small');
        }
    }
    // Gönderen adını açık bırak: balondan isme giden yolun dışındaki her kardeşi bulanıklaştır.
    // Her değişimde yeniden doğrulanır: isim sonradan çizilirse ya da WhatsApp balonu yeniden
    // çizerse işaretler eskimez. Alıntılanan mesajdaki isim değil, gönderenin adı seçilir.
    function findAuthor(mc) {
        const all = mc.querySelectorAll('[data-testid="author"]');
        for (const a of all) if (!a.closest('[data-testid="quoted-message"]')) return a;
        return null;
    }
    function markAuthors(pane) {
        for (const mc of pane.querySelectorAll('[role="row"] [data-testid="msg-container"]')) {
            const author = findAuthor(mc);
            if (!author) {
                if (mc.classList.contains('wpg-has-author')) mc.classList.remove('wpg-has-author'); // balonun tamamı bulanık
                continue;
            }
            for (let node = author; node && node !== mc; node = node.parentElement) {
                if (node.classList.contains('wpg-bl')) node.classList.remove('wpg-bl'); // yol açık kalmalı
                const parent = node.parentElement;
                if (!parent) break;
                for (const sib of parent.children)
                    if (sib !== node && !sib.classList.contains('wpg-bl')) sib.classList.add('wpg-bl');
            }
            if (!mc.classList.contains('wpg-has-author')) mc.classList.add('wpg-has-author');
        }
    }

    const onMediaLoad = (e) => {
        const t = e.target;
        if (t && t.matches && t.matches('img, video') && t.closest('#main')) schedule();
    };
    document.addEventListener('load', onMediaLoad, true);
    document.addEventListener('loadedmetadata', onMediaLoad, true);

    let badgeTimer = null;
    function badge(text) {
        if (!document.body) return;
        let el = document.getElementById('wpg-badge');
        if (!el) {
            el = document.createElement('div');
            el.id = 'wpg-badge';
            document.body.appendChild(el);
        }
        el.textContent = text;
        el.classList.add('show');
        clearTimeout(badgeTimer);
        badgeTimer = setTimeout(() => el.classList.remove('show'), 1400);
    }

    function update(next, note) {
        Object.assign(settings, next || {});
        if (legacy) { try { legacy.update(next); } catch (e) { } }
        apply();
        if (note) badge(note);
    }

    // Ctrl takibi (revealWithCtrl için).
    const setCtrl = (on) => document.body && document.body.classList.toggle('wpg-ctrl', on);
    const onKey = (e) => setCtrl(e.ctrlKey);
    const onBlur = () => setCtrl(false);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    window.addEventListener('blur', onBlur);

    const observer = new MutationObserver(schedule);
    function start() {
        injectStyle();
        observer.observe(document.body, { childList: true, subtree: true });
        apply();
    }
    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start, { once: true });

    function teardown() {
        observer.disconnect();
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('keyup', onKey, true);
        window.removeEventListener('blur', onBlur);
        document.removeEventListener('load', onMediaLoad, true);
        document.removeEventListener('loadedmetadata', onMediaLoad, true);
        clearTimeout(timer); timer = null;
    }

    window.__wpg = { version: VERSION, update, apply, teardown, settings };

    // Ayarlar dışarıdan window.__wpg.update(...) ile gelir (yardımcı uygulama, CDP üzerinden).
    if (window.__WPG_INIT) update(window.__WPG_INIT);
})();
