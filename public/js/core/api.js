/* Cliente HTTP para o backend Space Farm */

const TOKEN_KEY = 'sf.token.v4';

class Api {
  constructor() {
    this.token = localStorage.getItem(TOKEN_KEY) || '';
    this.online = false;
  }

  setToken(token) {
    this.token = token || '';
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  }

  async request(path, { method = 'GET', body, timeout = 9000 } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await fetch(path, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.error || `HTTP ${res.status}`);
        err.status = res.status;
        err.data = data;
        throw err;
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  async health(timeout = 2600) {
    try {
      const data = await this.request('/api/health', { timeout });
      return data?.ok ? data : null;
    } catch {
      return null;
    }
  }

  authTelegram(initData) {
    return this.request('/api/auth/telegram', { method: 'POST', body: { initData } });
  }

  authGuest(deviceId, name) {
    return this.request('/api/auth/guest', { method: 'POST', body: { deviceId, name } });
  }

  getState() {
    return this.request('/api/state');
  }

  action(action) {
    return this.request('/api/action', { method: 'POST', body: { action } });
  }

  actions(actions) {
    return this.request('/api/actions', { method: 'POST', body: { actions } });
  }

  leaderboard() {
    return this.request('/api/leaderboard');
  }

  profile(id) {
    return this.request(`/api/players/${encodeURIComponent(id)}`);
  }
}

export const api = new Api();
