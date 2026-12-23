// privacy.js'i görünmez Chrome'da, WhatsApp'ın yapısını taklit eden sahte bir sayfada sınar.
// Gerçek WhatsApp'a bağlanmaz.
// Kullanım: node tests/privacy.test.mjs [privacy.js yolu]     (Node 22+, Chrome; CHROME ile yol verilebilir)
import { spawn } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const file = process.argv[2] ?? join(here, '../desktop/WhatsAppGizlilik/web/privacy.js');
const guard = "if (location.hostname !== 'web.whatsapp.com') return;";
const source = readFileSync(file, 'utf8');
if (!source.includes(guard)) throw new Error('alan adı koruması bulunamadı');
const script = source.replace(guard, '');

const chromePath = process.env.CHROME ?? [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);
if (!chromePath) throw new Error('Chrome bulunamadı');

const box = 'width:120px;height:120px;display:block';
// WhatsApp'taki alıntı kutusu: yanıtın içinde ve yazma alanının üstünde aynı yapı.
const quote = (id) => `<div data-testid="quoted-message" id="q${id}"><div role="button"><span data-testid="quoted-message-color-bar"></span>
  <div><div><div><span data-testid="author">Alıntılanan</span></div><div><span id="qt${id}">eski metin</span></div></div></div></div></div>`;
const row = (i, { author = true, media = '' } = {}) => `<div role="row"><div data-testid="conv-msg-${i}">
  <div data-testid="msg-container" id="mc${i}"><div class="wrap">${author ? `<div class="top"><span data-testid="author">Ad</span></div>` : ''}
  <div class="body" id="t${i}">mesaj ${i}</div>${media}</div></div></div></div>`;
const PAGE = `<div id="mount"><div id="app"><div id="side"><div id="pane-side">liste</div></div>
<div id="main"><header><span data-testid="conversation-info-header">Grup</span></header>
<div data-testid="conversation-subheader" id="pin">sabit mesaj</div>
<div id="rows">${Array.from({ length: 12 }, (_, i) => row(i)).join('')}
${row(12, { media: `<img id="photo" style="${box}">` })}</div><footer id="foot"></footer></div></div></div>
<div id="portal">dışarıda açılan pencere</div>`;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const profile = mkdtempSync(join(tmpdir(), 'wpg-test-'));
const chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--window-size=900,1400', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });

