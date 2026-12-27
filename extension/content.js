// Koruma katmanı privacy.js'te (masaüstü uygulamasıyla aynı dosya; derleme sırasında kopyalanır).
// Burası yalnız eklenti ayarlarını ve sekmenin önde olup olmadığını ona iletir.
(() => {
    const keys = ['blurChats', 'blurMessages', 'alwaysBlurMedia', 'hideNames', 'blurOnUnfocus'];
    let blurOnUnfocus = true;

    function send(stored) {
        const { blurOnUnfocus: shut, ...rest } = stored;
        if (typeof shut === 'boolean') blurOnUnfocus = shut;
        window.__wpg.update({ ...rest, unfocused: blurOnUnfocus && !document.hasFocus() });
    }

    chrome.storage.sync.get(keys, send);
    chrome.storage.onChanged.addListener(() => chrome.storage.sync.get(keys, send));
    for (const type of ['focus', 'blur']) window.addEventListener(type, (e) => { if (e.target === window) send({}); }, true);
})();
