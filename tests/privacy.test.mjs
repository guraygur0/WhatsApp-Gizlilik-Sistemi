// privacy.js'i görünmez Chrome'da, WhatsApp'ın yapısını taklit eden sahte bir sayfada sınar.
// Gerçek WhatsApp'a bağlanmaz. Senaryolar ayrı pencerelerde aynı anda koşar.
// Kullanım: node tests/privacy.test.mjs [privacy.js yolu] [senaryo süzgeci]
//           (Node 22+, Chrome; CHROME ile yol verilebilir)
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const file = process.argv[2] || join(here, '../desktop/WhatsAppGizlilik/web/privacy.js');
const only = process.argv[3] || '';
const guard = "if (location.hostname !== 'web.whatsapp.com') return;";
const source = readFileSync(file, 'utf8');
if (!source.includes(guard)) throw new Error('alan adı koruması bulunamadı');
const script = source.replace(guard, '');

const chromePath = process.env.CHROME ?? [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);
if (!chromePath) throw new Error('Chrome bulunamadı');

// ---- Sahte WhatsApp sayfası -------------------------------------------------------------------

const box = 'width:120px;height:120px;display:block';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
// WhatsApp'taki alıntı kutusu: yanıtın içinde ve yazma alanının üstünde aynı yapı.
const quote = (id) => `<div data-testid="quoted-message" id="q${id}"><div role="button"><span data-testid="quoted-message-color-bar"></span>
  <div><div><div><span data-testid="author">Alıntılanan</span></div><div><span id="qt${id}">eski metin</span></div></div></div></div></div>`;
const row = (i, { author = true, media = '' } = {}) => `<div role="row"><div data-testid="conv-msg-${i}">
  <div data-testid="msg-container" id="mc${i}"><div class="wrap">${author ? `<div class="top"><span data-testid="author">Ad</span></div>` : ''}
  <div class="body" id="t${i}">mesaj ${i}</div>${media}</div></div></div></div>`;
// Sohbet satırı: ana listede, arşivde ve kilitli sohbetlerde aynı bileşen.
const cell = (id) => `<div data-testid="cell-frame-container" style="height:40px"><span data-testid="cell-frame-title" id="${id}-ad">Kişi</span>
  <div data-testid="cell-frame-secondary" id="${id}-oniz">önizleme</div></div>`;
const MAIN = `<div id="main"><div data-testid="conversation-panel-file-drop-surface"><header><span data-testid="conversation-info-header"><span data-testid="conversation-info-header-chat-title">Grup</span></span><button><span id="simge"><svg width="20" height="20"></svg></span></button></header>
<div data-testid="conversation-subheader" id="pin">sabit mesaj</div>
<div id="rows">${Array.from({ length: 12 }, (_, i) => row(i)).join('')}
${row(12, { media: `<img id="photo" style="${box}">` })}</div>
<footer id="foot"><div id="box" contenteditable="true" style="height:30px">.</div></footer></div></div>`;
const PAGE = `<div id="mount"><div id="app" style="position:absolute;inset:0;overflow:hidden"><div style="display:flex">
<div style="width:300px;position:relative"><div data-testid="drawer-left" id="dl" style="position:absolute;top:0;left:0;width:300px;z-index:300"></div>
<header data-testid="chatlist-header"><div data-testid="drawer-title-body"><h1 dir="auto" id="baslik">Sohbetler</h1></div></header><div id="side"><input id="ara" placeholder="Aratın"><div id="player" style="height:30px"></div><div id="pane-side" style="height:200px">${cell('liste')}</div></div></div>
<div style="flex:1">${MAIN}</div></div></div></div>
<div id="portal" style="position:absolute;bottom:0">dışarıda açılan pencere</div>`;

const server = createServer(async (req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    if (req.url.startsWith('/yavas')) {
        // İçerik çizildi ama sayfa hâlâ yükleniyor (DOMContentLoaded gelmedi).
        res.write(`<!doctype html><html><head></head><body style="margin:0">${PAGE}`);
        await new Promise(r => setTimeout(r, 1500));
        res.end('</body></html>');
    } else res.end(`<!doctype html><html><head></head><body style="margin:0">${PAGE}</body></html>`);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const web = `http://127.0.0.1:${server.address().port}`;

// ---- Chrome bağlantısı ------------------------------------------------------------------------

const profile = mkdtempSync(join(tmpdir(), 'wpg-test-'));
const chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });

const connect = async (url) => {
    const ws = new WebSocket(url);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('bağlanamadı')); });
    let id = 0; const pend = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); pend.delete(m.id); };
    return (method, params = {}) => new Promise(r => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
};

const HELPERS = `window.hid = (s) => { for (let e = document.querySelector(s); e; e = e.parentElement)
        if (getComputedStyle(e).filter.startsWith('blur')) return true; return false; };
    window.tick = (ms = 330) => new Promise(r => setTimeout(r, ms));
    window.edge = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.x + 5, r.y + 5]; };`;
const DEFAULTS = { alwaysBlurMedia: true };

class Page {
    constructor(send) { this.send = send; this.lines = []; this.failed = 0; }
    static async open(browser, port) {
        const { result } = await browser('Target.createTarget', { url: 'about:blank', newWindow: true, width: 900, height: 1400 });
        const p = new Page(await connect(`ws://127.0.0.1:${port}/devtools/page/${result.targetId}`));
        await p.send('Page.enable');
        return p;
    }
    async ev(expression) {
        const m = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        if (m.result.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description ?? 'sayfa hatası');
        return m.result.result.value;
    }
    async load(path = '/') {
        await this.send('Page.navigate', { url: web + path });
    }
    /// Temiz sayfa + script + ayarlar. İmleç pencerede ama hiçbir bölgenin üstünde değil.
    async fresh(settings = {}, { pointer = true } = {}) {
        await this.load();
        await this.ev(`new Promise(r => document.readyState === 'complete' ? r() : addEventListener('load', r))`);
        await this.ev(`${HELPERS}; ${script}; window.__wpg.update(${JSON.stringify({ ...DEFAULTS, ...settings })}); tick();`);
        if (pointer) {
            await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...await this.ev('({ x: innerWidth - 5, y: innerHeight - 5 })') });
            await this.tick();
        }
    }
    /// İmleç pencerede, sohbetin ve listenin dışında (sağ alt köşe).
    async idle() {
        await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...await this.ev('({ x: innerWidth - 5, y: innerHeight - 5 })') });
        await this.tick();
    }
    set(s) { return this.ev(`window.__wpg.update(${JSON.stringify(s)}); tick()`); }
    tick(ms) { return this.ev(`tick(${ms ?? ''})`); }
    async over(selector, wait = true) {
        const [x, y] = await this.ev(`edge('${selector}')`);
        await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
        if (wait) await this.tick();
    }
    /// İmleç pencereden çıkar.
    async leave(wait = true) {
        await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: -50, y: -50 });
        if (wait) await this.tick();
    }
    async check(name, expr, want = true) {
        let got = typeof expr === 'string' ? await this.ev(expr) : await expr;
        // Yan etkisiz sorgu: bilgisayar meşgulse geçişin bitmesine biraz daha süre tanı.
        for (let i = 0; i < 10 && got !== want && /^!?hid\(/.test(expr); i++) { await this.tick(100); got = await this.ev(expr); }
        const ok = got === want;
        if (!ok) this.failed++;
        this.lines.push(`  ${ok ? 'geçti ' : 'KALDI '} ${name}${ok ? '' : `  (beklenen ${want}, gelen ${got})`}`);
    }
}

