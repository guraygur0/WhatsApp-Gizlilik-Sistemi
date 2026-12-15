// WhatsApp Gizlilik — resmi WhatsApp Desktop'ın (WebView2) sayfasına yerleştirilen gizlilik katmanı.
// Ayarlar yardımcı uygulamadan CDP ile window.__wpg.update(...) çağrısıyla gelir.
// Seçiciler gerçek WhatsApp Desktop 2.2647 sayfasında ölçüldü (data-testid öncelikli, eski seçiciler yedek).
(() => {
    const VERSION = 4;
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
        ` { filter: blur(${amount}) !important; transition: filter .2s ease !important; }`;

    // Açma: varsayılan fareyle üzerine gelince; revealWithCtrl açıksa yalnız Ctrl basılıyken.
    const revealRule = (scope, sels) =>
        sels.map(s => `body:not(.wpg-reveal-ctrl)${scope} ${s}:hover, body.wpg-reveal-ctrl.wpg-ctrl${scope} ${s}:hover`).join(',\n') +
        ' { filter: none !important; }';

    const CSS = `
:root { --wpg-blur: 10px; }
${blurRule('body.wpg-blur-chats:not(.wpg-preview-only)', CHAT_FULL, 'var(--wpg-blur)')}
${revealRule('.wpg-blur-chats:not(.wpg-preview-only)', CHAT_FULL)}
${blurRule('body.wpg-blur-chats.wpg-preview-only', CHAT_PREVIEW, 'calc(var(--wpg-blur) * .6)')}
${revealRule('.wpg-blur-chats.wpg-preview-only', CHAT_PREVIEW)}
${blurRule('body.wpg-hide-names', HEADER, 'var(--wpg-blur)')}
${revealRule('.wpg-hide-names', HEADER)}

/* Kapanırken kısa bekle (mesajlar arası boşlukta titremesin), açılırken anında. */
body .wpg-msg-blur {
    filter: blur(calc(var(--wpg-blur) * .8)) !important;
    opacity: .6;
    transition: filter .25s ease .35s, opacity .25s ease .35s !important;
}
body:not(.wpg-reveal-ctrl) .wpg-msg-blur:hover,
body.wpg-reveal-ctrl.wpg-ctrl .wpg-msg-blur:hover,
body.wpg-read-chat:not(.wpg-reveal-ctrl) #main:hover .wpg-msg-blur,
body.wpg-read-chat.wpg-reveal-ctrl.wpg-ctrl #main:hover .wpg-msg-blur {
    filter: none !important; opacity: 1 !important;
    transition: filter .12s ease, opacity .12s ease !important;
}

body.wpg-media #main [role="row"] img,
body.wpg-media #main [role="row"] video,
body.wpg-media #main [role="row"] canvas {
    filter: blur(calc(var(--wpg-blur) * 1.6)) !important;
    transition: filter .2s ease !important;
}
body.wpg-media:not(.wpg-reveal-ctrl) #main [role="row"]:hover img,
body.wpg-media:not(.wpg-reveal-ctrl) #main [role="row"]:hover video,
body.wpg-media:not(.wpg-reveal-ctrl) #main [role="row"]:hover canvas,
body.wpg-media.wpg-reveal-ctrl.wpg-ctrl #main [role="row"]:hover img,
body.wpg-media.wpg-reveal-ctrl.wpg-ctrl #main [role="row"]:hover video,
body.wpg-media.wpg-reveal-ctrl.wpg-ctrl #main [role="row"]:hover canvas { filter: none !important; }

body.wpg-panic #app,
body.wpg-unfocused #app {
    filter: blur(28px) !important;
    transition: filter .12s ease !important;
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
    function schedule() {
        if (timer) return;              // birikmiş değişiklikleri tek seferde işle
        timer = setTimeout(apply, 120);
    }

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
        b.toggle('wpg-panic', !!settings.panic);
        b.toggle('wpg-unfocused', !!settings.unfocused);

        const pane = document.querySelector('#main');
        if (!pane) return;
        const rows = pane.querySelectorAll('div[role="row"]');
        const keep = Math.max(0, settings.visibleMessages | 0);
        const cut = settings.blurMessages ? Math.max(0, rows.length - keep) : 0;
        // Yalnız değişen satırlara dokun: titreme olmaz.
        for (let i = 0; i < rows.length; i++) {
            const want = i < cut;
            if (rows[i].classList.contains('wpg-msg-blur') !== want) rows[i].classList.toggle('wpg-msg-blur', want);
        }
    }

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
        clearTimeout(timer); timer = null;
    }

    window.__wpg = { version: VERSION, update, apply, teardown, settings };

    // Ayarlar dışarıdan window.__wpg.update(...) ile gelir (yardımcı uygulama, CDP üzerinden).
    if (window.__WPG_INIT) update(window.__WPG_INIT);
})();
