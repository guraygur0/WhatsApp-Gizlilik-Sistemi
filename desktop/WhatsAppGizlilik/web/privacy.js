// WhatsApp Gizlilik — resmi WhatsApp Desktop'ın (WebView2) sayfasına yerleştirilen gizlilik katmanı.
// Ayarlar yardımcı uygulamadan CDP ile window.__wpg.update(...) çağrısıyla gelir.
// Seçiciler gerçek WhatsApp Desktop 2.2647 sayfasında ölçüldü (data-testid öncelikli, eski seçiciler yedek).
(() => {
    const VERSION = 14;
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
        exemptSelf: true,       // true: "Kendine mesaj" sohbeti hiç bulanıklaşmaz
        blurElsewhere: true,    // true: Medya penceresi, yıldızlı mesajlar, arama, bilgi paneli, görüntüleyici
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
        ` { filter: blur(${amount}) !important; transition: filter var(--wpg-hide) !important; }`;

    // Açma: varsayılan fareyle üzerine gelince; revealWithCtrl açıksa yalnız Ctrl basılıyken.
    const revealRule = (scope, sels) =>
        sels.map(s => `body:not(.wpg-reveal-ctrl)${scope} ${s}:hover, body.wpg-reveal-ctrl.wpg-ctrl${scope} ${s}:hover`).join(',\n') +
        ' { filter: none !important; transition: filter var(--wpg-show) !important; }';

    const CSS = `
:root {
    --wpg-blur: 10px;
    --wpg-hide: .17s cubic-bezier(.2, .7, .3, 1) .02s; /* kapanma: yumuşak; kısa bekleme fare geçerken titremeyi önler */
    --wpg-show: .1s ease-out;        /* açılma: okumayı bekletmeyecek kadar hızlı */
}
${blurRule('body.wpg-blur-chats:not(.wpg-preview-only)', CHAT_FULL, 'var(--wpg-blur)')}
${revealRule('.wpg-blur-chats:not(.wpg-preview-only)', CHAT_FULL)}
${blurRule('body.wpg-blur-chats.wpg-preview-only', CHAT_PREVIEW, 'calc(var(--wpg-blur) * .6)')}
${revealRule('.wpg-blur-chats.wpg-preview-only', CHAT_PREVIEW)}
${blurRule('body.wpg-hide-names', HEADER, 'var(--wpg-blur)')}
${revealRule('.wpg-hide-names', HEADER)}

/* Mesajlar varsayılan BULANIK doğar; yalnız son N mesaj [data-wpg-keep] ile açılır.
   Böylece yukarı kaydırınca yüklenen eski mesajlar bir an bile açık görünmez.
   İsim modu (wpg-authors): satır yerine balonun parçaları bulanıklaşır; gönderen adına giden yol
   ([data-wpg-has-author]) açık kalır, yoldaki kardeşler [data-wpg-bl] ile bulanıklaşır. İşaretlenene dek
   balonun tamamı bulanık kalır. Balonsuz satırlar (sistem mesajı) tamamen bulanık. */
body.wpg-blur-msgs:not(.wpg-self):not(.wpg-authors) #main [role="row"]:not([data-wpg-keep]) {
    filter: blur(calc(var(--wpg-blur) * .8)) !important;
    opacity: .6;
    transition: filter var(--wpg-hide), opacity var(--wpg-hide) !important; /* kapanırken çok kısa bekle: titreme yok */
}
body.wpg-blur-msgs:not(.wpg-self):not(.wpg-authors):not(.wpg-reveal-ctrl) #main [role="row"]:not([data-wpg-keep]):hover,
body.wpg-blur-msgs:not(.wpg-self):not(.wpg-authors).wpg-reveal-ctrl.wpg-ctrl #main [role="row"]:not([data-wpg-keep]):hover,
body.wpg-blur-msgs:not(.wpg-self):not(.wpg-authors).wpg-read-chat:not(.wpg-reveal-ctrl) #main:hover [role="row"]:not([data-wpg-keep]),
body.wpg-blur-msgs:not(.wpg-self):not(.wpg-authors).wpg-read-chat.wpg-reveal-ctrl.wpg-ctrl #main:hover [role="row"]:not([data-wpg-keep]) {
    filter: none !important; opacity: 1 !important;
    transition: filter var(--wpg-show), opacity var(--wpg-show) !important;
}
body.wpg-blur-msgs:not(.wpg-self).wpg-authors #main [role="row"]:not([data-wpg-keep]) :is([data-testid="msg-container"]:not([data-wpg-has-author]), [data-wpg-bl]),
body.wpg-blur-msgs:not(.wpg-self).wpg-authors #main [role="row"]:not([data-wpg-keep]):not(:has([data-testid="msg-container"])) {
    filter: blur(calc(var(--wpg-blur) * .8)) !important;
    opacity: .6;
    transition: filter var(--wpg-hide), opacity var(--wpg-hide) !important; /* kapanırken çok kısa bekle: titreme yok */
}
body.wpg-blur-msgs:not(.wpg-self).wpg-authors:not(.wpg-reveal-ctrl) #main [role="row"]:not([data-wpg-keep]):hover :is([data-testid="msg-container"]:not([data-wpg-has-author]), [data-wpg-bl]),
body.wpg-blur-msgs:not(.wpg-self).wpg-authors.wpg-reveal-ctrl.wpg-ctrl #main [role="row"]:not([data-wpg-keep]):hover :is([data-testid="msg-container"]:not([data-wpg-has-author]), [data-wpg-bl]),
body.wpg-blur-msgs:not(.wpg-self).wpg-authors.wpg-read-chat:not(.wpg-reveal-ctrl) #main:hover [role="row"]:not([data-wpg-keep]) :is([data-testid="msg-container"]:not([data-wpg-has-author]), [data-wpg-bl]),
body.wpg-blur-msgs:not(.wpg-self).wpg-authors.wpg-read-chat.wpg-reveal-ctrl.wpg-ctrl #main:hover [role="row"]:not([data-wpg-keep]) :is([data-testid="msg-container"]:not([data-wpg-has-author]), [data-wpg-bl]),
body.wpg-blur-msgs:not(.wpg-self).wpg-authors:not(.wpg-reveal-ctrl) #main [role="row"]:not([data-wpg-keep]):not(:has([data-testid="msg-container"])):hover,
body.wpg-blur-msgs:not(.wpg-self).wpg-authors.wpg-reveal-ctrl.wpg-ctrl #main [role="row"]:not([data-wpg-keep]):not(:has([data-testid="msg-container"])):hover,
body.wpg-blur-msgs:not(.wpg-self).wpg-authors.wpg-read-chat:not(.wpg-reveal-ctrl) #main:hover [role="row"]:not([data-wpg-keep]):not(:has([data-testid="msg-container"])),
body.wpg-blur-msgs:not(.wpg-self).wpg-authors.wpg-read-chat.wpg-reveal-ctrl.wpg-ctrl #main:hover [role="row"]:not([data-wpg-keep]):not(:has([data-testid="msg-container"])) {
    filter: none !important; opacity: 1 !important;
    transition: filter var(--wpg-show), opacity var(--wpg-show) !important;
}

/* Alıntı kutusu eski bir mesajı tekrar gösterir: açık kalan son mesajlarda ve yanıt yazarken
   yazma alanının üstünde de bulanık. Alıntılanan kişinin adı, gönderen adı gibi açık kalır. */
body.wpg-blur-msgs:not(.wpg-self) #main :is([data-testid="quoted-message"]:not([data-wpg-q-author]), [data-wpg-q-author] [data-wpg-ql]) {
    filter: blur(calc(var(--wpg-blur) * .8)) !important;
    transition: filter var(--wpg-hide) !important;
}
body.wpg-blur-msgs:not(.wpg-self):not(.wpg-reveal-ctrl) #main :is([role="row"], footer):hover :is([data-testid="quoted-message"]:not([data-wpg-q-author]), [data-wpg-q-author] [data-wpg-ql]),
body.wpg-blur-msgs:not(.wpg-self).wpg-reveal-ctrl.wpg-ctrl #main :is([role="row"], footer):hover :is([data-testid="quoted-message"]:not([data-wpg-q-author]), [data-wpg-q-author] [data-wpg-ql]),
body.wpg-blur-msgs:not(.wpg-self).wpg-read-chat:not(.wpg-reveal-ctrl) #main:hover :is([data-testid="quoted-message"]:not([data-wpg-q-author]), [data-wpg-q-author] [data-wpg-ql]),
body.wpg-blur-msgs:not(.wpg-self).wpg-read-chat.wpg-reveal-ctrl.wpg-ctrl #main:hover :is([data-testid="quoted-message"]:not([data-wpg-q-author]), [data-wpg-q-author] [data-wpg-ql]) {
    filter: none !important; transition: filter var(--wpg-show) !important;
}

/* Başlığın altındaki şerit (sabitlenmiş mesaj): mesaj metnini satırların dışında gösterir. */
body.wpg-blur-msgs:not(.wpg-self) #main [data-testid="conversation-subheader"] {
    filter: blur(calc(var(--wpg-blur) * .8)) !important;
    transition: filter var(--wpg-hide) !important;
}
body.wpg-blur-msgs:not(.wpg-self):not(.wpg-reveal-ctrl) #main [data-testid="conversation-subheader"]:hover,
body.wpg-blur-msgs:not(.wpg-self).wpg-reveal-ctrl.wpg-ctrl #main [data-testid="conversation-subheader"]:hover,
body.wpg-blur-msgs:not(.wpg-self).wpg-read-chat:not(.wpg-reveal-ctrl) #main:hover [data-testid="conversation-subheader"],
body.wpg-blur-msgs:not(.wpg-self).wpg-read-chat.wpg-reveal-ctrl.wpg-ctrl #main:hover [data-testid="conversation-subheader"] {
    filter: none !important; transition: filter var(--wpg-show) !important;
}

/* Medya (foto, GIF, çıkartma) varsayılan BULANIK doğar; yalnız ölçülüp küçük çıkanlar
   (emoji, tik, simge < 32 px) [data-wpg-small] ile açık kalır. Yüklenmemiş GIF bir an bile açık görünmez. */
body.wpg-media:not(.wpg-self) #main [role="row"] :is(img, video, canvas, [style*="background-image"], [data-testid^="document-thumb"]):not([data-wpg-small]) {
    filter: blur(calc(var(--wpg-blur) * 1.6)) !important;
    transition: filter var(--wpg-hide) !important;
}
body.wpg-media:not(.wpg-self):not(.wpg-reveal-ctrl) #main [role="row"]:hover :is(img, video, canvas, [style*="background-image"], [data-testid^="document-thumb"]):not([data-wpg-small]),
body.wpg-media:not(.wpg-self).wpg-reveal-ctrl.wpg-ctrl #main [role="row"]:hover :is(img, video, canvas, [style*="background-image"], [data-testid^="document-thumb"]):not([data-wpg-small]),
body.wpg-media:not(.wpg-self).wpg-read-chat:not(.wpg-reveal-ctrl) #main:hover [role="row"] :is(img, video, canvas, [style*="background-image"], [data-testid^="document-thumb"]):not([data-wpg-small]),
body.wpg-media:not(.wpg-self).wpg-read-chat.wpg-reveal-ctrl.wpg-ctrl #main:hover [role="row"] :is(img, video, canvas, [style*="background-image"], [data-testid^="document-thumb"]):not([data-wpg-small]) {
    filter: none !important; transition: filter var(--wpg-show) !important;
}


/* Sohbet dışı ekranlar: Medya penceresi (tüm sohbetlerin medyası), yıldızlı mesajlar, sohbet içi arama,
   kişi/grup bilgisi, durum. Tam ekran görüntüleyici açık kalır. Yuvarlak resimler (profil fotoğrafı) açık kalır. */
body.wpg-elsewhere :is([data-testid^="drawer"], [role="dialog"], [data-testid*="media-viewer"], [data-testid="media-hub-modal"]) [data-testid="msg-container"]:not(#main *),
body.wpg-elsewhere :is([data-testid^="drawer"], [role="dialog"], [data-testid*="media-viewer"], [data-testid="media-hub-modal"]) [data-testid="cell-frame-secondary"]:not(#main *),
body.wpg-elsewhere :is([data-testid^="drawer"], [role="dialog"], [data-testid*="media-viewer"], [data-testid="media-hub-modal"]) :is(img, video, canvas, [style*="background-image"]):not([data-wpg-small]):not(#main *):not(#pane-side *),
body.wpg-elsewhere [data-testid="media-hub-modal"] :is([role="listitem"], [role="row"], [data-testid^="list-item-"]) {
    filter: blur(var(--wpg-blur)) !important;
    transition: filter var(--wpg-hide) !important;
}
body.wpg-elsewhere:not(.wpg-reveal-ctrl) :is([data-testid^="drawer"], [role="dialog"], [data-testid*="media-viewer"], [data-testid="media-hub-modal"]) [data-testid="msg-container"]:not(#main *):hover, body.wpg-elsewhere.wpg-reveal-ctrl.wpg-ctrl :is([data-testid^="drawer"], [role="dialog"], [data-testid*="media-viewer"], [data-testid="media-hub-modal"]) [data-testid="msg-container"]:not(#main *):hover,
body.wpg-elsewhere:not(.wpg-reveal-ctrl) :is([data-testid^="drawer"], [role="dialog"], [data-testid*="media-viewer"], [data-testid="media-hub-modal"]) [data-testid="cell-frame-secondary"]:not(#main *):hover, body.wpg-elsewhere.wpg-reveal-ctrl.wpg-ctrl :is([data-testid^="drawer"], [role="dialog"], [data-testid*="media-viewer"], [data-testid="media-hub-modal"]) [data-testid="cell-frame-secondary"]:not(#main *):hover,
body.wpg-elsewhere:not(.wpg-reveal-ctrl) :is([data-testid^="drawer"], [role="dialog"], [data-testid*="media-viewer"], [data-testid="media-hub-modal"]) :is(img, video, canvas, [style*="background-image"]):not([data-wpg-small]):not(#main *):not(#pane-side *):hover, body.wpg-elsewhere.wpg-reveal-ctrl.wpg-ctrl :is([data-testid^="drawer"], [role="dialog"], [data-testid*="media-viewer"], [data-testid="media-hub-modal"]) :is(img, video, canvas, [style*="background-image"]):not([data-wpg-small]):not(#main *):not(#pane-side *):hover,
body.wpg-elsewhere:not(.wpg-reveal-ctrl) [data-testid="media-hub-modal"] :is([role="listitem"], [role="row"], [data-testid^="list-item-"]):hover, body.wpg-elsewhere.wpg-reveal-ctrl.wpg-ctrl [data-testid="media-hub-modal"] :is([role="listitem"], [role="row"], [data-testid^="list-item-"]):hover {
    filter: none !important; transition: filter var(--wpg-show) !important;
}
/* Tam ekran görüntüleyici: fotoğrafı/videoyu kendin açtın, ana görüntü ve oynatıcı hep net. */
body.wpg-elsewhere [data-testid*="media-viewer"] :is(img, video, canvas, [style*="background-image"]):not([data-wpg-small]):not(#main *):not(#pane-side *) {
    filter: none !important; transition: none !important;
}

/* #app adına değil gövdenin tüm çocuklarına bağlı: WhatsApp kök öğeyi değiştirse de, dışarıya
   pencere açsa da panik örter. */
body > :not(#wpg-badge) { transition: filter .15s cubic-bezier(.2, .7, .3, 1); }
body.wpg-panic > :not(#wpg-badge),
body.wpg-unfocused > :not(#wpg-badge) { filter: blur(28px) !important; }
/* Panik anında kapanır: biri yaklaşınca yarım saniye bile görünmesin. Pencere görünmüyorken de geçiş yok:
   Windows arka planda animasyonu durdurur, sayfa yarı açık kalabilirdi. */
body.wpg-panic > :not(#wpg-badge),
body.wpg-hidden > :not(#wpg-badge) { transition: none !important; }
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

    // İşaretler öznitelik olarak tutulur: WhatsApp (React) className'i baştan yazınca silinmez.
    // Yalnız değişince yazılır.
    function mark(el, name, on) {
        const a = 'data-wpg-' + name;
        if (el.hasAttribute(a) !== on) el.toggleAttribute(a, on);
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
        b.toggle('wpg-elsewhere', !!settings.blurElsewhere);
        b.toggle('wpg-self', !!settings.exemptSelf && !!document.querySelector('#main header [data-testid="you-label"]'));
        if (settings.blurElsewhere) markSmallMedia(document, ZONE_MEDIA);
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
            mark(rows[i], 'keep', want);
        }
        if (settings.alwaysBlurMedia) markSmallMedia(pane);
        if (settings.showAuthors) markAuthors(pane);
        markQuotes(pane);
    }

    // Emoji/simge gibi küçük görselleri ölç ve açık bırak. Boyutu henüz 0 olanlar (yükleniyor)
    // bulanık kalır ve yüklenince yeniden ölçülür.
    const MEDIA = 'img, video, canvas, [style*="background-image"]';
    const ROW_MEDIA = `[role="row"] :is(${MEDIA})`;
    const ZONE_MEDIA = `:is([data-testid^="drawer"], [role="dialog"], [data-testid*="media-viewer"], [data-testid="media-hub-modal"]) :is(${MEDIA})`;
    // Emoji/simge gibi küçük görselleri ve yuvarlak profil resimlerini ölç, açık bırak.
    // Boyutu henüz 0 olanlar (yükleniyor) bulanık kalır ve yüklenince yeniden ölçülür.
    function markSmallMedia(root, sel = ROW_MEDIA) {
        for (const el of root.querySelectorAll(`${sel}:not([data-wpg-m])`)) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 && r.height === 0) continue;
            el.setAttribute('data-wpg-m', '1');
            const round = Math.abs(r.width - r.height) < 2 && isRound(el);
            mark(el, 'small', (r.width < 32 && r.height < 32) || round);
        }
    }
    function isRound(el) {
        for (let e = el, i = 0; e && i < 4; e = e.parentElement, i++) {
            const br = getComputedStyle(e).borderRadius;
            if (br.includes('50%') || parseFloat(br) >= Math.min(e.offsetWidth, e.offsetHeight) / 2 - 1) return true;
        }
        return false;
    }
    const onMediaLoad = (e) => {
        const t = e.target;
        if (!t || !t.matches || !t.matches('img, video')) return;
        // Aynı öğe küçük bir yer tutucudan gerçek fotoğrafa dönmüş olabilir: eski ölçüme güvenme.
        t.removeAttribute('data-wpg-m');
        mark(t, 'small', false);
        schedule();
    };
    document.addEventListener('load', onMediaLoad, true);
    document.addEventListener('loadedmetadata', onMediaLoad, true);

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
                mark(mc, 'has-author', false); // balonun tamamı bulanık
                continue;
            }
            openPath(mc, author, 'bl');
            mark(mc, 'has-author', true);
        }
    }
    // root'tan name'e giden yol açık kalır, yoldaki kardeşler işaretlenir.
    function openPath(root, name, attr) {
        for (let node = name; node && node !== root; node = node.parentElement) {
            mark(node, attr, false);
            const parent = node.parentElement;
            if (!parent) break;
            for (const sib of parent.children)
                if (sib !== node) mark(sib, attr, true);
        }
    }
    // Alıntı kutusu: adı yoksa ya da isimler gizliyse tamamı bulanık kalır.
    function markQuotes(pane) {
        for (const q of pane.querySelectorAll('[data-testid="quoted-message"]')) {
            const author = settings.showAuthors ? q.querySelector('[data-testid="author"]') : null;
            if (author) openPath(q, author, 'ql');
            mark(q, 'q-author', !!author);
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

    const onVisibility = () => document.body && document.body.classList.toggle('wpg-hidden', document.hidden);
    document.addEventListener('visibilitychange', onVisibility);

    const observer = new MutationObserver(schedule);
    function start() {
        injectStyle();
        observer.observe(document.body, { childList: true, subtree: true });
        onVisibility();
        apply();
    }
    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start, { once: true });

    function teardown() {
        observer.disconnect();
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('keyup', onKey, true);
        window.removeEventListener('blur', onBlur);
        document.removeEventListener('visibilitychange', onVisibility);
        document.removeEventListener('load', onMediaLoad, true);
        document.removeEventListener('loadedmetadata', onMediaLoad, true);
        clearTimeout(timer); timer = null;
    }

    // Sağlık kontrolü: WhatsApp arayüzü değişip koruma sessizce bozulduysa sorunları döndürür.
    // Yalnız yapı sayılır, metin okunmaz.
    function health() {
        const p = [];
        if (!document.getElementById('wpg-style')) p.push('stil yüklenmemiş');
        const loggedIn = !!document.querySelector('#side, [data-testid="chat-list"]');
        if (loggedIn && settings.blurChats && !document.querySelector('#pane-side'))
            p.push('sohbet listesi bulunamadı (#pane-side)');
        // Panik gerçekten örtüyor mu? Açıkken sayfanın kökünde bulanıklık olmalı.
        if (settings.panic || settings.unfocused) {
            const root = [...document.body.children].find(e => e.contains(document.querySelector('#pane-side, #main')));
            if (root && !getComputedStyle(root).filter.startsWith('blur')) p.push('panik katmanı sayfayı örtmüyor');
        }
        const main = document.querySelector('#main');
        if (main) {
            const msgs = main.querySelectorAll('[data-testid^="conv-msg-"]');
            const loose = [...msgs].filter(m => !m.closest('[role="row"]')).length;
            if (loose) p.push(`${loose} mesaj satır dışında (role=row değişmiş)`);
            const rows = main.querySelectorAll('[role="row"]').length;
            if (msgs.length === 0 && rows === 0 && main.querySelector('[data-testid="conversation-panel-wrapper"] [tabindex]'))
                p.push('açık sohbette mesaj satırı bulunamadı');
            // Alıntı kutusu adını değiştirdiyse renk çubuğu tek başına kalır.
            if ([...main.querySelectorAll('[data-testid="quoted-message-color-bar"]')].some(e => !e.closest('[data-testid="quoted-message"]')))
                p.push('alıntı kutusu tanınmadı');
            if (settings.blurMessages && !document.body.classList.contains('wpg-self')) {
                const keep = Math.max(0, settings.visibleMessages | 0);
                const all = main.querySelectorAll('[role="row"]');
                if (all.length > keep && !settings.panic && !settings.unfocused) {
                    const r = all[0];
                    if (!r.matches(':hover') && !main.matches(':hover')) {
                        const target = settings.showAuthors ? (r.querySelector('[data-testid="msg-container"]') || r) : r;
                        let blurred = false;
                        for (let e = target; e && e !== main; e = e.parentElement) if (getComputedStyle(e).filter.startsWith('blur')) { blurred = true; break; }
                        if (!blurred && !target.querySelector('[data-wpg-bl]')) p.push('eski mesaj bulanık değil');
                    }
                }
            }
        }
        return { ok: p.length === 0, problems: p, version: VERSION };
    }

    window.__wpg = { version: VERSION, update, apply, teardown, settings, health };

    // Ayarlar dışarıdan window.__wpg.update(...) ile gelir (yardımcı uygulama, CDP üzerinden).
    if (window.__WPG_INIT) update(window.__WPG_INIT);
})();