// ---- Senaryolar -------------------------------------------------------------------------------

const scenarios = [];
const scenario = (name, run) => { if (name.includes(only)) scenarios.push({ name, run }); };

scenario('temel', async p => {
    await p.fresh();
    await p.check('eski mesaj bulanık', `hid('#t0')`);
    await p.check('son mesaj açık', `hid('#t11')`, false);
    await p.check('eski mesajda gönderen adı açık', `hid('#mc0 [data-testid="author"]')`, false);
    await p.check('sohbet listesi bulanık', `hid('#pane-side')`);
    await p.check('son mesajdaki fotoğraf bulanık', `hid('#photo')`);
    await p.check('sabitlenmiş mesaj şeridi bulanık', `hid('#pin')`);
    await p.check('sağlık kontrolü temiz', `JSON.stringify(window.__wpg.health().problems)`, '[]');
    await p.check('yeni eski-mesaj eklendiği anda bulanık', `(async () => { const d = document.createElement('div'); d.setAttribute('role','row');
        d.innerHTML = '<div data-testid="msg-container"><div id="fresh">x</div></div>'; document.querySelector('#rows').prepend(d);
        await null; return hid('#fresh'); })()`);
});

scenario('imleç dışarıda', async p => {
    await p.fresh();
    await p.over('#t11');
    await p.check('imleç içerideyken son mesaj açık', `hid('#t11')`, false);
    await p.leave();
    await p.check('imleç çıkınca son mesaj da kapanıyor', `hid('#t11')`);
    await p.check('imleç çıkınca eski mesaj kapalı', `hid('#t0')`);
    await p.check('imleç çıkınca gönderen adı açık kalıyor', `hid('#mc11 [data-testid="author"]')`, false);
    await p.check('imleç dışarıdayken sağlık temiz', `JSON.stringify(window.__wpg.health().problems)`, '[]');
    await p.over('#player');
    await p.check('imleç listeye dönünce son mesaj kapalı kalıyor', `hid('#t11')`);
    await p.idle();
    await p.check('imleç listeden ayrılınca son mesaj açılıyor', `hid('#t11')`, false);
    await p.check('imleç listeden ayrılınca eski mesaj kapalı kalıyor', `hid('#t0')`);
    await p.over('#t11');
    await p.over('#liste-ad');
    await p.check('imleç sohbetten listeye geçince bütün mesajlar kapanıyor', `hid('#t11') && hid('#t0')`);
    await p.check('imleç listedeyken liste açık', `hid('#liste-ad')`, false);
    await p.ev(`document.querySelector('#box').focus()`);
    await p.send('Input.insertText', { text: 'a' }); await p.tick();
    await p.check('imleç listedeyken sohbete yazınca son mesaj açılıyor', `hid('#t11')`, false);
    await p.leave();
    await p.ev(`(() => { const d = document.createElement('div'); d.innerHTML = ${JSON.stringify(row(99))}; document.querySelector('#rows').append(d.firstChild); })()`);
    await p.check('imleç dışarıdayken gelen yeni mesaj kapalı', `hid('#t99')`);
    await p.set({ closeOnLeave: false });
    await p.check('ayar kapalıyken imleç çıksa da son mesaj açık', `hid('#t11')`, false);
});

scenario('imlecin yeri bilinmiyorken', async p => {
    await p.fresh({}, { pointer: false });
    await p.check('sayfa yeni açıldı: son mesaj da kapalı', `hid('#t11')`);
    await p.idle();
    await p.check('imleç gelince son mesaj açılıyor', `hid('#t11')`, false);
});

scenario('imleç dışarıdayken yazma', async p => {
    await p.fresh({ typingHold: 700 });
    const type = (text) => p.send('Input.insertText', { text });
    await p.over('#t11');
    await p.ev(`document.querySelector('#box').focus()`);
    await type('a');
    await p.leave();
    await p.check('çıkmadan önce yazılmış olsa da çıkınca kapanıyor', `hid('#t11')`);
    await type('b'); await p.tick(200);
    await p.check('dışarıdayken yazınca son mesaj açılıyor', `hid('#t11')`, false);
    await p.check('dışarıdayken yazınca eski mesaj kapalı kalıyor', `hid('#t0')`);
    await p.tick(1000);
    await p.check('yazma bitince yeniden kapanıyor', `hid('#t11')`);
});

scenario('takılı kalan imleç', async p => {
    await p.fresh();
    await p.over('#t11');
    await p.check('imleç sohbetteyken eski mesaj açık', `hid('#t0')`, false);
    // Çıkış olayı hiç gelmedi: sayfa imleci hâlâ üstünde sanıyor, yardımcı uygulama dışarıda olduğunu bildiriyor.
    await p.set({ pointerOut: true });
    await p.check('yardımcı "imleç dışarıda" deyince eski mesaj kapanıyor', `hid('#t0')`);
    await p.check('yardımcı "imleç dışarıda" deyince son mesaj kapanıyor', `hid('#t11')`);
    await p.ev(`document.querySelector('#t11').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); tick()`);
    await p.check('sayfanın kendi ürettiği olay açmıyor', `hid('#t11')`);
    await p.over('#t10');
    await p.check('imleç oynayınca hemen açılıyor', `hid('#t0') || hid('#t11')`, false);
});