let failed = 0, passed = 0;
const kill = setTimeout(() => { console.log('ZAMAN AŞIMI'); chrome.kill(); process.exit(2); }, 45000);
try {
    const port = await new Promise((ok, no) => {
        let buf = '';
        chrome.stderr.on('data', d => { buf += d; const m = buf.match(/ws:\/\/127\.0\.0\.1:(\d+)/); if (m) ok(m[1]); });
        chrome.on('exit', () => no(new Error('Chrome kapandı')));
    });
    const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise(r => ws.onopen = r);
    let id = 0; const pend = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); pend.delete(m.id); };
    const send = (method, params = {}) => new Promise(r => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
    const ev = async (expression) => {
        const m = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        if (m.result.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description ?? 'sayfa hatası');
        return m.result.result.value;
    };
    const mouse = (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });

    // Her senaryo temiz sayfada başlar.
    const fresh = async (settings = {}) => {
        const tree = await send('Page.getFrameTree');
        await send('Page.navigate', { url: 'about:blank' });
        await send('Page.setDocumentContent', { frameId: tree.result.frameTree.frame.id, html: `<!doctype html><body>${PAGE}</body>` });
        await ev(`window.__wpg = undefined; ${script}; window.__wpg.update(${JSON.stringify({ alwaysBlurMedia: true, ...settings })});
            window.hid = (s) => { for (let e = document.querySelector(s); e && e !== document.documentElement; e = e.parentElement)
                if (getComputedStyle(e).filter.startsWith('blur')) return true; return false; };
            window.tick = () => new Promise(r => setTimeout(r, 600)); tick();`);
    };
    const check = async (name, expr, want = true) => {
        const got = await ev(expr);
        const ok = got === want;
        ok ? passed++ : failed++;
        console.log(`${ok ? 'geçti ' : 'KALDI '} ${name}${ok ? '' : `  (beklenen ${want}, gelen ${got})`}`);
    };

    await fresh();
    await check('eski mesaj bulanık', `hid('#t0')`);
    await check('son mesaj açık', `hid('#t11')`, false);
    await check('eski mesajda gönderen adı açık', `hid('#mc0 [data-testid="author"]')`, false);
    await check('sohbet listesi bulanık', `hid('#pane-side')`);
    await check('son mesajdaki fotoğraf bulanık', `hid('#photo')`);
    await check('sabitlenmiş mesaj şeridi bulanık', `hid('#pin')`);
    await check('sağlık kontrolü temiz', `window.__wpg.health().ok`);
    await check('yeni eski-mesaj eklendiği anda bulanık', `(async () => { const d = document.createElement('div'); d.setAttribute('role','row');
        d.innerHTML = '<div data-testid="msg-container"><div id="fresh">x</div></div>'; document.querySelector('#rows').prepend(d);
        await null; return hid('#fresh'); })()`);

    await fresh();
    await check('React sınıfları baştan yazınca eski mesaj açılmıyor', `(async () => {
        document.querySelectorAll('#main [role="row"] *').forEach(e => e.className = 'yeni'); await tick(); return hid('#t0'); })()`);
    await check('React sınıfları baştan yazınca son mesaj bulanıklaşmıyor', `(async () => {
        document.querySelectorAll('#main [role="row"]').forEach(e => e.className = 'yeni'); await tick(); return hid('#t11'); })()`, false);

    await fresh();
    await check('küçük yer tutucu gerçek fotoğrafa dönünce bulanık', `(async () => {
        const i = document.createElement('img'); i.id = 'grow'; i.style.cssText = 'width:16px;height:16px;display:block';
        document.querySelector('#t11').append(i); await tick(); const small = !hid('#grow');
        i.style.cssText = '${box}'; i.src = '${PNG}'; await tick(); return small && hid('#grow'); })()`);

    const addQuotes = `(() => { document.querySelector('#t1').insertAdjacentHTML('beforebegin', ${JSON.stringify(quote('old'))});
        document.querySelector('#t11').insertAdjacentHTML('beforebegin', ${JSON.stringify(quote('new'))});
        document.querySelector('#foot').innerHTML = ${JSON.stringify(quote('foot'))}; })()`;
    await fresh();
    await check('alıntı eklendiği anda bulanık', `(async () => { ${addQuotes}; await null; return hid('#qtnew') && hid('#qtfoot'); })()`);
    await ev('tick()');
    await check('son mesajdaki alıntı bulanık', `hid('#qtnew')`);
    await check('son mesajın kendi metni açık', `hid('#t11')`, false);
    await check('alıntılanan kişinin adı açık', `hid('#qnew [data-testid="author"]')`, false);
    await check('yanıt yazarken üstteki alıntı bulanık', `hid('#qtfoot')`);
    await check('eski mesajdaki alıntı bulanık', `hid('#qtold')`);
    await check('eski mesajda gönderen adı alıntıyla da açık', `hid('#mc1 .top [data-testid="author"]')`, false);
    await check('alıntıyla sağlık kontrolü temiz', `window.__wpg.health().ok`);
    const q = await ev(`(() => { const r = document.querySelector('#t11').getBoundingClientRect(); return [r.x + 5, r.y + 5]; })()`);
    await mouse(...q); await ev('tick()');
    await check('fare sohbetteyken alıntılar açık', `hid('#qtnew') || hid('#qtfoot') || hid('#qtold')`, false);
    await mouse(890, 1390); await ev('tick()');
    await ev(`window.__wpg.update({ showAuthors: false }); tick()`);
    await check('isimler gizliyken alıntılanan ad da gizli', `hid('#qnew [data-testid="author"]')`);
    await ev(`window.__wpg.update({ blurMessages: false }); tick()`);
    await check('mesaj bulanıklığı kapalıyken alıntı açık', `hid('#qtnew')`, false);

    for (const mode of ['panic', 'unfocused']) {
        await fresh({ [mode]: true });
        await check(`${mode}: son mesaj gizli`, `hid('#t11')`);
        await check(`${mode}: uygulama kökü dışındaki pencere gizli`, `hid('#portal')`);
        await check(`${mode}: sağlık kontrolü temiz`, `window.__wpg.health().ok`);
        await check(`${mode}: kök öğenin adı değişse de gizli`, `(document.querySelector('#app').id = 'yeni', hid('#t11'))`);
        await ev(`window.__wpg.update({ ${mode}: false }); tick()`);
        await check(`${mode} kapanınca açılıyor`, `hid('#t11')`, false);
    }

    // Geçiş: odak kaybı yumuşak başlar, panik ilk anda tam bulanıktır.
    const first = (mode) => `(() => { window.__wpg.update({ ${mode}: true }); return parseFloat(getComputedStyle(document.querySelector('#mount')).filter.slice(5)); })()`;
    await fresh();
    await check('odak kaybı yumuşak geçiyor', `${first('unfocused')} < 28`);
    await ev('tick()');
    await check('odak kaybı tam bulanıklıkla bitiyor', `getComputedStyle(document.querySelector('#mount')).filter`, 'blur(28px)');
    await fresh();
    await check('panik ilk anda tam bulanık', first('panic'), 28);
    await fresh();
    await check('pencere gizliyken geçiş beklenmiyor', `(document.body.classList.add('wpg-hidden'), ${first('unfocused')})`, 28);

    await fresh();
    const at = await ev(`(() => { const r = document.querySelector('#t11').getBoundingClientRect(); return [r.x + 5, r.y + 5]; })()`);
    await mouse(...at); await ev('tick()');
    await check('okuma modu: fare sohbetteyken eski mesaj açık', `hid('#t0')`, false);
    await check('okuma modu: fare sohbetteyken sabit mesaj açık', `hid('#pin')`, false);
    await mouse(890, 1390); await ev('tick()');
    await check('okuma modu: fare çıkınca eski mesaj bulanık', `hid('#t0')`);
} catch (e) { failed++; console.log('HATA', e.message); }
finally {
    clearTimeout(kill);
    const gone = new Promise(r => chrome.on('exit', r));
    chrome.kill(); await Promise.race([gone, new Promise(r => setTimeout(r, 3000))]);
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { }
}
console.log(`\n${passed} geçti, ${failed} kaldı`);
process.exit(failed ? 1 : 0);
