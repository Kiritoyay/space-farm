/* Sistema de partículas e efeitos visuais em DOM + Web Animations API.
   Moedas voando, folhas, brilhos, confetes, anéis de energia e textos flutuantes. */

import { prefersReducedMotion } from '../core/utils.js';

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

class FX {
  constructor() {
    this.root = null;
    this.reduced = prefersReducedMotion();
  }

  init() {
    this.root = document.getElementById('fx-root');
  }

  _span(cls, style = {}) {
    const el = document.createElement('span');
    el.className = cls;
    Object.assign(el.style, style);
    this.root.appendChild(el);
    return el;
  }

  _cleanup(el, ms) {
    setTimeout(() => el.remove(), ms);
  }

  center(el) {
    if (!el) return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  /* Explosão genérica de partículas */
  burst(x, y, {
    count = 14, colors = ['#ffd166', '#8b6cff', '#5ee6ff'], size = 8,
    spread = 90, gravity = 260, duration = 950, shape = 'circle',
  } = {}) {
    if (!this.root) return;
    const n = this.reduced ? Math.ceil(count / 3) : count;
    for (let i = 0; i < n; i += 1) {
      const s = size * rand(0.55, 1.35);
      const color = pick(colors);
      const isStar = shape === 'star' || (shape === 'mix' && Math.random() < 0.4);
      const el = this._span(`fx-particle ${isStar ? 'fx-star' : ''}`, {
        left: `${x - s / 2}px`, top: `${y - s / 2}px`,
        width: `${s}px`, height: `${s}px`,
        background: shape === 'leaf' ? color : isStar ? color : color,
        borderRadius: isStar ? '0' : shape === 'leaf' ? '60% 0 60% 0' : '50%',
        clipPath: isStar ? 'polygon(50% 0,62% 38%,100% 50%,62% 62%,50% 100%,38% 62%,0 50%,38% 38%)' : 'none',
        boxShadow: `0 0 ${s}px ${color}`,
      });
      const angle = rand(0, Math.PI * 2);
      const dist = rand(spread * 0.35, spread);
      const dx = Math.cos(angle) * dist;
      const dy = Math.sin(angle) * dist - rand(10, 40);
      const dur = duration * rand(0.75, 1.15);
      el.animate([
        { transform: 'translate(0,0) scale(.3) rotate(0deg)', opacity: 1 },
        { transform: `translate(${dx * 0.6}px, ${dy}px) scale(1.1) rotate(${rand(-120, 120)}deg)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${dx}px, ${dy + gravity}px) scale(.4) rotate(${rand(-260, 260)}deg)`, opacity: 0 },
      ], { duration: dur, easing: 'cubic-bezier(.16,.68,.35,1)', fill: 'forwards' });
      this._cleanup(el, dur + 60);
    }
  }

  ring(x, y, color = '#9d8cff', r = 60, duration = 700) {
    if (!this.root) return;
    const el = this._span('fx-ring', {
      left: `${x}px`, top: `${y}px`, width: `${r}px`, height: `${r}px`,
      borderColor: color, boxShadow: `0 0 24px ${color}, inset 0 0 14px ${color}`,
    });
    el.animate([
      { transform: 'translate(-50%,-50%) scale(.25)', opacity: 0.95 },
      { transform: 'translate(-50%,-50%) scale(1)', opacity: 0 },
    ], { duration: this.reduced ? 400 : duration, easing: 'cubic-bezier(.2,.7,.3,1)' });
    this._cleanup(el, duration + 50);
  }

  glow(x, y, color = '#ffe9a8', r = 120, duration = 800) {
    if (!this.root) return;
    const el = this._span('fx-glow', {
      left: `${x}px`, top: `${y}px`, width: `${r}px`, height: `${r}px`,
      background: `radial-gradient(circle, ${color} 0%, transparent 68%)`,
    });
    el.animate([
      { transform: 'translate(-50%,-50%) scale(.3)', opacity: 0.9 },
      { transform: 'translate(-50%,-50%) scale(1.15)', opacity: 0 },
    ], { duration, easing: 'ease-out' });
    this._cleanup(el, duration + 50);
  }

  floatText(x, y, text, color = '#ffe9a8', size = 20, duration = 1100) {
    if (!this.root) return;
    const el = this._span('fx-text', {
      left: `${x}px`, top: `${y}px`, color, fontSize: `${size}px`,
      textShadow: `0 2px 0 rgba(8,4,28,.9), 0 0 16px ${color}`,
    });
    el.textContent = text;
    el.animate([
      { transform: 'translate(-50%,-50%) scale(.5)', opacity: 0 },
      { transform: 'translate(-50%,-72%) scale(1.12)', opacity: 1, offset: 0.18 },
      { transform: 'translate(-50%,-130%) scale(1)', opacity: 1, offset: 0.7 },
      { transform: 'translate(-50%,-175%) scale(.9)', opacity: 0 },
    ], { duration, easing: 'cubic-bezier(.2,.8,.3,1)' });
    this._cleanup(el, duration + 60);
  }

  /* Colheita: folhas/brilhos + anel + texto de moedas */
  harvest(rect, colors = ['#7cf2b0', '#ffd166', '#ffffff'], label = null) {
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height * 0.35;
    this.ring(x, y, colors[0] || '#ffd166', 110, 640);
    this.burst(x, y, { count: 18, colors, size: 9, spread: 96, gravity: 220, shape: 'mix' });
    this.burst(x, y + 16, { count: 8, colors: ['#b992ff', '#8b6cff'], size: 7, spread: 60, gravity: 180, shape: 'leaf' });
    this.glow(x, y, colors[1] || '#ffe9a8', 150, 700);
    if (label) this.floatText(x, y - 18, label, '#ffe9a8', 22);
  }

  /* Plantio: terra saltando + brotinho brilhando */
  plant(rect) {
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    this.burst(x, y, { count: 12, colors: ['#8a5a3b', '#5b3a27', '#c99a6b'], size: 7, spread: 46, gravity: 130, duration: 620 });
    this.ring(x, y, '#7cf2b0', 66, 520);
    this.burst(x, y - 8, { count: 8, colors: ['#7cf2b0', '#b9ffe0', '#ffffff'], size: 8, spread: 52, gravity: 40, shape: 'star', duration: 800 });
  }

  water(rect) {
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height * 0.2;
    for (let i = 0; i < 7; i += 1) {
      const el = this._span('fx-drop', {
        left: `${x + rand(-26, 26)}px`, top: `${y - rand(30, 60)}px`,
        width: '8px', height: '11px',
        background: 'linear-gradient(180deg,#bff4ff,#4fc8ff)',
      });
      const dur = rand(520, 780);
      el.animate([
        { transform: 'translate(-50%,0) scale(.6)', opacity: 0 },
        { transform: `translate(-50%, ${rand(40, 70)}px) scale(1)`, opacity: 1, offset: 0.6 },
        { transform: `translate(-50%, ${rand(90, 120)}px) scale(1.2,.5)`, opacity: 0 },
      ], { duration: dur, delay: i * 45, easing: 'ease-in', fill: 'both' });
      this._cleanup(el, dur + i * 45 + 60);
    }
    this.ring(x, y + 24, '#6fd6ff', 70, 600);
  }

  /* Moedas voando de um ponto até um elemento alvo (contador) */
  coins(fromRect, toEl, count = 6, { color = '#ffd166', duration = 780, delayStep = 55 } = {}) {
    if (!this.root) return;
    const sx = fromRect.left + fromRect.width / 2;
    const sy = fromRect.top + fromRect.height / 2;
    const t = this.center(toEl);
    const n = this.reduced ? Math.min(3, count) : count;
    for (let i = 0; i < n; i += 1) {
      const size = rand(15, 21);
      const el = this._span('fx-coin', {
        left: `${sx - size / 2}px`, top: `${sy - size / 2}px`, width: `${size}px`, height: `${size}px`,
        background: `radial-gradient(circle at 35% 30%, #fff7cf, ${color} 55%, #c98a1a)`,
        boxShadow: `0 0 12px ${color}`,
      });
      el.innerHTML = '<span style="font-weight:900;font-size:11px;color:#8a5a1a;display:grid;place-items:center;width:100%;height:100%">$</span>';
      const ox = rand(-34, 34);
      const oy = rand(-40, -10);
      const mx = (sx + t.x) / 2 + rand(-60, 60);
      const my = Math.min(sy, t.y) - rand(60, 140);
      const dur = duration * rand(0.85, 1.15);
      const delay = i * delayStep;
      el.animate([
        { transform: 'translate(0,0) scale(.3)', opacity: 0 },
        { transform: `translate(${ox}px, ${oy}px) scale(1.1)`, opacity: 1, offset: 0.16 },
        { transform: `translate(${mx - sx}px, ${my - sy}px) scale(.95)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${t.x - sx}px, ${t.y - sy}px) scale(.35)`, opacity: 0.9 },
      ], { duration: dur, delay, easing: 'cubic-bezier(.3,.1,.4,1)', fill: 'both' });
      this._cleanup(el, dur + delay + 80);
    }
    if (toEl) {
      setTimeout(() => {
        toEl.classList.remove('bump');
        void toEl.offsetWidth;
        toEl.classList.add('bump');
      }, duration * 0.82);
    }
  }

  sparkle(x, y, colors = ['#ffffff', '#ffe9a8', '#c9a8ff'], count = 10, spread = 70) {
    this.burst(x, y, { count, colors, size: 10, spread, gravity: 10, shape: 'star', duration: 900 });
  }

  confetti(count = 36) {
    if (!this.root) return;
    const colors = ['#ffd166', '#8b6cff', '#5ee6ff', '#7cf2b0', '#ff8ad8', '#ffffff'];
    const n = this.reduced ? 8 : count;
    for (let i = 0; i < n; i += 1) {
      const w = rand(6, 11);
      const h = rand(8, 15);
      const el = this._span('fx-confetti', {
        left: `${rand(0, window.innerWidth)}px`, top: `-20px`, width: `${w}px`, height: `${h}px`,
        background: pick(colors), borderRadius: Math.random() < 0.4 ? '50%' : '2px',
      });
      const dur = rand(1900, 3200);
      el.animate([
        { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
        { transform: `translate(${rand(-120, 120)}px, ${window.innerHeight + 60}px) rotate(${rand(360, 900)}deg)`, opacity: 0.9 },
      ], { duration: dur, delay: rand(0, 380), easing: 'cubic-bezier(.25,.4,.6,1)', fill: 'both' });
      this._cleanup(el, dur + 500);
    }
  }

  levelUp(el) {
    const c = this.center(el);
    this.ring(c.x, c.y, '#ffd166', 180, 900);
    this.ring(c.x, c.y, '#8b6cff', 240, 1100);
    this.burst(c.x, c.y, { count: 30, colors: ['#ffd166', '#8b6cff', '#5ee6ff', '#ffffff'], size: 11, spread: 170, gravity: 180, shape: 'star', duration: 1300 });
    this.confetti(46);
  }
}

export const fx = new FX();
