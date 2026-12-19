/* Integração oficial com o Telegram Mini Apps SDK */

export const telegram = {
  app: null,
  available: false,
  user: null,
  initData: '',
  colorScheme: 'dark',
  platform: 'web',
  _backFn: null,

  init() {
    const app = window.Telegram?.WebApp;
    if (!app) return this;
    this.app = app;
    this.available = true;
    this.initData = app.initData || '';
    this.user = app.initDataUnsafe?.user || null;
    this.colorScheme = app.colorScheme || 'dark';
    this.platform = app.platform || 'web';

    try {
      app.ready();
      app.expand?.();
      app.setHeaderColor?.('#07031a');
      app.setBackgroundColor?.('#05030f');
      app.setBottomBarColor?.('#0a0620');
      app.disableVerticalSwipes?.();
      app.enableClosingConfirmation?.();
    } catch (err) {
      console.warn('[telegram] init', err);
    }

    document.documentElement.dataset.platform = this.platform;
    document.documentElement.dataset.theme = this.colorScheme;

    app.onEvent?.('themeChanged', () => {
      this.colorScheme = app.colorScheme || 'dark';
      document.documentElement.dataset.theme = this.colorScheme;
    });

    app.onEvent?.('viewportChanged', () => {
      const h = app.viewportStableHeight || window.innerHeight;
      document.documentElement.style.setProperty('--tg-vh', `${h}px`);
    });

    return this;
  },

  get isTelegram() {
    return this.available;
  },

  haptic(type = 'light') {
    const h = this.app?.HapticFeedback;
    if (!h) return;
    try {
      if (type === 'success' || type === 'error' || type === 'warning') {
        h.notificationOccurred(type);
      } else if (type === 'select') {
        h.selectionChanged();
      } else {
        h.impactOccurred(type);
      }
    } catch { /* ignore */ }
  },

  /* Botão voltar nativo do Telegram */
  setBack(fn) {
    const bb = this.app?.BackButton;
    if (!bb) return;
    try {
      if (this._backFn) bb.offClick(this._backFn);
      if (fn) {
        this._backFn = fn;
        bb.onClick(fn);
        bb.show();
      } else {
        this._backFn = null;
        bb.hide();
      }
    } catch { /* ignore */ }
  },

  close() {
    try { this.app?.close(); } catch { /* ignore */ }
  },

  share(url, text = 'Jogue Space Farm comigo! 🌌🚀') {
    const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
    try {
      if (this.app?.openTelegramLink) this.app.openTelegramLink(shareUrl);
      else window.open(shareUrl, '_blank', 'noopener');
    } catch {
      window.open(shareUrl, '_blank', 'noopener');
    }
  },

  openLink(url) {
    try {
      if (this.app?.openLink) this.app.openLink(url);
      else window.open(url, '_blank', 'noopener');
    } catch {
      window.open(url, '_blank', 'noopener');
    }
  },

  showAlert(message) {
    try {
      if (this.app?.showAlert) { this.app.showAlert(message); return true; }
    } catch { /* ignore */ }
    return false;
  },

  confirm(message) {
    try {
      if (this.app?.showConfirm) {
        this.app.showConfirm(message, (ok) => {
          window.dispatchEvent(new CustomEvent('sf:confirm', { detail: { ok } }));
        });
        return true;
      }
    } catch { /* ignore */ }
    return false;
  },
};