scenario('sol sütun', async p => {
    const archive = `document.querySelector('#dl').innerHTML = ${JSON.stringify(`<div data-testid="archived-drawer"><header><div data-testid="drawer-title-body"><h1><span dir="auto" id="ars-baslik">Arşivlenmiş</span></h1></div></header><p><span dir="auto" id="ars-aciklama">Bu sohbetler arşivlenir</span></p><div data-testid="archived-chatlist">${cell('ars')}</div></div>`)}`;
    await p.fresh();
    await p.ev(`${archive}; document.querySelector('#player').innerHTML = '<button data-testid="ptt-ooc-open-chat-btn"><span id="calan">Kişi</span></button>'; tick()`);
    await p.check('arşivde kişi adı bulanık', `hid('#ars-ad')`);
    await p.check('arşivde önizleme bulanık', `hid('#ars-oniz')`);
    await p.check('arşiv başlığı ve açıklaması açık', `hid('#ars-baslik') || hid('#ars-aciklama')`, false);
    await p.set({ unfocused: true });
    await p.check('WhatsApp arkadayken arşiv sohbeti bulanık', `hid('#ars-ad') && hid('#ars-oniz')`);
    await p.check('WhatsApp arkadayken başlıklar ve açıklama açık', `hid('#ars-baslik') || hid('#ars-aciklama') || hid('#baslik')`, false);
    await p.set({ unfocused: false });
    await p.check('mini oynatıcıda kişi adı bulanık', `hid('#calan')`);
    await p.over('#ars-ad');
    await p.check('imleç arşivdeyken ad ve önizleme açık', `hid('#ars-ad') || hid('#ars-oniz')`, false);
    await p.check('imleç arşivdeyken eski mesaj kapalı', `hid('#t0')`);
    await p.leave();
    await p.check('imleç çıkınca arşiv kapanıyor', `hid('#ars-ad')`);
    await p.set({ previewOnly: true });
    await p.check('yalnız önizleme modunda arşivde ad açık', `hid('#ars-ad')`, false);
    await p.check('yalnız önizleme modunda arşivde önizleme bulanık', `hid('#ars-oniz')`);
    await p.check('yalnız önizleme modunda listede ad açık', `hid('#liste-ad')`, false);
    await p.check('yalnız önizleme modunda listede önizleme bulanık', `hid('#liste-oniz')`);
    await p.set({ previewOnly: false });
    await p.ev(`document.querySelector('#dl').innerHTML = '<div><div data-testid="drawer-title-body"><h1><span id="b2">Başlık</span></h1></div><div><span id="b3">Kişi</span></div></div>'; tick()`);
    await p.check('listesi tanınmayan çekmecede içerik bulanık, başlık açık', `hid('#b3') && !hid('#b2')`);
    await p.ev(`document.querySelector('#dl').innerHTML = ${JSON.stringify(`<div id="pane-side" role="list"><div data-testid="chat-list"><div role="grid">
        <div data-testid="list-item-0"><h2><span id="ara-bas">En son</span></h2><button id="ara-tum">Tümünü görüntüle</button></div>
        <div data-testid="list-item-1">${cell('arama')}</div>
        <div data-testid="list-item-2"><div data-testid="new-community-row">${cell('yeni')}</div></div></div></div></div>`)};
        document.body.insertAdjacentHTML('beforeend', '<div data-testid="drawer-middle"><div data-testid="empty-state-drawer"><h1 id="tanitim">Durumları paylaşın</h1></div></div>'); tick()`);
    for (const unfocused of [false, true]) {
        await p.set({ unfocused });
        await p.check(`aramalar${unfocused ? ' (arkada)' : ''}: ara başlık ve düğme açık, kişi bulanık`, `!hid('#ara-bas') && !hid('#ara-tum') && hid('#arama-ad') && hid('#arama-oniz')`);
        await p.check(`karşılama ekranı${unfocused ? ' (arkada)' : ''} açık`, `hid('#tanitim')`, false);
    }
    await p.check('menü satırı ("Yeni topluluk") açık', `hid('#yeni-ad')`, false);
    await p.set({ unfocused: false });
    await p.check('aramalar açıkken sağlık kontrolü temiz', `JSON.stringify(window.__wpg.health().problems)`, '[]');
    await p.over('#arama-ad');
    await p.check('imleç aramalardayken kişi açık', `hid('#arama-ad') || hid('#arama-oniz')`, false);
    await p.idle();
    await p.ev(`document.querySelector('#dl').innerHTML = ${JSON.stringify(`<div><div role="none"><div data-testid="li-account" role="listitem">${cell('ayar')}</div></div></div>`)}; tick()`);
    await p.check('ayarlar menüsü açık', `hid('#ayar-ad') || hid('#ayar-oniz')`, false);
    await p.ev(`${archive}; tick()`);
    await p.set({ blurChats: false });
    await p.check('liste ayarı kapalıyken arşivde ad açık', `hid('#ars-ad')`, false);
});

scenario('WhatsApp sayfayı yeniden yazınca', async p => {
    await p.fresh();
    await p.check('sınıflar baştan yazılınca eski mesaj açılmıyor', `(async () => {
        document.querySelectorAll('#main [role="row"] *').forEach(e => e.className = 'yeni'); await tick(); return hid('#t0'); })()`);
    await p.check('sınıflar baştan yazılınca son mesaj bulanıklaşmıyor', `(async () => {
        document.querySelectorAll('#main [role="row"]').forEach(e => e.className = 'yeni'); await tick(); return hid('#t11'); })()`, false);
    await p.check('gövdenin sınıfı değişince (tema) koruma sürüyor', `(async () => {
        document.body.className = 'dark'; await tick(); return hid('#t0') && hid('#pane-side'); })()`);
    await p.check('stil sökülünce geri geliyor', `(async () => { document.adoptedStyleSheets = []; document.querySelectorAll('style').forEach(s => s.remove());
        document.querySelector('#rows').append(document.createElement('i')); await tick(); return hid('#t0') && window.__wpg.health().ok; })()`);
});

scenario('sayfa yüklenirken', async p => {
    await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `${HELPERS}\n${script}` });
    await p.load('/yavas');
    await p.ev(`new Promise(r => { const t = setInterval(() => { if (document.querySelector('#t12')) { clearInterval(t); r(); } }, 10); })`);
    await p.check('sayfa hâlâ yükleniyor', `document.readyState`, 'loading');
    await p.check('yükleme bitmeden eski mesaj bulanık', `hid('#t0')`);
    await p.check('yükleme bitmeden sohbet listesi bulanık', `hid('#pane-side')`);
    await p.check('yükleme bitmeden sağlık alarm vermiyor', `JSON.stringify(window.__wpg.health().problems)`, '[]');
});

scenario('medya', async p => {
    await p.fresh();
    await p.check('küçük yer tutucu gerçek fotoğrafa dönünce bulanık', `(async () => {
        const i = document.createElement('img'); i.id = 'grow'; i.style.cssText = 'width:16px;height:16px;display:block';
        document.querySelector('#t11').append(i); await tick(); const small = !hid('#grow');
        i.style.cssText = '${box}'; i.src = '${PNG}'; await tick(); return small && hid('#grow'); })()`);
    await p.ev(`document.body.insertAdjacentHTML('beforeend', '<div data-testid="media-viewer-modal"><img id="buyuk" style="${box}"></div>'); tick()`);
    await p.check('tam ekran görüntüleyici açık', `hid('#buyuk')`, false);
    await p.leave();
    await p.check('imleç çıksa da tam ekran görüntüleyici açık', `hid('#buyuk')`, false);
    await p.check('oynayan video yok', `window.__wpg.playing()`, false);
});

scenario('alıntı', async p => {
    await p.fresh();
    await p.check('alıntı eklendiği anda bulanık', `(async () => {
        document.querySelector('#t1').insertAdjacentHTML('beforebegin', ${JSON.stringify(quote('old'))});
        document.querySelector('#t11').insertAdjacentHTML('beforebegin', ${JSON.stringify(quote('new'))});
        document.querySelector('#foot').insertAdjacentHTML('afterbegin', ${JSON.stringify(quote('foot'))});
        await null; return hid('#qtnew') && hid('#qtfoot'); })()`);
    await p.tick();
    await p.check('son mesajdaki alıntı bulanık', `hid('#qtnew')`);
    await p.check('son mesajın kendi metni açık', `hid('#t11')`, false);
    await p.check('alıntılanan kişinin adı açık', `hid('#qnew [data-testid="author"]')`, false);
    await p.check('yanıt yazarken üstteki alıntı bulanık', `hid('#qtfoot')`);
    await p.check('eski mesajdaki alıntı bulanık', `hid('#qtold')`);
    await p.check('eski mesajda gönderen adı alıntıyla da açık', `hid('#mc1 .top [data-testid="author"]')`, false);
    await p.check('alıntıyla sağlık kontrolü temiz', `JSON.stringify(window.__wpg.health().problems)`, '[]');
    await p.over('#t11');
    await p.check('fare sohbetteyken alıntılar açık', `hid('#qtnew') || hid('#qtfoot') || hid('#qtold')`, false);
    await p.idle();
    await p.set({ showAuthors: false });
    await p.check('isimler gizliyken alıntılanan ad da gizli', `hid('#qnew [data-testid="author"]')`);
    await p.set({ blurMessages: false });
    await p.check('mesaj bulanıklığı kapalıyken alıntı açık', `hid('#qtnew')`, false);
});

