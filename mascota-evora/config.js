// Cuenta confirmada y recursos originales incorporados.
globalThis.agendaEvoraPet = Object.freeze({
  email: 'evora.sanchez@workout-events.com',
  assetsReady: true,
  settingsKey: 'agendaEvoraPetSettings',
  canUse(stored) {
    const expiresAt = Number(stored.session?.expires_at || 0);
    return Boolean(this.assetsReady && this.email && stored.session?.access_token &&
      (!expiresAt || expiresAt > Math.floor(Date.now() / 1000)) &&
      String(stored.user?.email || '').trim().toLowerCase() === this.email);
  }
});
