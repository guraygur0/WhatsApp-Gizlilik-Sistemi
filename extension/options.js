document.addEventListener('DOMContentLoaded', () => {
  const blurChatsCheckbox = document.getElementById('blurChats');
  const blurMessagesCheckbox = document.getElementById('blurMessages');

  // Kayıtlı ayarları yükle
  chrome.storage.sync.get(['blurChats', 'blurMessages'], (result) => {
    blurChatsCheckbox.checked = result.blurChats !== false;
    blurMessagesCheckbox.checked = result.blurMessages !== false;
  });

  // Ayarlar değiştiğinde kaydet
  blurChatsCheckbox.addEventListener('change', (event) => {
    chrome.storage.sync.set({ blurChats: event.target.checked });
  });

  blurMessagesCheckbox.addEventListener('change', (event) => {
    chrome.storage.sync.set({ blurMessages: event.target.checked });
  });
});