scenario('panik', async p => {
    const mode = 'panic';
    await p.fresh({ [mode]: true });
    await p.check('son mesaj gizli', `hid('#t11')`);
    await p.check('gizlenirken sayfa çökmüyor (kararma)', `document.querySelector('#app').offsetHeight === innerHeight`);
    await p.check('uygulama kökü dışındaki pencere gizli', `hid('#portal')`);
    await p.check('sağlık kontrolü temiz', `JSON.stringify(window.__wpg.health().problems)`, '[]');
    await p.over('#t11');
    await p.check('imleç üstündeyken de gizli', `hid('#t11')`);
    await p.check('kök öğenin adı değişse de gizli', `(document.querySelector('#app').id = 'yeni', hid('#t11'))`);
    await p.set({ [mode]: false });
    await p.check('kapanınca açılıyor', `hid('#t11')`, false);
});

scenario('WhatsApp arkada', async p => {
    const shut = `['#t0', '#t11', '#mc11 [data-testid="author"]', '#liste-ad', '#photo', '#pin', '[data-testid="conversation-info-header"]', '#box'].filter(s => !hid(s)).join()`;
    await p.fresh({ unfocused: true });
    await p.check('bütün içerik bulanık', shut, '');
    await p.check('boş arama kutusu ve başlık simgeleri açık', `hid('#ara') || hid('#simge')`, false);
    await p.ev(`document.querySelector('#ara').value = 'kişi'; tick()`);
    await p.check('arama kutusuna yazılmışsa bulanık', `hid('#ara')`);
    await p.check('sayfanın tamamı örtülmüyor', `getComputedStyle(document.body).filter`, 'none');
    await p.over('#t11');
    await p.check('imleç üstündeyken de bulanık', shut, '');
    await p.over('#liste-ad');
    await p.check('imleç listedeyken de bulanık', shut, '');
    await p.check('sağlık kontrolü temiz', `JSON.stringify(window.__wpg.health().problems)`, '[]');
    await p.idle();
    await p.set({ blurChats: false, blurMessages: false, alwaysBlurMedia: false, blurElsewhere: false, previewOnly: true });
    await p.check('seviyede açık bırakılanlar da bulanık', shut, '');
    await p.ev(`document.querySelector('#main header').insertAdjacentHTML('beforeend', '<span data-testid="you-label">Siz</span>');
        document.body.insertAdjacentHTML('beforeend', '<div data-testid="media-viewer-modal"><img id="buyuk" style="${box}"></div>'); tick()`);
    await p.check('kendime mesaj da bulanık', shut, '');
    await p.check('tam ekran fotoğraf da bulanık', `hid('#buyuk')`);
    await p.set({ unfocused: false });
    await p.check('öne gelince ayarlara dönüyor', `hid('#t0') || hid('#liste-ad')`, false);
    await p.set({ unfocused: true });
    await p.ev(`document.querySelector('#pane-side').id = 'baska'; document.querySelector('#rows').append(document.createElement('i')); tick()`);
    await p.check('liste tanınmıyorsa sayfanın tamamı örtülüyor', `getComputedStyle(document.body).filter`, 'blur(28px)');
});

// Geçiş: odak kaybı yumuşak başlar, panik ilk anda tam bulanıktır.
scenario('geçişler', async p => {
    const first = (mode, sel = 'body') => `(() => { window.__wpg.update({ ${mode}: true }); return parseFloat(getComputedStyle(document.querySelector('${sel}').closest('[role="row"], body')).filter.slice(5)) || 0; })()`;
    await p.fresh();
    await p.check('odak kaybı yumuşak geçiyor', `${first('unfocused', '#t11')} < 11`);
    await p.tick();
    // Yeni açılan pencere ilk anda kare çizmeyebilir: geçişin bitmesini bekle.
    await p.ev(`(async () => { for (let i = 0; i < 20 && document.getAnimations().length; i++) await tick(100); })()`);
    await p.check('odak kaybı tam bulanıklıkla bitiyor', `getComputedStyle(document.querySelector('#t11').closest('[role="row"]')).filter`, 'blur(11.2px)');
    await p.set({ unfocused: false });
    await p.check('panik ilk anda tam bulanık', first('panic'), 28);
    await p.set({ panic: false });
    await p.check('pencere gizliyken geçiş beklenmiyor', `(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange')); return ${first('unfocused', '#t11')}; })()`, 11.2);
});

scenario('okuma modu', async p => {
    await p.fresh();
    await p.over('#t11');
    await p.check('fare sohbetteyken eski mesaj açık', `hid('#t0')`, false);
    await p.check('fare sohbetteyken sabit mesaj açık', `hid('#pin')`, false);
    await p.over('#player');
    await p.check('fare sohbetten çıkınca eski mesaj bulanık', `hid('#t0')`);
    await p.set({ readWholeChat: false });
    await p.over('#t0');
    await p.check('okuma modu kapalı: yalnız üstündeki mesaj açık', `!hid('#t0') && hid('#t1')`);
    await p.set({ revealWithCtrl: true });
    await p.check('Ctrl şartı: basılı değilken kapalı', `hid('#t0')`);
    await p.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17, modifiers: 2 });
    await p.tick();
    await p.check('Ctrl şartı: basılıyken açık', `hid('#t0')`, false);
    await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17 });
    await p.tick();
    await p.check('Ctrl şartı: bırakınca kapanıyor', `hid('#t0')`);
});

scenario('gönderen adı kapalı', async p => {
    await p.fresh({ showAuthors: false, hideNames: true });
    await p.check('eski mesajda gönderen adı da bulanık', `hid('#mc0 [data-testid="author"]')`);
    await p.check('son mesaj açık', `hid('#t11')`, false);
    await p.check('sohbet başlığı bulanık', `hid('[data-testid="conversation-info-header"]')`);
    await p.leave();
    await p.check('imleç çıkınca son mesaj kapanıyor', `hid('#t11')`);
});

scenario('kendime mesaj', async p => {
    await p.fresh();
    await p.ev(`document.querySelector('#main header').insertAdjacentHTML('beforeend', '<span data-testid="you-label">Siz</span>'); tick()`);
    await p.check('eski mesaj açık', `hid('#t0')`, false);
    await p.check('fotoğraf açık', `hid('#photo')`, false);
    await p.leave();
    await p.check('imleç çıksa da açık', `hid('#t0') || hid('#t11')`, false);
});

