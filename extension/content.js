// Genel ayarları tutacak değişken
let settings = {
    blurChats: true,
    blurMessages: true,
};

let blurTimeout = null;

// Performans için Debounce Fonksiyonu
// DOM her değiştiğinde anında çalışmak yerine, değişiklikler bittikten 150ms sonra çalışır.
function debounceApplyBlur() {
    if (blurTimeout) clearTimeout(blurTimeout);
    blurTimeout = setTimeout(applyBlur, 150);
}

// Blurlama işlemini yapan ana fonksiyon
function applyBlur() {
    // 1. Sohbet listesini blurlama
    if (settings.blurChats) {
        document.body.classList.add('blur-chat-list');
    } else {
        document.body.classList.remove('blur-chat-list');
    }

    // 2. Mesajları blurlama
    if (settings.blurMessages) {
        // Sadece aktif sohbet penceresini (sağ taraf) hedef al
        const chatPane = document.querySelector('#main');
        if (!chatPane) return; // Açık bir sohbet yoksa işlemi durdur

        // WhatsApp'ta mesajlar genellikle role="row" niteliğine sahip div'lerdir
        const messages = chatPane.querySelectorAll('div[role="row"]');

        // Önce olası tüm blurları temizle (dinamik yüklemelerde sorun olmaması için)
        chatPane.querySelectorAll('.message-blurred').forEach(msg => msg.classList.remove('message-blurred'));

        if (messages.length > 5) {
            // Son 5 mesaj dışındakileri seç ve blurla
            const messagesToBlur = Array.from(messages).slice(0, -5);
            messagesToBlur.forEach(msg => {
                msg.classList.add('message-blurred');
            });
        }
    } else {
        // Ayar kapalıysa tüm mesajlardaki bluru kaldır
        document.querySelectorAll('.message-blurred').forEach(msg => msg.classList.remove('message-blurred'));
    }
}

// Ayarları al ve uygula
function refreshSettingsAndApply() {
    chrome.storage.sync.get(['blurChats', 'blurMessages'], (result) => {
        settings.blurChats = result.blurChats !== false;
        settings.blurMessages = result.blurMessages !== false;
        applyBlur();
    });
}

// WhatsApp Web DOM dinleyicisi
const observer = new MutationObserver((mutations) => {
    debounceApplyBlur(); // Doğrudan applyBlur yerine debounce kullanıyoruz
});

// Gözlemciyi başlat
setTimeout(() => {
    const targetNode = document.querySelector('#app') || document.body;
    if (targetNode) {
        observer.observe(targetNode, { childList: true, subtree: true });
    }
    refreshSettingsAndApply();
}, 2000);

// Ayarlar değiştiğinde tetikle
chrome.storage.onChanged.addListener((changes, namespace) => {
    refreshSettingsAndApply();
});