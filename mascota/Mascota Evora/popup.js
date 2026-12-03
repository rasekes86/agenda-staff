const DEFAULTS = { enabled: true, size: 1, sleepAfter: 60, disabledSites: [] };
const $ = (id) => document.getElementById(id);

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let host = '';
  try { host = new URL(tab.url).hostname; } catch (_) {}

  const s = await chrome.storage.sync.get(DEFAULTS);
  $('enabled').checked = s.enabled;
  $('size').value = s.size;
  $('sleepAfter').value = String(s.sleepAfter);
  $('site').checked = !s.disabledSites.includes(host);
  $('site').disabled = !host;

  $('enabled').onchange = (e) => chrome.storage.sync.set({ enabled: e.target.checked });
  $('size').oninput = (e) => chrome.storage.sync.set({ size: Number(e.target.value) });
  $('sleepAfter').onchange = (e) => chrome.storage.sync.set({ sleepAfter: Number(e.target.value) });
  $('site').onchange = async (e) => {
    const { disabledSites } = await chrome.storage.sync.get(DEFAULTS);
    const set = new Set(disabledSites);
    e.target.checked ? set.delete(host) : set.add(host);
    chrome.storage.sync.set({ disabledSites: [...set] });
  };

  document.querySelectorAll('button[data-cmd]').forEach((b) => {
    b.onclick = () => chrome.tabs.sendMessage(tab.id, { cmd: b.dataset.cmd }).catch(() => {});
  });
})();