// WhatsApp yapısını değiştirirse açık kalmak yerine bölge kapanmalı.
scenario('yapı değişince: mesajlar', async p => {
    await p.fresh({ fallbackAfter: 100 });
    await p.ev(`document.querySelectorAll('[role="row"]').forEach(r => r.removeAttribute('role')); document.querySelector('#rows').append(document.createElement('i')); tick(500)`);
    await p.check('satırlar tanınmayınca mesajlar kapalı', `hid('#t0') && hid('#t11')`);
    await p.check('başlık ve yazma alanı açık kalıyor', `hid('#main header') || hid('#box')`, false);
    await p.check('sağlık kontrolü bildiriyor', `window.__wpg.health().ok`, false);
    await p.over('#t0');
    await p.check('imleç üstüne gelince açılıyor', `hid('#t0')`, false);
});
scenario('yapı değişince: liste', async p => {
    await p.fresh({ fallbackAfter: 100 });
    await p.ev(`document.querySelector('#pane-side').id = 'baska'; document.querySelector('#rows').append(document.createElement('i')); tick(500)`);
    await p.check('liste tanınmayınca sol sütun kapalı', `hid('#baska')`);
    await p.check('sağlık kontrolü bildiriyor', `window.__wpg.health().ok`, false);
    await p.over('#baska');
    await p.check('imleç üstüne gelince açılıyor', `hid('#baska')`, false);
});
scenario('yapı değişince: tüm sayfa', async p => {
    await p.fresh({ fallbackAfter: 100 });
    await p.ev(`document.querySelector('#mount').innerHTML = '<div id="x">' + '<div role="button">Kişi: mesaj</div>'.repeat(40) + '</div>'; tick(700)`);
    await p.leave();
    await p.check('hiçbir şey tanınmayınca sayfa kapalı', `hid('#x')`);
    await p.check('sağlık kontrolü bildiriyor', `window.__wpg.health().ok`, false);
    await p.over('#x');
    await p.check('imleç üstüne gelince açılıyor', `hid('#x')`, false);
    await p.set({ panic: true });
    await p.check('panik bildirimi okunuyor', `(window.__wpg.update({}, 'Panik'), document.querySelector('#wpg-badge').matches(':popover-open'))`);
    await p.check('panik yedek korumayı deliyor mu: hayır', `hid('#x')`);
    await p.set({ panic: false });
    await p.leave();
    await p.ev(`document.querySelector('#mount').innerHTML = '<div id="y"><canvas></canvas><div role="button">Bağlan</div></div>'; tick(1000)`);
    await p.check('giriş ekranı kapanmıyor', `hid('#y')`, false);
});
scenario('boş sohbet', async p => {
    await p.fresh({ fallbackAfter: 100 });
    await p.ev(`document.querySelector('#rows').innerHTML = '<span id="bos">Bugün</span>'; tick(500)`);
    await p.check('boş sohbette yedek koruma devreye girmiyor', `hid('#bos')`, false);
});

scenario('bilgi paneli ve sohbet içi arama', async p => {
    await p.fresh();
    await p.ev(`document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(`<div data-testid="drawer-right" style="position:absolute;right:0;top:0;width:200px;z-index:9;background:#fff">
        <div data-testid="chat-info-drawer"><header><div data-testid="contact-info-header"><h2 id="p-baslik">Kişi bilgisi</h2></div><div data-testid="group-info-header"><h2 id="p-baslik2">Grup bilgisi</h2></div></header>
        <section><span id="p-ad">Kişi Adı</span></section>
        <div data-testid="section-phone-number"><div><span id="p-etiket">Telefon</span></div><div><span id="p-tel">+90</span></div></div>
        <div role="button" data-testid="block-media-links-docs"><span id="p-satir">Medya</span></div>
        <div role="button">${cell('uye')}</div></div>
        <div id="pane-side"><div data-testid="chat-search-prompt" ><b id="p-ipad">Grup</b><span id="p-ipucu"> içinde mesajları aratın</span></div><div data-testid="list-item-0">${cell('sonuc')}</div></div></div>`)}); tick()`);
    await p.check('arama ipucu açık, bulunan mesaj bulanık', `!hid('#p-ipucu') && hid('#sonuc-ad') && hid('#sonuc-oniz')`);
    await p.check('sağlık kontrolü temiz', `JSON.stringify(window.__wpg.health().problems)`, '[]');
    await p.set({ unfocused: true });
    await p.check('arkadayken ad, telefon ve üye bulanık', `['#p-ad', '#p-tel', '#uye-ad', '#sonuc-ad', '#p-ipad'].filter(s => !hid(s)).join()`, '');
    await p.check('arkadayken başlık, etiket, ayar satırı ve ipucu açık', `['#p-baslik', '#p-baslik2', '#p-etiket', '#p-satir', '#p-ipucu'].filter(hid).join()`, '');
    await p.set({ unfocused: false });
    await p.over('#p-ipucu');
    await p.check('imleç paneldeyken bulunan mesaj açık', `hid('#sonuc-ad') || hid('#sonuc-oniz')`, false);
    await p.set({ hideNames: true });
    await p.idle(); await p.leave();
    await p.check('başlık gizliyken panelde ad ve telefon da bulanık', `hid('#p-ad') && hid('#p-tel') && !hid('#p-satir')`);
});

scenario('sohbetin dışına çizilenler', async p => {
    await p.fresh();
    await p.ev(`document.querySelector('#mc0').insertAdjacentHTML('afterend', '<div data-testid="addon-bubble-container"><span id="tepki">3</span></div>');
        document.querySelector('#mc11').insertAdjacentHTML('afterend', '<div data-testid="addon-bubble-container"><span id="tepki-son">2</span></div>');
        document.querySelector('#foot').insertAdjacentHTML('afterbegin', '<div data-testid="compose-box-link-preview"><span id="link">başlık</span></div>');
        document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(`<div style="position:absolute;left:320px;bottom:60px"><div data-testid="contact-mention-list-item"><span id="bahset">Kişi</span></div>
        <div data-testid="toast-body"><span id="bildirim">Kişi kişisine gönderildi</span></div><video id="pip" style="width:60px;height:40px"></video>
        <div role="dialog" id="oylar">${cell('oy')}<div data-testid="li-x">${cell('menu')}</div></div></div>`)}); tick()`);
    await p.check('eski mesajın tepkisi bulanık, son mesajınki açık', `hid('#tepki') && !hid('#tepki-son')`);
    await p.check('bağlantı önizlemesi ve oy veren bulanık', `hid('#link') && hid('#oy-ad')`);
    await p.check('imleç içerideyken bahsetme listesi, bildirim ve menü açık', `hid('#bahset') || hid('#bildirim') || hid('#menu-ad')`, false);
    await p.over('#oylar');
    await p.check('imleç penceredeyken oy veren açık', `hid('#oy-ad')`, false);
    await p.over('#box');
    await p.check('imleç sohbetteyken bağlantı önizlemesi ve tepki açık', `hid('#link') || hid('#tepki')`, false);
    await p.leave();
    await p.check('imleç çıkınca bahsetme listesi ve bildirim bulanık', `hid('#bahset') && hid('#bildirim') && hid('#link')`);
    await p.set({ unfocused: true });
    await p.check('arkadayken hepsi bulanık', `['#bahset', '#bildirim', '#link', '#pip', '#tepki', '#tepki-son', '#oy-ad'].filter(s => !hid(s)).join()`, '');
});

scenario('menü ve pencereler', async p => {
    await p.fresh();
    await p.ev(`document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(`<div role="menu" id="menu" style="position:absolute;left:320px;bottom:60px;width:90px;height:40px;background:#fff">Yanıtla</div>`)})`);
    await p.over('#t10');
    await p.over('#menu');
    await p.check('sohbetten menüye geçince eski mesajlar açık kalıyor', `hid('#t0')`, false);
    await p.over('#liste-ad');
    await p.over('#menu');
    await p.check('listeden menüye geçince eski mesajlar kapalı', `hid('#t0')`);
    await p.ev(`document.querySelector('#menu').remove();
        document.querySelector('#t11').insertAdjacentHTML('beforeend', '<img id="emoji" alt="👍🏽" style="${box}"><img id="rakam" alt="12" style="${box}"><canvas id="dalga" width="200" height="24" style="display:block"></canvas>');
        document.body.insertAdjacentHTML('beforeend', '<div role="dialog" style="position:absolute;left:320px;top:200px;z-index:9;background:#fff"><h1 data-testid="popup-title" id="b1">Sohbet silinsin mi?</h1><div data-testid="popup-contents"><span id="b2">Bu işlem geri alınamaz</span><span id="b3">Kişi engellenecek</span></div></div>'); tick()`);
    await p.idle();
    await p.check('son mesajda tek emoji ve ses dalgası açık, resim bulanık', `!hid('#emoji') && !hid('#dalga') && hid('#rakam')`);
    await p.set({ unfocused: true });
    await p.check('arkadayken onay penceresi açık, isim geçen yazı bulanık', `!hid('#b1') && !hid('#b2') && hid('#b3')`);
    await p.ev(`document.querySelector('#b1').textContent = 'Gruptan Mehmet çıkarılsın mı?'; document.body.append(document.createElement('i')); tick()`);
    await p.check('listede olmayan bir isim geçen başlık da bulanık', `hid('#b1')`);
    await p.set({ unfocused: false, hideNames: true });
    await p.check('isimler gizliyken onay yazısı bulanık', `hid('#b3')`);
    await p.over('#b2');
    await p.check('imleç onay penceresindeyken okunuyor', `hid('#b3')`, false);
    await p.set({ unfocused: true, hideNames: false });
    await p.ev(`document.querySelector('#mount').innerHTML = '<canvas id="qr" width="200" height="200"></canvas>'; tick()`);
    await p.check('arkadayken giriş ekranı açık', `hid('#qr')`, false);
});

