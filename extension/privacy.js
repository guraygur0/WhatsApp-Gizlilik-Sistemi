// WhatsApp Gizlilik — resmi WhatsApp Desktop'ın (WebView2) sayfasına yerleştirilen gizlilik katmanı.
// Ayarlar yardımcı uygulamadan CDP ile window.__wpg.update(...) çağrısıyla gelir.
// Seçiciler gerçek WhatsApp Desktop sayfasında ölçüldü; açılıp ölçülemeyen ekranlar (arşiv, kilitli
// sohbetler, mini oynatıcı) WhatsApp'ın kendi arayüz kodundan okundu.
(() => {
    const VERSION = 27;
    if (location.hostname !== 'web.whatsapp.com') return;
    if (window.__wpg && window.__wpg.version === VERSION) return;
    // Eski sürüm sayfada kaldıysa sök: güncelleme yeniden yükleme gerektirmesin.
    if (window.__wpg && window.__wpg.teardown) { try { window.__wpg.teardown(); } catch (e) { } }

    const settings = {
        blurChats: true,        // sohbet listesi (ve sol sütunda açılan arşiv, aramalar, yeni sohbet…)
        previewOnly: false,     // true: listede yalnız mesaj önizlemeleri (isimler görünür)
        blurMessages: true,     // eski mesajlar
        visibleMessages: 5,
        closeOnLeave: true,     // true: imleç WhatsApp'tan çıkınca ya da sol sütuna geçince son mesajlar da kapanır
        alwaysBlurMedia: true,  // görünür mesajlardaki fotoğraf/video da bulanık
        blurAmount: 10,
        hideNames: false,       // açık sohbetin başlığı (isim + foto)
        revealWithCtrl: false,  // true: yalnız Ctrl basılıyken üzerine gelince açılır
        readWholeChat: true,    // true: fare sohbet alanındayken tüm mesajlar açılır (okuma modu)
        showAuthors: true,      // true: bulanık mesajlarda gönderen adı (ve balon dışı profil resmi) açık
        exemptSelf: true,       // true: "Kendine mesaj" sohbeti hiç bulanıklaşmaz
        blurElsewhere: true,    // true: Medya penceresi, yıldızlı mesajlar, arama, bilgi paneli
        panic: false,
        unfocused: false,       // true: WhatsApp arkada; düzen görünür, bütün içerik (yazı, isim, medya) bulanık
        typingHold: 10000,      // imleç dışarıdayken yazınca son mesajlar bu kadar ms açık kalır
        fallbackAfter: 1500,    // sayfa yapısı bu kadar ms tanınmazsa yedek koruma devreye girer
    };

    // ---- Stil ---------------------------------------------------------------------------------
    // Durum <html data-wpg-…> özniteliklerinde: <body> henüz yokken de çalışır ve WhatsApp gövdenin
    // sınıflarını baştan yazınca (tema değişimi) silinmez.

    const on = (...flags) => 'html' + flags.map(f => f[0] === '!' ? `:not([data-wpg-${f.slice(1)}])` : `[data-wpg-${f}]`).join('');
    const rule = (sels, body) => `${sels.join(',\n')} { ${body} }\n`;
    const blur = (amount, dim) => `filter: blur(${amount}) !important; ${dim ? 'opacity: .6; ' : ''}`
        + `transition: filter var(--wpg-hide)${dim ? ', opacity var(--wpg-hide)' : ''} !important;`;
    const clear = (dim) => `filter: none !important; ${dim ? 'opacity: 1 !important; ' : ''}`
        + `transition: filter var(--wpg-show)${dim ? ', opacity var(--wpg-show)' : ''} !important;`;

    // Kendi üstüne gelince açılan bölgeler. "open": imleç pencerede ve (istenmişse) Ctrl basılı.
    const zone = (when, sels, amount) =>
        rule(sels.map(s => `${on(...when)} ${s}`), blur(amount))
        + rule(sels.map(s => `${on(...when, 'open')} ${s}:hover`), clear());

    // Sohbet alanındaki parçalar: host (satır, şerit…) üstündeyken, okuma modunda ise imleç sohbetin
    // herhangi bir yerindeyken açılır. loose: host dışında da bulanık.
    const chat = (when, host, inner, amount, { dim = false, loose = false } = {}) =>
        rule([`${on(...when)} #main ${loose ? '' : host} ${inner}`], blur(amount, dim))
        + rule([`${on(...when, 'open')} #main ${host}:hover ${inner}`,
                `${on(...when, 'open', 'read', 'chatting')} #main ${host} ${inner}`], clear(dim));

    const BUBBLE = '[data-testid="msg-container"]';
    const ROW = '[role="row"]';
    const OLD = `${ROW}:not([data-wpg-keep])`;
    const MEDIA = 'img, video, canvas, [style*="background-image"], [data-testid="chat_thread_gif_thumb_image"]';
    const QUOTE = ':is([data-testid="quoted-message"]:not([data-wpg-q-author]), [data-wpg-q-author] [data-wpg-ql])';
    const VIEWER = '[data-testid*="media-viewer"]';
    // "Sohbetler", "Arşivlenmiş" gibi ekran başlıkları: sabit arayüz yazısı, hiç bulanıklaşmaz.
    const TITLE = ':is([data-testid="drawer-title-body"], [data-testid="contact-info-header"], [data-testid="group-info-header"])';
    // Sohbet seçilmemişken sağdaki karşılama ekranı: yalnız tanıtım yazısı.
    const WELCOME = ':is([data-testid="empty-state-drawer"], [data-testid="intro-panel"])';
    const SCREENS = `:is([data-testid^="drawer"]:not(${TITLE}), [role="dialog"], ${VIEWER}, [data-testid="media-hub-modal"])`;
    const LEFT = '[data-testid="drawer-left"]';
    // Sol çekmecede (arşiv, kilitli sohbetler, aramalar…) yalnız listeler kapanır; başlık ve açıklama açık kalır.
    // Tanınan bir liste yoksa başlık dışındaki bütün yazı ve resimler kapanır.
    const LIST = ':is([data-testid$="chatlist"], [role="list"], [role="grid"], [role="listbox"])';
    const ITEM = ':is([data-testid="cell-frame-container"], [role="listitem"], [role="row"])';
    // Satırları ayrı ayrı olan listede ara başlıklar ("Favoriler", "En son") da açık kalır.
    const LINE = '[data-testid^="list-item-"]';
    const HEADING = ':has(h1, h2, h3):not(:has([data-testid="cell-frame-container"]))';
    // İçerik değil menü olan satırlar: ayarlar, "Yeni topluluk", "Tümünü gör".
    const MENU = ':is([data-testid^="li-"], [data-testid^="settings-drawer-item"], [data-testid="new-community-row"], [data-testid="community-tab-view-all-cell"], [data-testid="list-add-chats-button"])';
    const LEFT_CONTENT = [`${LIST}:not(${LIST} *):not(:has(${LINE}, ${MENU}))`, `${LINE}:not(${HEADING}):not(:has(${MENU}))`,
        `${ITEM}:not(${LIST} *, ${ITEM} *, ${MENU}, ${MENU} *):not(:has(${MENU}))`];
    // Aramalar çekmecesindeki liste de "pane-side" kimliğini taşır: ana liste, çekmecenin dışındaki.
    const PANE = `#pane-side:not([data-testid^="drawer"] *)`; // (sohbet içi aramanınki de öyle)
    const RIGHT = '[data-testid="drawer-right"]';
    const PEOPLE = `:is([role="dialog"], ${RIGHT}) [data-testid="cell-frame-title"]:not(${MENU} *, #pane-side *)`;
    const FOUND = `${RIGHT} #pane-side :is(${LINE}, ${ITEM}:not(${LINE} *))`;
    // Listesi olmayan ama içeriği sabit ayar yazısı olan çekmeceler.
    const PLAIN = ['community-settings-drawer', 'new-community-nux', 'ddm-drawer', 'group-settings-drawer', 'empty-community-tab-heading',
        'status-privacy-audience-radiogroup'].map(t => `[data-testid="${t}"]`).join(', ');
    const LEFT_UNKNOWN = `${LEFT}:not(:has(${LIST}, ${ITEM}, ${PLAIN}))`;
    const LABEL = `:is(button, [role="button"]):not(${ITEM} *, ${BUBBLE} *, [data-testid*="description"]) *`;
    // Gönderilmek üzere açılan fotoğrafın düzenleme ekranı ile grup/profil resmi kırpma ve hazırlama penceresi.
    const EDITOR = ':is([data-testid="drawer-middle"]:has([data-testid^="media-editor-"], [data-testid="media-caption-input-container"]), '
        + `[data-testid="profile-picture-edit-modal"], ${SCREENS}:has([data-testid^="crop-tool-"]))`;
    const LEAF = `:is(span, p, img, canvas, video, input, [contenteditable]):not(${TITLE} *, span *)`;
    // Tüm sayfa: filtre pencere boyundaki <body>'de durmalı. WhatsApp'ın absolute yerleşimi filtreli öğeye
    // göre hesaplanır; gövdenin çocuğunun yüksekliği 0 olduğundan orada sayfa çöker ve pencere kararır,
    // <html>'de ise zemin de bulanıp kenarlar beyazlar (ikisi de gerçek pencerede ölçüldü).
    // En üst katmandaki pencereler (dialog, popover) bu filtrenin dışında kalır, ayrıca örtülür.
    const page = (...when) => `${on(...when)} body, ${on(...when)} :is(:modal, :popover-open):not(#wpg-badge)`;
    const SOFT = 'calc(var(--wpg-blur) * .8)';

    const CSS = `
:root {
    --wpg-v: ${VERSION};
    --wpg-blur: 10px;
    --wpg-hide: .17s cubic-bezier(.2, .7, .3, 1) .02s; /* kapanma: yumuşak; kısa bekleme fare geçerken titremeyi önler */
    --wpg-show: .1s ease-out;        /* açılma: okumayı bekletmeyecek kadar hızlı */
}

/* Pencere görünmüyorken Windows animasyonu durdurur: geçiş yarıda kalmasın, durum anında yerleşsin. */
${on('hidden')} { --wpg-hide: 0s; --wpg-show: 0s; }

/* Sol sütun: ana liste, üstüne açılan çekmece (arşiv, kilitli sohbetler, aramalar…) ve sohbet dışında
   çalan sesli mesajın mini oynatıcısı. İmleç üstündeyken tamamı açılır. */
${zone(['chats'], [PANE, `[data-testid="chat-list"]:not(${LEFT} *)`, '[data-testid="ptt-ooc-open-chat-btn"]'], 'var(--wpg-blur)')}
${zone(['previews'], ['#pane-side [data-testid="cell-frame-secondary"]', '#pane-side [data-testid="last-msg-status"]'], 'calc(var(--wpg-blur) * .6)')}
${rule([...LEFT_CONTENT.map(s => `${on('chats')} ${LEFT} ${s}`), `${on('chats')} ${LEFT_UNKNOWN} ${LEAF}`], blur('var(--wpg-blur)'))}
${rule([...LEFT_CONTENT.map(s => `${on('chats', 'open')} ${LEFT}:hover ${s}`), `${on('chats', 'open')} ${LEFT_UNKNOWN}:hover ${LEAF}`], clear())}
${zone(['names'], ['[data-testid="conversation-header-avatar"]', '[data-testid="conversation-info-header"]',
        '#main header span[dir="auto"]', '#main header img'], 'var(--wpg-blur)')}

/* Mesajlar varsayılan BULANIK doğar; yalnız son N mesaj [data-wpg-keep] ile açılır.
   Böylece yukarı kaydırınca yüklenen eski mesajlar bir an bile açık görünmez.
   İsim modu (authors): satır yerine balonun parçaları bulanıklaşır; gönderen adına giden yol
   ([data-wpg-has-author]) açık kalır, yoldaki kardeşler [data-wpg-bl] ile bulanıklaşır. İşaretlenene dek
   balonun tamamı bulanık kalır. Balonsuz satırlar (sistem mesajı) tamamen bulanık. */
${chat(['msgs', '!authors'], OLD, '', SOFT, { dim: true })}
${chat(['msgs', 'authors'], OLD, `:is(${BUBBLE}:not([data-wpg-has-author]), [data-wpg-bl])`, SOFT, { dim: true })}
${chat(['msgs', 'authors'], `${OLD}:not(:has(${BUBBLE}))`, '', SOFT, { dim: true })}
/* Tepkiler balonun içinde değil yanında durur. */
${chat(['msgs', 'authors'], OLD, '[data-testid="addon-bubble-container"]', SOFT, { dim: true })}
/* Yazılan bağlantının yazma alanı üstündeki önizlemesi. */
${chat(['msgs'], 'footer', '[data-testid="compose-box-link-preview"]', SOFT, { loose: true })}
/* Sohbetin dışına çizilenler: "@" kişi listesi ve isim geçebilen kısa bildirimler. Yalnız sen bakmıyorken kapanır. */
${rule(['away', 'unfocused'].flatMap(f => [
        `${on('msgs', f)} :is([data-testid="toast-body"], [data-testid^="reactions-details-cell"])`,
        `${on('msgs', f, ...(f === 'away' ? ['!typing'] : []))} [data-testid$="mention-list-item"]`,
        `${on('chats', f)} ${LEFT} :is([data-testid="participant-picker-chip"], [contenteditable], input:not(:placeholder-shown))`,
    ]), blur('var(--wpg-blur)'))}
/* İmleç dışarıdayken pencerelerdeki metin: düzenlenen mesaj, anket, hızlı arama, görüntüleyicideki ad ve açıklama. */
${rule([`${on('elsewhere', 'away')} ${VIEWER} :is([data-testid="cell-frame-title"], p span[dir])`,
        `${on('elsewhere', 'away')} :is([role="dialog"], [data-testid="poll-details-drawer"]) :is(span[dir], [contenteditable]):not(#main *, ${TITLE} *, ${LEFT} *, ${LABEL})`],
        blur('var(--wpg-blur)'))}
/* İmleç geri dönünce son mesajlar bir anda değil, yumuşak açılsın. */
${rule([`${on('back')} #main ${ROW}[data-wpg-keep]`, `${on('back')} #main ${ROW}[data-wpg-keep] :is(${BUBBLE}, [data-wpg-bl])`],
        'transition: filter var(--wpg-show), opacity var(--wpg-show) !important;')}

/* Alıntı kutusu eski bir mesajı tekrar gösterir: açık kalan son mesajlarda ve yanıt yazarken
   yazma alanının üstünde de bulanık. Alıntılanan kişinin adı, gönderen adı gibi açık kalır. */
${chat(['msgs'], ':is([role="row"], footer)', QUOTE, SOFT, { loose: true })}

/* Başlığın altındaki şerit (sabitlenmiş mesaj): mesaj metnini satırların dışında gösterir. */
${chat(['msgs'], '[data-testid="conversation-subheader"]', '', SOFT)}

/* Medya (foto, GIF, çıkartma) varsayılan BULANIK doğar; yalnız ölçülüp küçük çıkanlar
   (emoji, tik, simge < 32 px) [data-wpg-small] ile açık kalır. Yüklenmemiş GIF bir an bile açık görünmez. */
${chat(['media'], ROW, `:is(${MEDIA}, [data-testid^="document-thumb"]):not([data-wpg-small])`, 'calc(var(--wpg-blur) * 1.6)')}

/* Sohbet dışı ekranlar: Medya penceresi (tüm sohbetlerin medyası), yıldızlı mesajlar, sohbet içi arama,
   kişi/grup bilgisi, durum. Yuvarlak resimler (profil fotoğrafı) açık kalır. */
${zone(['elsewhere'], [
        `${SCREENS} ${BUBBLE}:not(#main *)`,
        `${SCREENS} [data-testid="cell-frame-secondary"]:not(#main *, ${MENU} *)`,
        `${SCREENS} :is(${MEDIA}):not([data-wpg-small]):not(#main *):not(#pane-side *)`,
        '[data-testid="media-hub-modal"] :is([role="listitem"], [role="row"], [data-testid^="list-item-"])',
    ], 'var(--wpg-blur)')}
/* Listede isimler gizliyse pencerelerdeki ve sağ paneldeki kişi listelerinde de gizlidir (anket oyları, üyeler…). */
${rule([`${on('chats')} ${PEOPLE}`], blur('var(--wpg-blur)'))}
${rule([`${on('chats', 'open')} :is([role="dialog"], ${RIGHT}):hover [data-testid="cell-frame-title"]:not(${MENU} *, #pane-side *)`], clear())}
/* Yıldızlı mesaj gibi balonlarda fotoğraf yazıyla birlikte açılır. */
${rule([`${on('elsewhere', 'open')} ${SCREENS} ${BUBBLE}:hover :is(${MEDIA}):not([data-wpg-small]):not(#main *):not(#pane-side *)`], clear())}
/* Sol çekmecedeki listeler ana liste gibi davranır: imleç üstündeyken önizlemeler de açık. */
${rule([`${on('chats', 'open')} ${LEFT}:hover [data-testid="cell-frame-secondary"]:not(#main *)`], clear())}
/* Tam ekran görüntüleyici: fotoğrafı/videoyu kendin açtın, ana görüntü ve oynatıcı hep net. */
${rule([`${on('elsewhere', '!unfocused')} ${VIEWER} :is(${MEDIA}):not([data-wpg-small]):not(#main *):not(#pane-side *)`],
        'filter: none !important; transition: none !important;')}
/* Göndereceğin fotoğrafı ya da grup resmini düzenlerken de net: katman katman tuval olduğundan imleçle açılamazdı. */
${rule([`${on('elsewhere', '!unfocused')} ${EDITOR} :is(${MEDIA}):not([data-wpg-small]):not(#main *):not(#pane-side *)`],
        'filter: none !important; transition: none !important;')}

/* Sohbet içi aramanın sonuçları: arama kutusu ve ipucu açık, bulunan mesajlar kapalı. */
${rule([`${on('elsewhere')} ${FOUND}`], blur('var(--wpg-blur)'))}
${rule([`${on('elsewhere', 'open')} ${RIGHT}:hover #pane-side :is(${LINE}, ${ITEM}, ${ITEM} *)`], clear())}

/* Kişi/grup bilgisi panelindeki kişisel yazılar (ad, telefon, hakkında): başlıkla birlikte kapanır. */
${rule([`${on('names')} [data-wpg-info]`], blur('var(--wpg-blur)'))}
${rule([`${on('names', 'open')} :is(${RIGHT}, [role="dialog"]):hover [data-wpg-info]`], clear())}

/* WhatsApp arkadayken: üstteki bölgelerin hepsi kapalıdır (apply); burada kalan yazılar da kapanır.
   Boş arama kutusunun ipucu ve düğme simgeleri içerik değildir, açık kalır. */
${rule([`${on('unfocused')} #main footer [contenteditable]`, `${on('unfocused')} video:not(#main *)`, `${on('unfocused')} #main header :is(span:not(:has(svg)), img)`,
        `${on('unfocused')} #side :is(input:not(:placeholder-shown), [contenteditable])`,
        `${on('unfocused')} ${SCREENS} :is(span[dir], [data-testid="selectable-text"], [contenteditable], h1:not([data-testid="popup-title"]), h2, ${MEDIA}):not(#main *):not(#pane-side *):not(${LEFT} *, ${TITLE} *, ${WELCOME} *, ${MENU} *, ${LABEL})`, `${on('unfocused')} [data-wpg-info]`],
        blur('var(--wpg-blur)'))}

/* Yedek koruma: WhatsApp yapısını değiştirir de liste ya da mesaj satırları tanınmazsa bölge açık
   kalmak yerine tümden kapanır; imleç üstüne gelince açılır. */
${zone(['fb-side'], ['#side'], 'var(--wpg-blur)')}
${rule([`${on('fb-main')} #main [data-wpg-part]`], blur('var(--wpg-blur)'))}
${rule([`${on('fb-main', 'open')} #main:hover [data-wpg-part]`], clear())}
${rule([page('fb-page')], blur('var(--wpg-blur)'))}
${rule([page('fb-page', 'open', '!panic', '!unfocused')], clear())}

/* Gövdeye bağlı: WhatsApp #app'i değiştirse de, dışarıya pencere açsa da panik örter. */
body { min-height: 100vh; transition: filter .15s cubic-bezier(.2, .7, .3, 1); }
${page('panic')}, ${page('cover')} { filter: blur(28px) !important; }
/* Panik anında kapanır: biri yaklaşınca yarım saniye bile görünmesin. Pencere görünmüyorken de geçiş yok:
   Windows arka planda animasyonu durdurur, sayfa yarı açık kalabilirdi. */
${page('panic')}, ${page('hidden')} { transition: none !important; }
#wpg-badge {
    position: fixed; inset: auto auto 14px 50%; margin: 0; border: 0; overflow: visible; transform: translateX(-50%);
    z-index: 2147483647; pointer-events: none;
    font: 600 13px 'Segoe UI', sans-serif; color: #fff;
    background: rgba(0,168,132,.94); padding: 6px 14px; border-radius: 16px;
    opacity: 0; transition: opacity .2s ease;
}
#wpg-badge.show { opacity: 1; }
`;

    // Belgeye bağlı stil sayfası: <head> kurulmadan önce de geçerlidir. Kurulamazsa <style> öğesi.
    let sheet = null, styleEl = null;
    try { sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); } catch (e) { sheet = null; }
    function keepStyle() {
        if (sheet) {
            if (!document.adoptedStyleSheets.includes(sheet))
                document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
            return sheet;
        }
        if (!styleEl) {
            styleEl = document.createElement('style');
            styleEl.textContent = CSS;
        }
        if (!styleEl.isConnected) (document.head || document.documentElement).appendChild(styleEl);
        return styleEl.sheet;
    }

    // ---- Durum --------------------------------------------------------------------------------

    // İşaretler öznitelik olarak tutulur: WhatsApp (React) className'i baştan yazınca silinmez.
    // Yalnız değişince yazılır.
    function mark(el, name, want) {
        const a = 'data-wpg-' + name;
        if (el.hasAttribute(a) !== want) el.toggleAttribute(a, want);
    }
    const flag = (name, want) => mark(document.documentElement, name, !!want);

    let dead = false;
    // İmleç WhatsApp penceresinin dışında mı? Bilinmiyorsa (sayfa yeni açıldı) dışarıda say: kapalı başla.
    let away = !document.querySelector(':hover');
    let toldOut = false;        // dışarıda olduğunu yardımcı uygulama mı söyledi
    let onList = false;         // imleç sohbetin solunda mı (sohbet listesi, arşiv, kenar çubuğu)
    // Okuma modu: imleç sohbette mi? Sohbetten açılan menü, tepki çubuğu ve emoji paneli sohbetin dışına çizilir;
    // imleç onlara geçince önceki durum korunur, mesajlar menü açıldı diye kapanmaz.
    let chatting = !!document.querySelector('#main:hover');
    const FLOATING = '#wa-popovers-bucket, #expressions-panel-container, [role="menu"]';
    let ctrl = false;
    let lastPointer = null, lastMain = null;
    let typedAt = -Infinity;    // imleç dışarıdayken son yazma anı
    let backTimer = 0, typeTimer = 0, badgeTimer = 0;
    const suspectSince = {};

    // MutationObserver geri çağrısı ekran çizilmeden önce koşar: yeni satırlar ilk karede doğru görünür.
    function apply() {
        const root = document.documentElement;
        if (dead || !root) return;
        const css = keepStyle();
        const s = settings;
        // WhatsApp arkada: seviyede açık bırakılanlar dahil her içerik kapanır, hiçbir şey imleçle açılmaz.
        const shut = s.unfocused;
        const amount = Math.max(s.blurAmount >= 1 ? s.blurAmount | 0 : 10, shut ? 14 : 0) + 'px', vars = css && css.cssRules[0].style;
        if (vars && vars.getPropertyValue('--wpg-blur').trim() !== amount) vars.setProperty('--wpg-blur', amount);

        const main = document.querySelector('#main');
        // Sohbet, imleç yerinden oynamadan açıldıysa imlecin hangi tarafta olduğunu yeniden hesapla.
        if (main !== lastMain) { lastMain = main; if (lastPointer) onList = leftOfChat(lastPointer); }
        const self = s.exemptSelf && !!main && !!main.querySelector('header [data-testid="you-label"]');
        const msgs = shut || (s.blurMessages && !self);
        flag('chats', shut || (s.blurChats && !s.previewOnly));
        flag('previews', !shut && s.blurChats && s.previewOnly);
        flag('names', shut || s.hideNames);
        flag('msgs', msgs);
        flag('authors', s.showAuthors && !shut);
        flag('media', shut || (s.alwaysBlurMedia && !self));
        flag('elsewhere', shut || s.blurElsewhere);
        flag('read', s.readWholeChat);
        flag('open', !shut && !away && (!s.revealWithCtrl || ctrl));
        flag('away', away);
        flag('chatting', chatting && !away);
        flag('typing', performance.now() - typedAt < s.typingHold);
        flag('panic', s.panic);
        flag('unfocused', shut);
        // Tanınan bir liste yoksa neyin yazı olduğu bilinmez: arkadayken sayfanın tamamını ört.
        flag('cover', shut && !!document.querySelector('#side, #main') && !document.querySelector(`${PANE}, [data-testid="chat-list"]:not(${LEFT} *)`));
        flag('hidden', document.hidden);

        if (shut || s.blurElsewhere) for (const sc of document.querySelectorAll(SCREENS)) markSmallMedia(sc, `:is(${MEDIA})`);
        const rows = main ? main.querySelectorAll('div[role="row"]') : [];
        const cut = rows.length - (recentOpen() ? Math.max(0, s.visibleMessages | 0) : 0);
        for (let i = 0; i < rows.length; i++) mark(rows[i], 'keep', i >= cut);
        if (main) {
            if (shut || s.alwaysBlurMedia) markSmallMedia(main, ROW_MEDIA);
            if (s.showAuthors) markAuthors(main);
            markQuotes(main);
        }
        if (shut || s.hideNames) markInfo();
        fallback(main, rows.length, msgs);
        syncTitles();
    }

    /// Son mesajlar açık mı? İmleç WhatsApp'tan çıkınca ya da listeye geçince kapanır; o sırada sohbete yazılıyorsa açık kalır.
    function recentOpen() {
        return !settings.unfocused && (!settings.closeOnLeave || !(away || onList) || performance.now() - typedAt < settings.typingHold);
    }

    // Yapı tanınmıyorsa (WhatsApp güncellemesi) kapat. Geçici durumlarda (sohbet açılırken bir an satır
    // olmaması) devreye girmesin diye belirti bir süre sürmeli.
    function fallback(main, rowCount, msgs) {
        const side = document.querySelector('#side');
        const list = document.querySelector(`${PANE}, [data-testid="chat-list"]:not(${LEFT} *)`);
        const wait = settings.fallbackAfter;
        suspect('fb-side', settings.blurChats && !!side && !list, wait);
        const notice = main && main.querySelector('[data-testid*="suspended-conversation-panel"]'); // kapatılmış kanal duyurusu
        const parts = msgs && main && !rowCount && !notice ? bodyParts(main) : [];
        for (const c of parts) mark(c, 'part', true);
        suspect('fb-main', parts.reduce((n, c) => n + c.textContent.length, 0) > 60, wait); // yalnız uzunluk
        // Ne liste ne sohbet var ama sayfa düğme dolu: giriş ya da yükleme ekranı değil, tanınmayan bir arayüz.
        suspect('fb-page', (settings.blurChats || settings.blurMessages) && !main && !side && !list && !!document.body
            && document.body.querySelectorAll('button, [role="button"], [tabindex]').length > 25, wait * 6);
    }
    function suspect(name, now, wait) {
        if (!now) delete suspectSince[name];
        else if (!(name in suspectSince)) {
            suspectSince[name] = performance.now();
            setTimeout(apply, wait + 20);
        }
        flag(name, now && performance.now() - suspectSince[name] >= wait);
    }
    // Sohbetin başlık ve yazma alanı dışındaki parçaları (ölçüldü: üçü aynı kapsayıcının çocukları).
    function bodyParts(main) {
        const header = main.querySelector('header');
        return [...(header ? header.parentElement : main).children].filter(c => !c.matches('header, footer'));
    }

    // ---- İşaretleme ---------------------------------------------------------------------------

    const ROW_MEDIA = `[role="row"] :is(${MEDIA})`;
    // Emoji/simge gibi küçük görselleri ve yuvarlak profil resimlerini ölç, açık bırak.
    // Boyutu henüz 0 olanlar (yükleniyor) bulanık kalır ve yüklenince yeniden ölçülür.
    function markSmallMedia(root, sel) {
        for (const el of root.querySelectorAll(`${sel}:not([data-wpg-m])`)) {
            const r = { width: el.offsetWidth, height: el.offsetHeight }; // açılış animasyonunun küçültmesinden etkilenmez
            if (r.width === 0 || r.height === 0) continue;
            el.setAttribute('data-wpg-m', '1');
            const round = Math.abs(r.width - r.height) < 2 && isRound(el);
            mark(el, 'small', (r.width < 32 && r.height < 32) || round || isEmoji(el) || (el.tagName === 'CANVAS' && r.height <= 40)); // canvas: ses dalgası
        }
    }
    // Tek başına gönderilen büyük emoji fotoğraf değildir, yazı gibi davranır.
    function isEmoji(el) {
        return el.tagName === 'IMG' && el.offsetWidth <= 130 && !el.src.startsWith('blob:') && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(el.alt)
            && /^[\p{Extended_Pictographic}\p{Emoji_Component}\u200d]+$/u.test(el.alt);
    }
    function isRound(el) {
        for (let e = el, i = 0; e && i < 4; e = e.parentElement, i++) {
            const br = getComputedStyle(e).borderRadius;
            if (Math.min(e.offsetWidth, e.offsetHeight) < 4) continue;
            if (br.includes('50%') || parseFloat(br) >= Math.min(e.offsetWidth, e.offsetHeight) / 2 - 1) return true;
        }
        return false;
    }

    // Gönderen adını açık bırak: balondan isme giden yolun dışındaki her kardeşi bulanıklaştır.
    // Her değişimde yeniden doğrulanır: isim sonradan çizilirse ya da WhatsApp balonu yeniden
    // çizerse işaretler eskimez. Alıntılanan mesajdaki isim değil, gönderenin adı seçilir.
    function findAuthor(mc) {
        const all = mc.querySelectorAll('[data-testid="author"]');
        for (const a of all) if (!a.closest('[data-testid="quoted-message"]')) return a;
        return null;
    }
    function markAuthors(main) {
        for (const mc of main.querySelectorAll(`[role="row"] ${BUBBLE}`)) {
            const author = findAuthor(mc);
            if (author) openPath(mc, author, 'bl');
            mark(mc, 'has-author', !!author); // adı yoksa balonun tamamı bulanık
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
    function markQuotes(main) {
        for (const q of main.querySelectorAll('[data-testid="quoted-message"]')) {
            const author = settings.showAuthors && !settings.unfocused ? q.querySelector('[data-testid="author"]') : null;
            if (author) openPath(q, author, 'ql');
            mark(q, 'q-author', !!author);
        }
    }

    // Bilgi panelinde ayar satırları ve bölüm adları sabit arayüz yazısıdır; kalan her yazı kişiseldir.
    // Tanınmayan yeni bir yazı da işaretlenir: açık kalmaktansa kapansın.
    function markInfo() {
        const title = document.querySelector('[data-testid="conversation-info-header-chat-title"]');
        const name = title && title.textContent.trim();
        const names = [...new Set([name, ...[...document.querySelectorAll('[data-testid="cell-frame-title"], [data-testid="author"]')]
            .map(e => e.textContent.trim())])].filter(n => n && n.length > 1);
        const named = (el) => names.some(n => el.textContent.includes(n));
        for (const el of document.querySelectorAll('[data-testid$="info-drawer"] :is(span, p, h1, h2, h3, div)')) {
            if (![...el.childNodes].some(n => n.nodeType === 3 && n.data.trim())) continue;
            const inRow = el.closest('button, [role="button"]') && !el.closest(`${ITEM}, [data-testid*="description"]`) && !named(el); // "… kişisini engelle"
            const section = el.closest('[data-testid^="section-"]');
            const label = section && section.querySelector('span') === el && section.textContent.length > el.textContent.length;
            mark(el, 'info', !inRow && !label && !el.closest(`${TITLE}, [data-testid$="section-header"]`));
        }
        // Sohbet içi aramanın ipucunda kişi/grup adı geçer: yalnız o parça kapanır.
        for (const el of document.querySelectorAll('[data-testid="chat-search-prompt"], [data-testid="chat-search-prompt"] *'))
            mark(el, 'info', !!name && !el.children.length && el.textContent.includes(name));
        // Onay pencereleri sabit yazıdır; yalnız içinde bir kişi/grup adı geçen yazı kapanır.
        const popups = document.querySelectorAll('[data-testid="popup-title"], [data-testid="popup-contents"] :is(div, span, p)');
        if (!popups.length) return;
        // Adı hiçbir listede görünmeyen kişi: cümle ortasında büyük harf ya da numara varsa isim say.
        const looksNamed = (t) => /\s["“'~@+]*[\p{Lu}\d]/u.test(t.replace(/WhatsApp|Meta|Web|AI/g, ''));
        for (const el of popups) {
            const own = el.matches('[data-testid="popup-title"]') || [...el.childNodes].some(n => n.nodeType === 3 && n.data.trim());
            mark(el, 'info', own && !el.closest(ITEM) && (named(el) || (el.matches('[data-testid="popup-title"]') && looksNamed(el.textContent))));
        }
    }

    // ---- Olaylar ------------------------------------------------------------------------------

    function setAway(v) {
        if (away === v) return;
        away = v;
        if (v) typedAt = -Infinity; // çıkınca hemen kapansın, az önce yazılmış olsa da
        else softOpen();
        apply();
    }
    function setOnList(v) {
        if (onList === v) return;
        onList = v;
        if (v) typedAt = -Infinity;
        else softOpen();
        apply();
    }
    function softOpen() {
        flag('back', true);
        clearTimeout(backTimer);
        backTimer = setTimeout(() => dead || flag('back', false), 250);
    }
    // Sağdaki bilgi paneli, emoji penceresi ve menüler sayılmaz: yalnız sohbetin solu.
    function leftOfChat(e) {
        const main = document.querySelector('#main');
        return !!main && !main.contains(e.target) && e.clientX < main.getBoundingClientRect().left;
    }

    function track(e) {
        if (e.target.closest && e.target.closest(FLOATING)) return;
        const main = document.querySelector('#main'), inside = !!main && main.contains(e.target);
        setOnList(leftOfChat(e));
        if (chatting !== inside) { chatting = inside; apply(); }
    }

    const listeners = [];
    const listen = (target, type, fn) => { target.addEventListener(type, fn, true); listeners.push([target, type, fn]); };

    // relatedTarget yoksa imleç pencereden çıkmıştır. Olay kaçarsa yardımcı uygulama (pointerOut) düzeltir;
    // o "dışarıda" dediyse yalnız gerçek bir hareket açar: Chrome, sayfa değişince imleci son bildiği
    // yerde sayıp kendiliğinden mouseover üretir.
    listen(document, 'mouseout', (e) => { if (!e.relatedTarget) setAway(true); });
    listen(document, 'mouseover', (e) => { lastPointer = { target: e.target, clientX: e.clientX }; track(e); if (away && !toldOut) setAway(false); });
    listen(document, 'mousemove', (e) => { toldOut = false; if (away) { track(e); setAway(false); } });
    // Fare ipucunu (title) tarayıcı sayfanın dışına çizer, bulanıklık onu örtemez: kapalıyken kaldır, imleç gidince geri koy.
    const titles = [];
    const restoreTitles = () => { for (const [el, t] of titles.splice(0)) if (!el.hasAttribute('title')) el.setAttribute('title', t); };
    function syncTitles() {
        const closed = settings.panic || settings.unfocused || (settings.revealWithCtrl && !ctrl);
        if (!closed || !lastPointer) return restoreTitles();
        for (let el = lastPointer.target; el && el.getAttribute; el = el.parentElement) {
            const t = el.getAttribute('title');
            if (t) { titles.push([el, t]); el.removeAttribute('title'); }
        }
    }
    listen(document, 'mouseover', () => { restoreTitles(); syncTitles(); });
    listen(document, 'mouseout', (e) => { if (!e.relatedTarget) { lastPointer = null; restoreTitles(); } });
    // Sayfaya gerçekten tıklandıysa WhatsApp öndedir: yardımcı uygulamanın haberini bekleme
    // (o kapanmışsa sayfa kapalı kalmasın).
    listen(document, 'pointerdown', (e) => { if (e.isTrusted && settings.unfocused) update({ unfocused: false }); });
    listen(document, 'beforeinput', (e) => {
        if (!(away || onList) || !e.target.closest || !e.target.closest('#main')) return;
        typedAt = performance.now();
        apply();
        clearTimeout(typeTimer);
        typeTimer = setTimeout(apply, settings.typingHold + 20);
    });
    // Ctrl takibi (revealWithCtrl için).
    const setCtrl = (v) => { if (ctrl !== v) { ctrl = v; if (settings.revealWithCtrl) apply(); } };
    listen(window, 'keydown', (e) => setCtrl(e.ctrlKey));
    listen(window, 'keyup', (e) => setCtrl(e.ctrlKey));
    listen(window, 'blur', (e) => { if (e.target === window) setCtrl(false); });
    listen(document, 'visibilitychange', () => {
        apply();
        // Windows gizli pencerede animasyonu durdurur: yarıda kalan geçişi bitir.
        if (document.hidden) for (const a of document.getAnimations())
            if (a.transitionProperty === 'filter' || a.transitionProperty === 'opacity') a.finish();
    });
    const onMediaLoad = (e) => {
        const t = e.target;
        if (!t || !t.matches || !t.matches('img, video')) return;
        // Aynı öğe küçük bir yer tutucudan gerçek fotoğrafa dönmüş olabilir: eski ölçüme güvenme.
        t.removeAttribute('data-wpg-m');
        mark(t, 'small', false);
        apply();
    };
    listen(document, 'load', onMediaLoad);
    listen(document, 'loadedmetadata', onMediaLoad);

    function badge(text) {
        if (!document.body) return;
        let el = document.getElementById('wpg-badge');
        if (!el) {
            el = document.createElement('div');
            el.id = 'wpg-badge';
            el.popover = 'manual'; // en üst katman: sayfa filtresi yazıyı bulandırmasın
            document.body.appendChild(el);
        }
        el.textContent = text;
        if (!el.matches(':popover-open')) el.showPopover();
        el.classList.add('show');
        clearTimeout(badgeTimer);
        badgeTimer = setTimeout(() => {
            el.classList.remove('show');
            badgeTimer = setTimeout(() => el.isConnected && el.hidePopover(), 250);
        }, 1400);
    }

    // ---- Dışarıya açık işlevler ---------------------------------------------------------------

    function update(next, note) {
        const { pointerOut, ...rest } = next || {};
        const wasShut = settings.unfocused;
        for (const k in rest) if (typeof rest[k] === typeof settings[k]) settings[k] = rest[k]; // bozuk değer korumayı kapatmasın
        if (wasShut && !settings.unfocused) softOpen();
        if (typeof pointerOut === 'boolean') { toldOut = pointerOut; setAway(pointerOut); }
        apply();
        if (note) badge(note);
    }

    function teardown() {
        dead = true;
        if (window.__wpg && window.__wpg.teardown === teardown) delete window.__wpg;
        observer.disconnect();
        for (const [target, type, fn] of listeners) target.removeEventListener(type, fn, true);
        restoreTitles();
        for (const t of [backTimer, typeTimer]) clearTimeout(t);
        if (sheet) document.adoptedStyleSheets = document.adoptedStyleSheets.filter(x => x !== sheet);
        if (styleEl) styleEl.remove();
        const root = document.documentElement;
        if (root) for (const a of [...root.attributes]) if (a.name.startsWith('data-wpg-')) root.removeAttribute(a.name);
    }

    // Sağlık kontrolü: WhatsApp arayüzü değişip koruma sessizce bozulduysa sorunları döndürür.
    // Yalnız yapı sayılır, metin okunmaz.
    function health() {
        const p = [], done = () => ({ ok: p.length === 0, problems: p, version: VERSION });
        if (!document.body) return done(); // sayfa daha kuruluyor
        apply();
        const root = document.documentElement, main = document.querySelector('#main');
        const blurred = (e) => { for (; e; e = e.parentElement) if (getComputedStyle(e).filter.startsWith('blur')) return true; return false; };
        if (getComputedStyle(root).getPropertyValue('--wpg-v').trim() !== String(VERSION)) p.push('stil yüklenmemiş');
        if (root.hasAttribute('data-wpg-fb-side')) p.push('sohbet listesi tanınmadı, sol sütunun tamamı kapatıldı');
        if (root.hasAttribute('data-wpg-fb-main')) p.push('mesaj satırları tanınmadı, sohbetin tamamı kapatıldı');
        if (root.hasAttribute('data-wpg-fb-page')) p.push('WhatsApp arayüzü tanınmadı, sayfanın tamamı kapatıldı');
        // Panik gerçekten örtüyor mu? Açıkken sayfanın kökünde bulanıklık olmalı.
        if (settings.panic) {
            if (!blurred(document.body)) p.push('panik katmanı sayfayı örtmüyor');
            const app = document.querySelector('#app');
            if (app && innerHeight > 0 && app.offsetHeight === 0) p.push('sayfa çöktü (pencere karanlık)');
            return done(); // sayfa zaten tümden kapalı
        }
        const list = document.querySelector(PANE);
        if (list && root.hasAttribute('data-wpg-chats') && !list.matches(':hover') && !blurred(list)) p.push('sohbet listesi bulanık değil');
        if (main) {
            const loose = [...main.querySelectorAll('[data-testid^="conv-msg-"]')].filter(m => !m.closest(ROW)).length;
            if (loose) p.push(`${loose} mesaj satır dışında (role=row değişmiş)`);
            // Alıntı kutusu adını değiştirdiyse renk çubuğu tek başına kalır.
            if ([...main.querySelectorAll('[data-testid="quoted-message-color-bar"]')].some(e => !e.closest('[data-testid="quoted-message"]')))
                p.push('alıntı kutusu tanınmadı');
            const rows = main.querySelectorAll(ROW);
            if (root.hasAttribute('data-wpg-msgs') && rows.length > Math.max(0, settings.visibleMessages | 0) && !root.hasAttribute('data-wpg-chatting') && !main.matches(':hover')) {
                const target = settings.showAuthors && !settings.unfocused ? (rows[0].querySelector(BUBBLE) || rows[0]) : rows[0];
                // İşaretin varlığı yetmez: işaretli parça gerçekten bulanık mı?
                const part = (settings.showAuthors && !settings.unfocused && target.querySelector('[data-wpg-bl]')) || target;
                if (!blurred(part)) p.push('eski mesaj bulanık değil');
            }
        }
        return done();
    }

    /// Şu an sesli bir video izleniyor mu? (Boşta kalma paniği izlerken araya girmesin.) GIF'ler sessizdir, sayılmaz.
    function playing() {
        return [...document.querySelectorAll('video')].some(v => !v.paused && !v.ended && (!v.muted || !!v.closest(VIEWER)));
    }

    // 14 ve öncesi: stil <style> öğesinde, durum <body> sınıflarındaydı.
    const oldStyle = document.getElementById('wpg-style');
    if (oldStyle) oldStyle.remove();
    if (document.body) for (const c of [...document.body.classList]) if (c.startsWith('wpg-')) document.body.classList.remove(c);

    // Belgenin kendisi izlenir: <html> ve <body> henüz yokken de başlar, ilk içerikle birlikte çalışır.
    const observer = new MutationObserver(apply);
    observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-testid', 'role'] });
    apply();

    window.__wpg = { version: VERSION, update, apply, teardown, settings, health, playing };

    // Ayarlar dışarıdan window.__wpg.update(...) ile gelir (yardımcı uygulama, CDP üzerinden).
    if (window.__WPG_INIT) update(window.__WPG_INIT);
})();
