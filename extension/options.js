const defaults = { blurChats: true, blurMessages: true, alwaysBlurMedia: true, hideNames: false, blurOnUnfocus: true };

chrome.storage.sync.get(defaults, (stored) => {
  for (const id of Object.keys(defaults)) {
    const box = document.getElementById(id);
    box.checked = typeof stored[id] === 'boolean' ? stored[id] : defaults[id];
    box.addEventListener('change', () => chrome.storage.sync.set({ [id]: box.checked }));
  }
});