scenario('ayarlar', async p => {
    await p.fresh({ visibleMessages: 1, blurAmount: 16 });
    await p.check('son 1 mesaj: sondan ikinci kapalı', `hid('#t11')`);
    await p.check('bulanıklık gücü uygulanıyor', `getComputedStyle(document.querySelector('#pane-side')).filter`, 'blur(16px)');
    await p.set({ blurAmount: null, blurMessages: null, blurChats: 'x' });
    await p.check('bozuk ayar korumayı kapatmıyor', `hid('#t0') && hid('#pane-side') && getComputedStyle(document.querySelector('#pane-side')).filter !== 'blur(0px)'`);
    await p.set({ visibleMessages: 5 });
    await p.ev(`document.querySelector('#main header').insertAdjacentHTML('beforeend', '<span data-testid="you-label">Siz</span>'); tick()`);
    await p.set({ exemptSelf: false });
    await p.check('kendime mesaj ayarı kapalıyken o sohbet de bulanık', `hid('#t0')`);
});

scenario('sohbet değişince', async p => {
    await p.fresh();
    // React aynı öğeleri yeni sohbet için kullanır: metin ve gönderen yerinde değişir.
    await p.ev(`document.querySelectorAll('#rows [data-testid="author"]').forEach(a => { a.removeAttribute('data-testid'); a.id = 'eskiad'; a.textContent = 'gizli metin'; }); tick()`);
    await p.check('eski gönderen adının yerine gelen yazı bulanık', `hid('#eskiad')`);
    await p.over('#liste-ad');
    await p.ev(`(() => { const m = document.querySelector('#main'), c = m.cloneNode(true); m.replaceWith(c); })(); tick()`);
    await p.check('imleç listedeyken açılan sohbette son mesaj kapalı', `hid('#t11')`);
});

scenario('yıldızlı mesajlar ve video', async p => {
    await p.fresh();
    await p.ev(`document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(`<div data-testid="drawer-right" style="position:absolute;right:0;top:0;width:200px;background:#fff"><div data-testid="msg-container"><span id="yildiz">metin</span><img id="yildiz-foto" style="${box}"></div></div>`)}); tick()`);
    await p.check('yıldızlı mesajda yazı ve fotoğraf bulanık', `hid('#yildiz') && hid('#yildiz-foto')`);
    await p.over('#yildiz');
    await p.check('imleç balondayken ikisi de açık', `hid('#yildiz') || hid('#yildiz-foto')`, false);
    await p.ev(`(() => { const v = document.createElement('video'); document.body.append(v);
        for (const [k, x] of [['paused', false], ['ended', false], ['muted', false]]) Object.defineProperty(v, k, { get: () => x }); })()`);
    await p.check('sesli oynayan video görülüyor', `window.__wpg.playing()`);
});

scenario('küçük pencereler', async p => {
    await p.fresh();
    await p.ev(`document.querySelector('#t11').insertAdjacentHTML('beforeend', '<div data-testid="chat_thread_gif_thumb_image" id="gif" style="${box}"></div><img id="buyuk-emoji" alt="😂" style="width:300px;height:300px;display:block">');
        document.querySelector('#dl').innerHTML = ${JSON.stringify(`<div data-testid="participant-picker-chip"><span id="secilen">Kişi</span></div><div contenteditable="true" id="liste-adi">Aile</div><div role="list">${cell('l')}</div>`)};
        document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(`<div style="position:absolute;left:320px;bottom:60px;background:#fff"><div data-testid="reactions-details-cell-not-me"><span id="tepki-veren">Kişi</span></div>
        <div data-testid="contact-mention-list-item"><span id="bahset">Kişi</span></div>
        <div role="dialog" id="duzenle"><div contenteditable="true" id="duzenlenen">mesaj</div><button><span dir="auto" id="iptal">İptal</span></button></div>
        <div data-testid="media-viewer-modal"><p><span dir="auto" id="aciklama">açıklama</span></p></div></div>
        <div data-testid="drawer-middle" style="position:absolute;left:320px;top:0"><div data-testid="media-editor-canvas"><canvas id="alt" width="100" height="100"></canvas></div></div>`)}); tick()`);
    const all = ['#secilen', '#liste-adi', '#tepki-veren', '#bahset', '#duzenlenen', '#aciklama'];
    await p.check('son mesajdaki GIF ve emoji açıklamalı fotoğraf bulanık', `hid('#gif') && hid('#buyuk-emoji')`);
    await p.check('düzenlenen fotoğraf net', `hid('#alt')`, false);
    await p.check('imleç içerideyken pencereler açık', `${JSON.stringify(all)}.filter(hid).join()`, '');
    await p.leave();
    await p.check('imleç çıkınca hepsi bulanık', `${JSON.stringify(all)}.filter(s => !hid(s)).join()`, '');
    await p.check('düğme yazısı açık', `hid('#iptal')`, false);
    await p.ev(`document.querySelector('#box').focus()`);
    await p.send('Input.insertText', { text: '@' }); await p.tick();
    await p.check('dışarıdayken yazınca bahsetme listesi açılıyor', `hid('#bahset')`, false);
    await p.set({ unfocused: true });
    await p.check('arkadayken hepsi bulanık, düğme açık', `${JSON.stringify(all)}.concat('#alt').filter(s => !hid(s)).join() + hid('#iptal')`, 'false');
});

scenario('grup resmi düzenleme', async p => {
    // Gerçek yapı: üst üste iki tuval; üstteki fareyi yuttuğundan alttaki hiç :hover olmaz.
    const layers = (id) => `<div style="position:relative;width:200px;height:200px"><canvas id="${id}-ust" width="200" height="200" style="position:absolute;z-index:2"></canvas><canvas id="${id}" width="200" height="200"></canvas></div>`;
    await p.fresh();
    await p.ev(`document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(`<div style="position:absolute;left:320px;top:0;background:#fff">
        <div role="dialog"><div data-testid="profile-picture-edit-modal"><div data-testid="drawer-x">${layers('kirp')}</div></div></div>
        <div role="dialog">${layers('kamera')}<button data-testid="crop-tool-zoom-in">+</button></div>
        <div role="dialog">${layers('baska')}</div></div>`)}); tick()`);
    await p.check('kırpılan resim iki katmanıyla net', `['#kirp', '#kirp-ust', '#kamera', '#kamera-ust'].filter(hid).join()`, '');
    await p.check('başka penceredeki resim bulanık', `hid('#baska')`);
    await p.leave();
    await p.check('imleç çıkınca da net', `hid('#kirp') || hid('#kamera')`, false);
    await p.set({ unfocused: true });
    await p.check('arkadayken bulanık', `['#kirp', '#kirp-ust', '#kamera', '#kamera-ust'].filter(s => !hid(s)).join()`, '');
});

