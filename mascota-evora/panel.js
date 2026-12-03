(() => {
  const config = globalThis.agendaEvoraPet;
  const button = document.getElementById('btnToggleEvoraPet');
  const label = document.getElementById('evoraPetToggleLabel');
  if (!config || !button || !label) return;
  const key = config.settingsKey;
  async function allowed() {
    return config.canUse(await chrome.storage.local.get(['session','user']));
  }
  async function refresh() {
    button.hidden = !(await allowed());
    if (button.hidden) return;
    const value = (await chrome.storage.sync.get(key))[key] || {};
    button.setAttribute('aria-pressed', String(Boolean(value.enabled)));
    label.textContent = value.enabled ? 'Gatito activado' : 'Gatito desactivado';
    button.title = value.enabled ? 'Desactivar gatito' : 'Activar gatito';
  }
  button.addEventListener('click', async () => {
    if (!(await allowed())) return;
    const value = (await chrome.storage.sync.get(key))[key] || {};
    await chrome.storage.sync.set({[key]: {...value, enabled: !value.enabled}});
    await refresh();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if ((area === 'local' && (changes.user || changes.session)) || (area === 'sync' && changes[key])) void refresh();
  });
  void refresh();
})();
