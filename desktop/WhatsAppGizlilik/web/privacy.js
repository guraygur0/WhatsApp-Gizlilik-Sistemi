// WhatsApp Gizlilik — WebView2 içine enjekte edilen gizlilik katmanı.
// Ayarlar C# tarafından window.chrome.webview mesajlarıyla gelir.
(() => {
    if (window.__wpg) return;
    if (location.hostname !== 'web.whatsapp.com') return;

    const settings = {
        blurChats: true,
        blurMessages: true,
        visibleMessages: 5,
        blurAmount: 10,
        hideNames: false,
        panic: false,      // Tüm pencereyi blurla (kısayol)
        unfocused: false,  // Pencere odak dışındayken blur
    };

    const CSS = `
:root { --wpg-blur: 10px; }
body.wpg-blur-chats #pane-side,
body.wpg-blur-chats [aria-label="Chat list"],
body.wpg-blur-chats [aria-label="Sohbet listesi"] {
    filter: blur(var(--wpg-blur)) !important;
    transition: filter .25s ease !important;
}
body.wpg-blur-chats #pane-side:hover,
body.wpg-blur-chats [aria-label="Chat list"]:hover,
body.wpg-blur-chats [aria-label="Sohbet listesi"]:hover { filter: none !important; }

.wpg-msg-blur {
    filter: blur(calc(var(--wpg-blur) * .8)) !important;
    opacity: .6;
    transition: filter .25s ease, opacity .25s ease !important;
}
.wpg-msg-blur:hover { filter: none !important; opacity: 1 !important; }

body.wpg-hide-names #main header span[dir="auto"],
body.wpg-hide-names #main header img {
    filter: blur(var(--wpg-blur)) !important;
    transition: filter .25s ease !important;
}
body.wpg-hide-names #main header:hover span[dir="auto"],
body.wpg-hide-names #main header:hover img { filter: none !important; }

body.wpg-panic #app,
body.wpg-unfocused #app {
    filter: blur(24px) !important;
    transition: filter .15s ease !important;
}
#wpg-badge {
    position: fixed; bottom: 10px; left: 50%; transform: translateX(-50%);
    z-index: 2147483647; pointer-events: none;
    font: 600 13px 'Segoe UI', sans-serif; color: #fff;
    background: rgba(0,168,132,.92); padding: 6px 14px; border-radius: 16px;
    opacity: 0; transition: opacity .2s ease;
}
#wpg-badge.show { opacity: 1; }
`;

    function injectStyle() {
        if (document.getElementById('wpg-style')) return;
        const s = document.createElement('style');
        s.id = 'wpg-style';
        s.textContent = CSS;
        (document.head || document.documentElement).appendChild(s);
    }

    let timer = null;
    function schedule() {
        if (timer) clearTimeout(timer);
        timer = setTimeout(apply, 120);
    }

    function apply() {
        timer = null;
        if (!document.body) return;
        injectStyle();
        const b = document.body.classList;
        document.documentElement.style.setProperty('--wpg-blur', settings.blurAmount + 'px');
        b.toggle('wpg-blur-chats', !!settings.blurChats);
        b.toggle('wpg-hide-names', !!settings.hideNames);
        b.toggle('wpg-panic', !!settings.panic);
        b.toggle('wpg-unfocused', !!settings.unfocused);

        const pane = document.querySelector('#main');
        if (!pane) return;
        const rows = Array.from(pane.querySelectorAll('div[role="row"]'));
        const keep = Math.max(0, settings.visibleMessages | 0);
        const cut = settings.blurMessages ? Math.max(0, rows.length - keep) : 0;
        // Yalnızca değişen satırlara dokun: titreme olmaz.
        rows.forEach((row, i) => {
            const want = i < cut;
            if (row.classList.contains('wpg-msg-blur') !== want) row.classList.toggle('wpg-msg-blur', want);
        });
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
        apply();
        if (note) badge(note);
    }

    const observer = new MutationObserver(schedule);
    function start() {
        injectStyle();
        observer.observe(document.body, { childList: true, subtree: true });
        apply();
    }
    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start, { once: true });

    window.__wpg = { update, apply, settings };

    // Ayarlar dışarıdan window.__wpg.update(...) ile gelir (yardımcı uygulama, CDP üzerinden).
    if (window.__WPG_INIT) update(window.__WPG_INIT);
})();