scenario('fare ipucu', async p => {
    await p.fresh({ panic: true });
    await p.ev(`document.querySelector('#t11').title = 'Kişi'; document.querySelector('#mc11').title = 'Üst'`);
    const titles = `document.querySelector('#t11').getAttribute('title') + '|' + document.querySelector('#mc11').getAttribute('title')`;
    await p.over('#t11');
    await p.check('panikte ipucu çıkmıyor', titles, 'null|null');
    await p.idle();
    await p.check('imleç gidince ipucu geri geliyor', titles, 'Kişi|Üst');
    await p.set({ panic: false });
    await p.over('#t11');
    await p.check('normalde ipucuna dokunulmuyor', titles, 'Kişi|Üst');
    await p.set({ panic: true });
    await p.check('imleç üstündeyken panik başlarsa ipucu kalkıyor', titles, 'null|null');
    await p.set({ panic: false });
    await p.check('panik bitince ipucu geri geliyor', titles, 'Kişi|Üst');
    await p.set({ revealWithCtrl: true });
    await p.check('Ctrl şartı varken ipucu çıkmıyor', titles, 'null|null');
});

scenario('tıklayınca açılıyor', async p => {
    await p.fresh({ unfocused: true });
    await p.check('arkadayken kapalı', `hid('#t11')`);
    const [x, y] = await p.ev(`edge('#t11')`);
    for (const type of ['mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await p.tick();
    await p.check('yardımcıdan haber gelmese de tıklayınca açılıyor', `hid('#t11')`, false);
});

scenario('chrome eklentisi', async p => {
    const ext = (f) => readFileSync(join(here, '../extension', f), 'utf8');
    await p.check('koruma katmanı masaüstüyle aynı', Promise.resolve(ext('privacy.js') === readFileSync(join(here, '../desktop/WhatsAppGizlilik/web/privacy.js'), 'utf8')));
    await p.send('Page.enable');
    // Eklentiler sayfadan yalıtılmış bir dünyada çalışır: aynısını kur, chrome.storage'ı taklit et.
    await p.send('Page.addScriptToEvaluateOnNewDocument', { worldName: 'eklenti', source: `window.chrome = { storage: { sync: { get: (k, cb) => cb({ blurOnUnfocus: false }) }, onChanged: { addListener() {} } } };
        ${ext('privacy.js').replace(guard, '')}\n${ext('content.js')}` });
    await p.load('/yavas');
    await p.ev(`new Promise(r => { const t = setInterval(() => { if (document.querySelector('#t12')) { clearInterval(t); r(); } }, 10); })`);
    await p.ev(HELPERS);
    await p.check('sayfa yüklenirken eski mesaj ve liste bulanık', `document.readyState === 'loading' && hid('#t0') && hid('#pane-side')`);
    await p.idle();
    await p.check('son mesaj açık, fotoğraf bulanık', `!hid('#t11') && hid('#photo')`);
    await p.leave();
    await p.check('imleç çıkınca son mesaj kapanıyor', `hid('#t11')`);
});

scenario('söküm', async p => {
    await p.fresh({ unfocused: true, hideNames: true });
    await p.ev(`window.__wpg.teardown(); document.querySelector('#rows').append(document.createElement('i')); tick()`);
    await p.check('sökülünce hiçbir şey bulanık değil', `hid('#t0') || hid('#pane-side') || hid('#photo')`, false);
    await p.check('sökülünce sayfada durum işareti kalmıyor', `[...document.documentElement.attributes].filter(a => a.name.startsWith('data-wpg')).length
        + [...document.body.classList].filter(c => c.startsWith('wpg-')).length`, 0);
});

const ekle = (html, yer = 'document.body') => `${yer}.insertAdjacentHTML('beforeend', ${JSON.stringify(html)}); tick()`;

scenario('ek: medya ve belge kaçakları', async p => {
    await p.fresh();
    await p.ev(ekle(`<img id="orta" style="width:60px;height:60px;display:block"><canvas id="tuval" width="200" height="150" style="display:block"></canvas><div data-testid="document-thumb" id="belge-on" style="width:120px;height:80px"></div><video id="vid" style="width:16px;height:16px;display:block"></video>`, `document.querySelector('#t11')`));
    await p.check('60 px resim, büyük tuval ve belge önizlemesi bulanık', `['#orta', '#tuval', '#belge-on'].filter(s => !hid(s)).join()`, '');
    await p.ev(`(() => { const v = document.querySelector('#vid'); v.style.width = v.style.height = '120px'; v.dispatchEvent(new Event('loadedmetadata')); })(); tick()`);
    await p.check('boyutu sonradan büyüyen video bulanık', `hid('#vid')`);
    await p.ev(ekle(`<div data-testid="media-hub-modal"><div role="listitem"><span id="dosya">rapor.pdf</span></div></div>`));
    await p.check('medya penceresindeki dosya adı bulanık', `hid('#dosya')`);
});

scenario('ek: sistem mesajı', async p => {
    await p.fresh();
    await p.ev(`document.querySelector('#rows').insertAdjacentHTML('afterbegin', '<div role="row"><span id="sistem">Ali, Veli kişisini ekledi</span></div>'); tick()`);
    await p.check('balonsuz eski satır bulanık', `hid('#sistem')`);
});

scenario('ek: sohbet dışında yazmak', async p => {
    await p.fresh({ typingHold: 700 });
    await p.leave();
    await p.ev(`document.querySelector('#ara').focus()`);
    await p.send('Input.insertText', { text: 'a' }); await p.tick(200);
    await p.check('arama kutusuna yazmak son mesajları açmıyor', `hid('#t11')`);
    await p.set({ typingHold: 8000 });
    await p.over('#liste-ad');
    await p.ev(`document.querySelector('#box').focus()`);
    await p.send('Input.insertText', { text: 'a' }); await p.tick(50);
    await p.idle();
    await p.over('#liste-ad');
    await p.check('listeye yeniden geçince az önce yazılmış olsa da kapanıyor', `hid('#t11')`);
});

scenario('ek: imleç listedeyken sonradan açılan sohbet', async p => {
    await p.fresh();
    await p.ev(`window.sohbet = document.querySelector('#main'); window.yer = sohbet.parentElement; yer.style.minHeight = '500px'; sohbet.remove(); tick()`);
    await p.over('#liste-ad');
    await p.ev(`yer.append(sohbet); tick()`);
    await p.check('klavyeyle açılan sohbette son mesaj kapalı', `hid('#t11')`);
});

scenario('ek: isim gizliyken başlık ve panel', async p => {
    await p.fresh({ hideNames: true });
    await p.ev(ekle(`<div data-testid="conversation-header-avatar" id="avatar">foto</div><span dir="auto" id="altyazi">Ali, Veli</span><img id="bas-foto" style="width:20px;height:20px">`, `document.querySelector('#main header')`));
    await p.check('başlıktaki foto ve üye adları bulanık', `['#avatar', '#altyazi', '#bas-foto'].filter(s => !hid(s)).join()`, '');
    await p.ev(ekle(`<div data-testid="drawer-right" style="position:absolute;right:0;top:0;width:200px;background:#fff"><div data-testid="chat-info-drawer"><section><span id="p-ad">Kişi Adı</span></section></div></div>`));
    await p.check('paneldeki ad bulanık', `hid('#p-ad')`);
    await p.over('#p-ad');
    await p.check('imleç paneldeyken ad açılıyor', `hid('#p-ad')`, false);
    await p.fresh({ previewOnly: true });
    await p.ev(ekle('<span data-testid="last-msg-status" id="durum">Ali:</span>', `document.querySelector('#pane-side [data-testid="cell-frame-container"]')`));
    await p.check('yalnız önizleme modunda son mesajı yazan kişi bulanık', `hid('#durum')`);
});

scenario('ek: arkadayken ipucu ve sahte tıklama', async p => {
    await p.fresh({ unfocused: true });
    await p.ev(`document.querySelector('#t11').title = 'Kişi'`);
    await p.over('#t11');
    await p.check('arkadayken ipucu çıkmıyor', `document.querySelector('#t11').getAttribute('title') === null`);
    await p.ev(`document.querySelector('#t11').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); tick()`);
    await p.check('sayfanın ürettiği tıklama açmıyor', `hid('#t11')`);
});

scenario('ek: takılı Ctrl ve gizlenen pencere', async p => {
    await p.fresh({ revealWithCtrl: true });
    await p.over('#t0');
    await p.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17, modifiers: 2 });
    await p.tick();
    await p.check('Ctrl basılıyken açık', `hid('#t0')`, false);
    await p.ev(`window.dispatchEvent(new FocusEvent('blur')); tick()`);
    await p.check('pencere odağı gidince Ctrl bırakılmış sayılıyor', `hid('#t0')`);
    await p.fresh();
    await p.check('gizlenirken yarım kalan geçiş bitiriliyor', `(() => { const r = document.querySelector('#t11').closest('[role="row"]');
        window.__wpg.update({ unfocused: true }); getComputedStyle(r).filter;
        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange')); return getComputedStyle(r).filter; })()`, 'blur(11.2px)');
});

