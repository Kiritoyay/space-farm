/* Utilitários de UI compartilhados */

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function uid(prefix = 'a') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches || false;
}

export function isLowEndDevice() {
  const mem = navigator.deviceMemory || 8;
  const cores = navigator.hardwareConcurrency || 8;
  const saveData = navigator.connection?.saveData;
  return saveData || mem <= 3 || cores <= 4;
}

export function formatTimeShort(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h${String(m).padStart(2, '0')}`;
  if (m > 0) return `${m}:${String(s).padStart(2, '0')}`;
  return `${s}s`;
}

export function formatNumber(n) {
  const num = Math.round(Number(n) || 0);
  const abs = Math.abs(num);
  if (abs >= 1e9) return `${(num / 1e9).toFixed(1).replace('.', ',')}B`;
  if (abs >= 1e6) return `${(num / 1e6).toFixed(1).replace('.', ',')}M`;
  if (abs >= 1e4) return `${(num / 1e3).toFixed(1).replace('.', ',')}k`;
  return num.toLocaleString('pt-BR');
}

export function formatDuration(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

export function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

/* ------------------------------- Ícones --------------------------------- */
const I = {
  coin: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v9M9.5 9.5h4.2a2 2 0 0 1 0 4H10a2 2 0 0 0 0 4h4.5"/>',
  gem: '<path d="M12 2.5 3.5 9 12 21.5 20.5 9 12 2.5Z"/><path d="M3.5 9h17M12 2.5 9 9l3 12.5M12 2.5 15 9l-3 12.5"/>',
  bolt: '<path d="M13.5 2 4.5 13.5h6L10 22l9-11.5h-6L13.5 2Z"/>',
  droplet: '<path d="M12 2.8s6.4 7 6.4 11.4a6.4 6.4 0 0 1-12.8 0C5.6 9.8 12 2.8 12 2.8Z"/><path d="M9.2 14.6a3 3 0 0 0 2.4 3"/>',
  missions: '<path d="M9.5 6h11M9.5 12h11M9.5 18h11"/><path d="m3 6 1.6 1.6L7.5 4.8M3 12l1.6 1.6L7.5 10.8M3 18l1.6 1.6L7.5 16.8"/>',
  gift: '<rect x="3" y="8.5" width="18" height="12.5" rx="2.2"/><path d="M3 13h18M12 8.5V21"/><path d="M12 8.5S9.4 3 6.8 4.4 8 8.5 12 8.5Zm0 0S14.6 3 17.2 4.4 16 8.5 12 8.5Z"/>',
  star: '<path d="m12 2.8 2.8 5.7 6.3.9-4.6 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.4l6.3-.9L12 2.8Z"/>',
  users: '<circle cx="9" cy="8" r="3.4"/><path d="M2.5 20c0-3.5 2.9-5.9 6.5-5.9s6.5 2.4 6.5 5.9"/><path d="M16 5.2a3.4 3.4 0 0 1 0 6.6M18 14.3c2.3.7 3.8 2.8 3.8 5.7"/>',
  trophy: '<path d="M8 4h8v4.8a4 4 0 0 1-8 0V4Z"/><path d="M8 5.2H5v1.6a3.6 3.6 0 0 0 3.6 3.6M16 5.2h3v1.6a3.6 3.6 0 0 1-3.6 3.6"/><path d="M12 12.8V17M8.5 21h7M10 17h4v4h-4Z"/>',
  cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2.5 3.5h2.6l2.4 11.7h11L21 7H6"/>',
  upgrade: '<path d="M12 20V6M6.5 11.5 12 6l5.5 5.5"/><path d="M4 3.5h16"/>',
  chat: '<path d="M21 11.8a8.2 8.2 0 0 1-12 7.3L4 21l1.9-5A8.2 8.2 0 1 1 21 11.8Z"/><path d="M8.5 10.5h7M8.5 13.5h4.5"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.14.4.44.74.83.93H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.07Z"/>',
  home: '<path d="m3 11 9-8 9 8"/><path d="M5.5 9.8V20h13V9.8"/><path d="M10 20v-5.5h4V20"/>',
  tools: '<path d="M14.5 6.5a4.2 4.2 0 0 1 5-5l-2.4 2.4 2 2L21.5 3a4.2 4.2 0 0 1-5 5L7 17.5V21H3.5v-3.5L13 7l1.5-1.5Z"/>',
  gold: '<circle cx="12" cy="12" r="9"/><path d="M12 6.5v11M9 9h5a2.4 2.4 0 0 1 0 4.8h-4A2.4 2.4 0 0 0 10 18h5"/>',
  clipboard: '<rect x="5" y="4" width="14" height="17" rx="2.2"/><path d="M9 4V2.8h6V4M9 9.5h6M9 13.5h6M9 17.5h3.5"/>',
  store: '<path d="M3.5 9 5.5 3.5h13L20.5 9"/><path d="M4.5 9v11.5h15V9"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M9.5 20.5V15h5v5.5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3.2 3.5 3.2 14 0 18M12 3c-3.2 3.5-3.2 14 0 18"/>',
  sparkle: '<path d="M12 2.5 14 9l6.5 2L14 13l-2 6.5L10 13l-6.5-2L10 9l2-6.5Z"/><path d="M19 16.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m4.5 12.5 5 5 10-11"/>',
  lock: '<rect x="4.5" y="10" width="15" height="10.5" rx="2.2"/><path d="M8 10V7.5a4 4 0 0 1 8 0V10"/><path d="M12 14v3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.5l3.5 2"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  chevronLeft: '<path d="m14.5 5-7 7 7 7"/>',
  chevronRight: '<path d="m9.5 5 7 7-7 7"/>',
  arrowLeft: '<path d="M20 12H4M10 6l-6 6 6 6"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  volume: '<path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"/>',
  mute: '<path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4Z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  crystal: '<path d="m12 2 5.5 7-5.5 13L6.5 9 12 2Z"/><path d="M6.5 9h11M12 2v20"/>',
  alloy: '<path d="m12 2 8.5 5v10L12 22l-8.5-5V7L12 2Z"/><path d="m3.5 7 8.5 5 8.5-5M12 12v10"/>',
  leaf: '<path d="M20.5 3.5C11 3.5 4 8 4 15a5 5 0 0 0 5 5c7 0 11.5-7 11.5-16.5Z"/><path d="M4.5 20.5C7 15 11 10 17 7"/>',
  seed: '<path d="M12 21V11"/><path d="M12 12C12 7 8 4 3.5 4 3.5 9 7 12 12 12Z"/><path d="M12 15c0-4 3-7 8-7 0 4-3 7-8 7Z"/>',
  basket: '<path d="M3.5 9.5h17l-2 10h-13l-2-10Z"/><path d="m8 9.5 3-6M16 9.5l-3-6M9.5 13v3M14.5 13v3"/>',
  can: '<path d="M4 9h11v11H4z"/><path d="M15 11h3.5a2 2 0 0 1 0 4H15"/><path d="M7 9V6.5A2.5 2.5 0 0 1 9.5 4h3A2.5 2.5 0 0 1 15 6.5V9"/><path d="M19 15v3"/>',
  drone: '<rect x="8" y="9" width="8" height="7" rx="2"/><path d="M4 5.5 8 9M20 5.5 16 9M4 18.5 8 15M20 18.5 16 15"/><circle cx="4" cy="4.5" r="2"/><circle cx="20" cy="4.5" r="2"/><circle cx="4" cy="19.5" r="2"/><circle cx="20" cy="19.5" r="2"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 6.2"/><path d="M20 4v7h-7"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 21c0-4 3.4-7 7.5-7s7.5 3 7.5 7"/>',
  crown: '<path d="m3 7 4.5 4L12 4l4.5 7L21 7l-2 11H5L3 7Z"/><path d="M6 21h12"/>',
  play: '<path d="M7 4.5 20 12 7 19.5v-15Z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  alert: '<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v5M12 17v.5"/>',
  send: '<path d="M21.5 2.5 10.5 13.5M21.5 2.5 14.5 21l-4-7.5-7.5-4 18.5-7Z"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
  edit: '<path d="M16.5 3.5a2.4 2.4 0 0 1 3.4 3.4L8 18.8 3 20l1.2-5L16.5 3.5Z"/><path d="m14 6 4 4"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 14h9l1-14"/><path d="M10 11v6M14 11v6"/>',
  flame: '<path d="M12 2.5c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2.5-5 .5 2 1.5 2.5 2.5 3 0-3 0-5.5 0-8Z"/>',
  snow: '<path d="M12 2v20M3.5 7l17 10M20.5 7l-17 10"/><path d="m9 4 3 3 3-3M9 20l3-3 3 3M3 10l4 .8.8-4M21 14l-4-.8-.8 4M3 14l4-.8.8 4M21 10l-4 .8-.8-4"/>',
  moon: '<path d="M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5Z"/>',
  rocket: '<path d="M12 2.5c3.5 2 5.5 5.5 5.5 9.5 0 2-.7 4-2 5.5l-3.5 4-3.5-4a8.5 8.5 0 0 1-2-5.5c0-4 2-7.5 5.5-9.5Z"/><circle cx="12" cy="10" r="2"/><path d="M8 17c-2 1-3 2.5-3.5 4.5 2-.5 3.5-1.5 4.5-3.5M16 17c2 1 3 2.5 3.5 4.5-2-.5-3.5-1.5-4.5-3.5"/>',
  heart: '<path d="M12 20.5S3.5 15 3.5 9.2A4.7 4.7 0 0 1 12 6a4.7 4.7 0 0 1 8.5 3.2C20.5 15 12 20.5 12 20.5Z"/>',
  wave: '<path d="M2.5 9c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 4 2M2.5 14c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 4 2M2.5 19c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 4 2"/>',
  flask: '<path d="M9 3h6M10 3v6L4.5 19a2 2 0 0 0 1.7 3h11.6a2 2 0 0 0 1.7-3L14 9V3"/><path d="M7.5 15h9"/>',
  sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M5 5l1.8 1.8M17.2 17.2 19 19M19 5l-1.8 1.8M6.8 17.2 5 19"/>',
  bot: '<rect x="4" y="7" width="16" height="12" rx="3"/><path d="M12 7V4M9 4h6"/><circle cx="9" cy="12.5" r="1"/><circle cx="15" cy="12.5" r="1"/><path d="M9 16h6M2 11v4M22 11v4"/>',
  satellite: '<path d="m8 8 8 8M5 5l3 3M16 16l3 3"/><rect x="8.5" y="8.5" width="7" height="7" rx="1.5" transform="rotate(45 12 12)"/><path d="M3 9.5 1.5 8M20.5 15l1.5 1.5M3 3l2 2M19 19l2 2"/>',
  fountain: '<path d="M12 3v6M8.5 6.5 12 3l3.5 3.5"/><path d="M6 21h12l-1.5-6h-9L6 21Z"/><path d="M4 14c2.5-1 3.5-4 8-4s5.5 3 8 4"/>',
  balloon: '<path d="M12 3a6 6 0 0 1 6 6c0 4-6 9-6 9s-6-5-6-9a6 6 0 0 1 6-6Z"/><path d="M10 18l2 3 2-3"/>',
  beacon: '<path d="M12 2v4M7 21h10l-1-12H8L7 21Z"/><path d="M5 8l2 2M19 8l-2 2M9 21v-4h6v4"/>',
  tree: '<path d="M12 21v-7"/><path d="M12 3 6 12h4l-2 4h8l-2-4h4L12 3Z"/>',
  ice: '<path d="M12 2v20M4 7l16 10M20 7 4 17"/>',
  rock: '<path d="m4 16 3-8 6-4 7 5 2 9-9 4-9-6Z"/><path d="m7 8 5 4 8-3M12 12v9"/>',
  meteor: '<path d="M14 10a5 5 0 1 1-7 7 5 5 0 0 1 7-7Z"/><path d="M14 10 21 3M16 12l5 1M11 8l1-5"/>',
  wifi: '<path d="M3 9a14 14 0 0 1 18 0M6 12.5a9.5 9.5 0 0 1 12 0M9 16a5 5 0 0 1 6 0"/><circle cx="12" cy="19" r="1"/>',
  wifiOff: '<path d="M3 9a14 14 0 0 1 5-3M16 6.5A14 14 0 0 1 21 9M6 12.5a9.5 9.5 0 0 1 4-2.2M15 10.8a9.5 9.5 0 0 1 3 1.7M9 16a5 5 0 0 1 6 0"/><circle cx="12" cy="19" r="1"/><path d="m3 3 18 18"/>',
};

export function icon(name, cls = '') {
  const body = I[name] || I.sparkle;
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function iconFill(name, cls = '') {
  const body = I[name] || I.sparkle;
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/* Efeito de ripple em botões */
export function attachRipple(e) {
  const target = e.currentTarget;
  if (!target || !target.classList) return;
  const rect = target.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height) * 1.2;
  const span = document.createElement('span');
  span.className = 'ripple';
  span.style.width = span.style.height = `${size}px`;
  span.style.left = `${e.clientX - rect.left - size / 2}px`;
  span.style.top = `${e.clientY - rect.top - size / 2}px`;
  target.appendChild(span);
  setTimeout(() => span.remove(), 650);
}

export function shareOrCopy(text, url) {
  const full = url ? `${text}\n${url}` : text;
  if (navigator.share) {
    navigator.share({ title: 'Space Farm', text, url }).catch(() => {});
    return;
  }
  navigator.clipboard?.writeText(full).then(() => {
    window.dispatchEvent(new CustomEvent('sf:toast', { detail: 'Link copiado! 🚀' }));
  }).catch(() => {});
}
