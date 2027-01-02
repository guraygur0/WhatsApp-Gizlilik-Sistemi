// Koruma katmanı privacy.js'te (masaüstü uygulamasıyla aynı dosya; derleme sırasında kopyalanır).
// Burası yalnız eklenti ayarlarını ve sekmenin önde olup olmadığını ona iletir.
(() => {
    const defaults = { blurChats: true, blurMessages: true, alwaysBlurMedia: true, hideNames: false, blurOnUnfocus: true };
    let blurOnUnfocus = true;

    const focus = () => window.__wpg.update({ unfocused: blurOnUnfocus && !document.hasFocus() });
    function load(stored) {
        const s = {};
        for (const k in defaults) s[k] = typeof stored[k] === 'boolean' ? stored[k] : defaults[k]; // silinmiş ya da bozuk ayar: varsayılan
        blurOnUnfocus = s.blurOnUnfocus;
        delete s.blurOnUnfocus;
        window.__wpg.update(s);
        focus();
    }

    const keys = Object.keys(defaults);
    chrome.storage.sync.get(keys, load);
    chrome.storage.onChanged.addListener(() => chrome.storage.sync.get(keys, load));
    for (const type of ['focus', 'blur']) window.addEventListener(type, (e) => { if (e.target === window) focus(); }, true);
})();