scenario('ek: ayar, yeniden enjeksiyon, giriş ekranı', async p => {
    await p.fresh({ blurElsewhere: false, blurChats: false, fallbackAfter: 100 });
    await p.ev(ekle(`<div role="dialog"><div data-testid="msg-container"><span id="pencere">metin</span></div></div>`));
    await p.check('"başka ekranlar" kapalıyken pencere açık', `hid('#pencere')`, false);
    await p.ev(`${script}; tick()`);
    await p.check('aynı sürüm yeniden yüklenince ayarlar korunuyor', `hid('#pane-side')`, false);
    await p.set({ blurChats: true });
    await p.ev(`document.querySelector('#mount').innerHTML = '<div id="y">' + '<div role="button">Dil</div>'.repeat(12) + '</div>'; tick(1200)`);
    await p.leave();
    await p.check('birkaç düğmeli giriş ekranı kapanmıyor', `hid('#y')`, false);
});

scenario('ek: sağlık kontrolü sorunları görüyor', async p => {
    await p.fresh({ showAuthors: false });
    const has = (m) => `window.__wpg.health().problems.includes('${m}')`;
    const off = (s) => `(e => { e.style.setProperty('transition', 'none', 'important'); e.style.setProperty('filter', 'none', 'important'); })(document.querySelector('${s}'))`;
    const back = (s) => `document.querySelector('${s}').style.removeProperty('filter')`;
    await p.ev(`document.documentElement.style.setProperty('--wpg-v', '0')`);
    await p.check('stil sürümü tutmuyor', has('stil yüklenmemiş'));
    await p.ev(`document.documentElement.style.removeProperty('--wpg-v'); ${off('#pane-side')}`);
    await p.check('liste açık kalmış', has('sohbet listesi bulanık değil'));
    await p.ev(`${back('#pane-side')}; document.querySelectorAll('[data-wpg-bl]').forEach(e => e.removeAttribute('data-wpg-bl')); ${off('#rows [role="row"]')}`);
    await p.check('eski mesaj açık kalmış', has('eski mesaj bulanık değil'));
    await p.ev(`${back('#rows [role="row"]')}; document.querySelector('#main').insertAdjacentHTML('beforeend', '<div data-testid="conv-msg-x"></div><span data-testid="quoted-message-color-bar"></span>')`);
    await p.check('satır dışında mesaj', has('1 mesaj satır dışında (role=row değişmiş)'));
    await p.check('tanınmayan alıntı kutusu', has('alıntı kutusu tanınmadı'));
    await p.set({ panic: true });
    await p.ev(off('body'));
    await p.check('panik örtmüyor', has('panik katmanı sayfayı örtmüyor'));
    await p.ev(`document.querySelector('#app').style.setProperty('height', '0px', 'important'); document.querySelector('#app').style.bottom = 'auto'`);
    await p.check('sayfa çökmüş', has('sayfa çöktü (pencere karanlık)'));
});

scenario('ek: sessiz video', async p => {
    await p.fresh();
    await p.ev(`(() => { const v = document.createElement('video'); document.body.append(v);
        for (const [k, x] of [['paused', false], ['ended', false], ['muted', true]]) Object.defineProperty(v, k, { get: () => x }); })()`);
    await p.check('sessiz GIF oynayan video sayılmıyor', `window.__wpg.playing()`, false);
});

scenario('ek: sağlık açık kalmış mesajı görüyor', async p => {
    await p.fresh();
    await p.ev(`document.querySelectorAll('#rows [role="row"]:first-child, #rows [role="row"]:first-child *').forEach(e => { e.style.setProperty('transition', 'none', 'important'); e.style.setProperty('filter', 'none', 'important'); })`);
    await p.check('ilk satır gerçekten açık', `hid('#t0')`, false);
    await p.check('sağlık bunu bildiriyor', `window.__wpg.health().problems.includes('eski mesaj bulanık değil')`);
});

// ---- Koşucu -----------------------------------------------------------------------------------

const WORKERS = 6;
let failed = 0, passed = 0;
const kill = setTimeout(() => { console.log('ZAMAN AŞIMI'); chrome.kill(); process.exit(2); }, 180000);
try {
    const url = await new Promise((ok, no) => {
        let buf = '';
        chrome.stderr.on('data', d => { buf += d; const m = buf.match(/ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[\w-]+/); if (m) ok(m[0]); });
        chrome.on('exit', () => no(new Error('Chrome kapandı')));
    });
    const browser = await connect(url);
    const queue = scenarios.map((s, i) => ({ ...s, i })), done = [];
    await Promise.all(Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
        for (let s; (s = queue.shift());) {
            const p = await Page.open(browser, new URL(url).port); // her senaryo kendi penceresinde
            try { await s.run(p); } catch (e) { p.failed++; p.lines.push('  HATA   ' + e.message); }
            done[s.i] = `${s.name}\n${p.lines.join('\n')}`;
            failed += p.failed; passed += p.lines.length - p.failed;
        }
    }));
    console.log(done.join('\n'));
} catch (e) { failed++; console.log('HATA', e.message); }
finally {
    clearTimeout(kill);
    server.closeAllConnections(); server.close();
    const gone = new Promise(r => chrome.on('exit', r));
    chrome.kill(); await Promise.race([gone, new Promise(r => setTimeout(r, 3000))]);
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { }
}
console.log(`\n${passed} geçti, ${failed} kaldı`);
process.exit(failed ? 1 : 0);
