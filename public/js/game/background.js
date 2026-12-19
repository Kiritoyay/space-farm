/* Fundo espacial animado: campo de estrelas com cintilação, estrelas
   cadentes ocasionais e poeira estelar. Leve e adaptativo ao dispositivo. */

import { isLowEndDevice, prefersReducedMotion } from '../core/utils.js';

export class SpaceBackground {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true });
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.stars = [];
    this.meteors = [];
    this.last = 0;
    this.nextMeteor = 0;
    this.raf = 0;
    this.paused = false;
    this.low = isLowEndDevice();
    this.reduced = prefersReducedMotion();
    this.running = false;
    this._onResize = () => this.resize();
    this._onVisibility = () => {
      this.paused = document.hidden;
      if (!this.paused && !this.running) this.start();
    };
  }

  init() {
    this.resize();
    window.addEventListener('resize', this._onResize, { passive: true });
    document.addEventListener('visibilitychange', this._onVisibility);
    if (this.reduced) {
      this.draw(0);
    } else {
      this.start();
    }
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.low ? 1.25 : 2);
    this.w = w;
    this.h = h;
    this.canvas.width = Math.floor(w * this.dpr);
    this.canvas.height = Math.floor(h * this.dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.buildStars();
    if (this.reduced) this.draw(0);
  }

  buildStars() {
    const area = this.w * this.h;
    const base = Math.round(area / 5200);
    const count = Math.max(45, Math.min(this.low ? 80 : 190, base));
    const tints = ['255,255,255', '206,224,255', '255,236,200', '214,196,255', '186,242,255'];
    this.stars = [];
    for (let i = 0; i < count; i += 1) {
      const big = Math.random() < 0.08;
      this.stars.push({
        x: Math.random() * this.w,
        y: Math.random() * this.h,
        r: big ? 1.5 + Math.random() * 1.1 : 0.35 + Math.random() * 1.05,
        phase: Math.random() * Math.PI * 2,
        speed: 0.35 + Math.random() * 1.3,
        base: 0.35 + Math.random() * 0.45,
        tint: tints[Math.floor(Math.random() * tints.length)],
        big,
        drift: 0.004 + Math.random() * 0.012,
      });
    }
  }

  spawnMeteor() {
    const fromLeft = Math.random() < 0.5;
    const startX = fromLeft ? -60 : this.w * (0.3 + Math.random() * 0.7);
    const startY = this.h * (0.02 + Math.random() * 0.4);
    const angle = fromLeft ? 0.35 + Math.random() * 0.25 : Math.PI - (0.35 + Math.random() * 0.25);
    const speed = 620 + Math.random() * 420;
    this.meteors.push({
      x: startX, y: startY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * 0.62,
      life: 0, max: 1.25 + Math.random() * 0.5,
      len: 120 + Math.random() * 110,
      hue: Math.random() < 0.5 ? '160,220,255' : '255,232,190',
    });
  }

  start() {
    if (this.running || this.reduced) return;
    this.running = true;
    this.last = performance.now();
    if (!this.nextMeteor) this.nextMeteor = this.last + 3200 + Math.random() * 3500;
    const loop = (t) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      if (this.paused) return;
      this.draw(t);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  /* Liga/desliga as animações do fundo (configuração "Reduzir animações") */
  setReduced(flag) {
    const on = !!flag;
    if (this.reduced === on) {
      if (!on && !this.running) { this.paused = document.hidden; this.start(); }
      return;
    }
    this.reduced = on;
    if (on) {
      this.stop();
      this.paused = true;
      this.draw(0);
    } else {
      this.paused = document.hidden;
      this.start();
    }
  }

  draw(t) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.w, this.h);
    const time = t / 1000;

    for (const s of this.stars) {
      // deriva diagonal lentíssima
      const x = (s.x + time * s.drift * 60 * (Math.cos(s.phase) * 0.2 + 0.5)) % (this.w + 20);
      const y = (s.y + time * s.drift * 30) % (this.h + 20);
      const tw = this.reduced ? 0.8 : 0.55 + 0.45 * Math.sin(time * s.speed + s.phase);
      const alpha = s.base * tw + 0.08;
      ctx.beginPath();
      ctx.fillStyle = `rgba(${s.tint},${alpha.toFixed(3)})`;
      ctx.arc(x, y, s.r, 0, Math.PI * 2);
      ctx.fill();
      if (s.big) {
        const len = s.r * (3.2 + Math.sin(time * s.speed + s.phase) * 1.2);
        ctx.strokeStyle = `rgba(${s.tint},${(alpha * 0.45).toFixed(3)})`;
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(x - len, y); ctx.lineTo(x + len, y);
        ctx.moveTo(x, y - len); ctx.lineTo(x, y + len);
        ctx.stroke();
      }
    }

    // meteoros
    if (!this.reduced) {
      if (t > this.nextMeteor && this.meteors.length < 2) {
        this.spawnMeteor();
        this.nextMeteor = t + 4200 + Math.random() * 5200;
      }
      const dt = Math.min(0.05, (t - this.last) / 1000 || 0.016);
      this.last = t;
      for (let i = this.meteors.length - 1; i >= 0; i -= 1) {
        const m = this.meteors[i];
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        m.life += dt;
        const k = m.life / m.max;
        if (k >= 1 || m.x > this.w + 200 || m.y > this.h + 100) {
          this.meteors.splice(i, 1);
          continue;
        }
        const fade = Math.sin(Math.min(1, k) * Math.PI);
        const nx = m.vx / Math.hypot(m.vx, m.vy);
        const ny = m.vy / Math.hypot(m.vx, m.vy);
        const tailX = m.x - nx * m.len;
        const tailY = m.y - ny * m.len;
        const grad = ctx.createLinearGradient(m.x, m.y, tailX, tailY);
        grad.addColorStop(0, `rgba(${m.hue},${(0.95 * fade).toFixed(3)})`);
        grad.addColorStop(0.35, `rgba(${m.hue},${(0.4 * fade).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${m.hue},0)`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2.1;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(m.x, m.y);
        ctx.lineTo(tailX, tailY);
        ctx.stroke();
        ctx.beginPath();
        ctx.fillStyle = `rgba(255,255,255,${(0.9 * fade).toFixed(3)})`;
        ctx.arc(m.x, m.y, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  destroy() {
    this.stop();
    window.removeEventListener('resize', this._onResize);
    document.removeEventListener('visibilitychange', this._onVisibility);
  }
}
