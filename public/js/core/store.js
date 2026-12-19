/* Estado global do jogo: modo online (servidor autoritativo) com fallback
   local/offline. Salva automaticamente no navegador e sincroniza com o servidor. */

import { createState, normalizeState, tick, applyAction } from '../../../shared/engine.js';
import { api } from './api.js';
import { telegram } from './telegram.js';
import { uid } from './utils.js';

const CACHE_KEY = 'sf.state.v4';
const QUEUE_KEY = 'sf.queue.v4';
const DEVICE_KEY = 'sf.device.v1';
const SETTINGS_KEY = 'sf.settings.v1';

function getDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = (crypto.randomUUID ? crypto.randomUUID() : uid('dev')).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return uid('dev').slice(0, 40);
  }
}

class Store {
  constructor() {
    this.state = null;
    this.mode = 'local'; // local | online | offline
    this.queue = [];
    this.listeners = new Set();
    this.ready = false;
    this.revision = 0;
    this.busy = 0;
    this.deviceId = getDeviceId();
    this._saveTimer = null;
    this._syncTimer = null;
    this._loop = null;
    this._refreshTimer = null;
    this._lastTick = 0;
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(kind, meta = {}) {
    for (const fn of this.listeners) {
      try { fn(kind, meta); } catch (err) { console.error('[store listener]', err); }
    }
  }

  /* ------------------------------ Persistência ---------------------------- */
  loadCache() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed?.state || null;
    } catch { return null; }
  }

  loadQueue() {
    try {
      const raw = localStorage.getItem(QUEUE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch { return []; }
  }

  saveQueue() {
    try {
      if (this.queue.length) localStorage.setItem(QUEUE_KEY, JSON.stringify(this.queue.slice(-40)));
      else localStorage.removeItem(QUEUE_KEY);
    } catch { /* ignore */ }
  }

  loadDeviceSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }

  applyLocalSettings() {
    const local = this.loadDeviceSettings();
    if (!local || !this.state) return;
    this.state.settings = { ...this.state.settings, ...local };
  }

  save() {
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this._writeCache();
    }, 400);
  }

  saveNow() {
    if (this._saveTimer) { clearTimeout(this._saveTimer); this._saveTimer = null; }
    this._writeCache();
  }

  _writeCache() {
    if (!this.state) return;
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: Date.now(), state: this.state }));
    } catch (err) {
      console.warn('[store] não foi possível salvar no cache', err?.message);
    }
  }

  /* --------------------------------- Boot --------------------------------- */
  async boot() {
    const cached = this.loadCache();
    if (cached) {
      this.state = normalizeState(cached);
      this.applyLocalSettings();
      this.emit('state', { reason: 'cache' });
    }

    const health = await api.health();
    if (health) {
      let auth = null;
      if (telegram.initData) {
        try { auth = await api.authTelegram(telegram.initData); } catch (err) {
          console.warn('[auth telegram]', err.message);
        }
      }
      if (!auth && health.guest !== false) {
        try {
          const name = telegram.user?.first_name || 'Comandante';
          auth = await api.authGuest(this.deviceId, name);
        } catch (err) {
          console.warn('[auth guest]', err.message);
        }
      }

      if (auth?.token) {
        api.setToken(auth.token);
        let serverState = normalizeState(auth.state);
        this.mode = 'online';

        // Reenvia ações feitas enquanto offline (deduplicadas por clientId)
        const queued = this.loadQueue();
        if (queued.length) {
          try {
            const res = await api.actions(queued);
            if (res?.state) {
              serverState = normalizeState(res.state);
              this.queue = [];
              this.saveQueue();
            }
          } catch (err) {
            console.warn('[sync boot]', err.message);
            this.mode = 'offline';
            this.queue = queued;
            if (!this.state) this.state = normalizeState(auth.state);
          }
        }

        if (this.mode === 'online') {
          this.state = serverState;
          this.applyLocalSettings();
        }
      }
    }

    if (!this.state) {
      this.state = createState({
        id: `local_${this.deviceId}`,
        name: telegram.user?.first_name || 'Comandante',
        isGuest: true,
      });
      this.mode = 'local';
    }

    tick(this.state);
    this.ready = true;
    this.revision += 1;
    this.saveNow();
    this.emit('mode', { mode: this.mode });
    this.emit('state', { reason: 'boot' });
    this.startLoops();
  }

  /* -------------------------------- Ações --------------------------------- */
  async dispatch(action) {
    if (!this.state) return { ok: false, error: 'Jogo ainda carregando.' };
    if (!action.clientId) action.clientId = uid('act');

    if (this.mode === 'online' && navigator.onLine) {
      this.busy += 1;
      try {
        const res = await api.action(action);
        if (res?.state) {
          const settings = this.state.settings;
          this.state = normalizeState(res.state);
          this.state.settings = settings;
          tick(this.state);
          this.revision += 1;
          this.queue = [];
          this.save();
          this.emit('state', {
            reason: 'action', events: res.events || [], action, error: res.error || null,
          });
          if (res.error) { this.emit('error', { message: res.error }); return { ok: false, error: res.error, events: [] }; }
          return { ok: true, state: this.state, events: res.events || [] };
        }
        throw new Error('Resposta inválida do servidor');
      } catch (err) {
        console.warn('[dispatch] caindo para modo offline:', err.message);
        this.mode = 'offline';
        this.emit('mode', { mode: this.mode });
      } finally {
        this.busy -= 1;
      }
    }

    const result = applyAction(this.state, action, Date.now());
    if (result.ok) {
      this.state = result.state;
      tick(this.state);
      this.revision += 1;
      this.queue.push(action);
      this.saveQueue();
      this.save();
      this.emit('state', { reason: 'action', events: result.events, action });
      if (this.mode === 'offline') this.scheduleSync();
      return { ok: true, state: this.state, events: result.events };
    }
    this.emit('error', { message: result.error });
    return { ok: false, error: result.error, events: [] };
  }

  /* ------------------------------- Sincronia ------------------------------ */
  scheduleSync(delay = 4000) {
    if (this.mode !== 'offline') return;
    if (this._syncTimer) return;
    this._syncTimer = setTimeout(() => {
      this._syncTimer = null;
      this.sync();
    }, delay);
  }

  async sync() {
    if (this.mode !== 'offline' || !navigator.onLine || this.busy > 0) {
      if (this.mode === 'offline') this.scheduleSync(8000);
      return;
    }
    try {
      let res;
      if (this.queue.length) res = await api.actions(this.queue);
      else res = await api.getState();
      if (res?.state) {
        const settings = this.state?.settings;
        this.state = normalizeState(res.state);
        if (settings) this.state.settings = settings;
        tick(this.state);
        this.queue = [];
        this.saveQueue();
        this.mode = 'online';
        this.revision += 1;
        this.saveNow();
        this.emit('mode', { mode: this.mode });
        this.emit('state', { reason: 'sync' });
      }
    } catch (err) {
      this.scheduleSync(12000);
    }
  }

  async refresh() {
    if (this.mode !== 'online' || this.busy > 0 || this.queue.length || document.hidden) return;
    try {
      const res = await api.getState();
      if (res?.state && this.busy === 0) {
        const settings = this.state.settings;
        this.state = normalizeState(res.state);
        this.state.settings = settings;
        tick(this.state);
        this.revision += 1;
        this.save();
        this.emit('state', { reason: 'refresh' });
      }
    } catch { /* silencioso */ }
  }

  /* -------------------------------- Loops --------------------------------- */
  startLoops() {
    if (this._loop) return;
    this._lastTick = Date.now();
    this._loop = setInterval(() => this.loopSecond(), 1000);
    this._refreshTimer = setInterval(() => this.refresh(), 45000);

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.saveNow();
        this.saveQueue();
      } else {
        this.loopSecond(true);
        if (this.mode === 'online') this.refresh();
        else this.scheduleSync(600);
        this.emit('tick', { now: Date.now(), visible: true });
      }
    });
    window.addEventListener('online', () => {
      if (this.mode === 'offline') this.scheduleSync(400);
    });
    window.addEventListener('offline', () => {
      if (this.mode === 'online') {
        this.mode = 'offline';
        this.emit('mode', { mode: this.mode });
      }
    });
  }

  loopSecond(force = false) {
    if (!this.state || document.hidden) return;
    const now = Date.now();
    if (force || now - this._lastTick >= 4000) {
      this._lastTick = now;
      const beforeE = this.state.player.energy;
      const beforeW = this.state.player.water;
      const events = tick(this.state, now);
      if (events.some((e) => e.type === 'dailyReset')) {
        this.revision += 1;
        this.emit('state', { reason: 'dailyReset', events });
      }
      if (this.state.player.energy !== beforeE || this.state.player.water !== beforeW) this.save();
    }
    this.emit('tick', { now });
  }

  /* ------------------------------- Ajustes -------------------------------- */
  updateSettings(partial) {
    if (!this.state) return;
    this.state.settings = { ...this.state.settings, ...partial };
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.state.settings)); } catch { /* ignore */ }
    this.save();
    this.emit('tick', { now: Date.now() });
  }

  /* ------------------------- Reinício (modo local) ------------------------ */
  resetLocal() {
    if (this.mode === 'online') return false;
    const settings = this.state?.settings;
    this.state = createState({
      id: `local_${this.deviceId}`,
      name: telegram.user?.first_name || 'Comandante',
      isGuest: true,
    });
    if (settings) this.state.settings = settings;
    this.queue = [];
    this.saveQueue();
    this.revision += 1;
    this.saveNow();
    this.emit('state', { reason: 'reset' });
    return true;
  }
}

export const store = new Store();
