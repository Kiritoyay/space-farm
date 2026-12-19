/* Fundo espacial animado sobre a nebulosa vermelha pixel art:
   estrelas cintilando, brasas pixel caindo devagar, meteoros e
   pedrinhas de fogo caindo do céu em diagonal. Leve pro celular:
   poucos elementos, sem imagem extra, pausa com a aba escondida
   e respeita "reduzir animações". */

import { isLowEndDevice, prefersReducedMotion } from '../core/utils.js';

export class SpaceBackground {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true });
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.stars = [];
    this.embers = [];
    this.meteors = [];
    this.fallers = [];
    this.last = 0;
    this.nextMeteor = 0;
    this.nextFaller = 0;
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
    this.ctx.imageSmoothingEnabled = false;
    this.buildStars();
    this.buildEmbers();
    if (this.reduced) this.draw(0);
  }

  buildStars() {
    const area = this.w * this.h;
    const base = Math.round(area / 5200);
    const count = Math.max(45, Math.min(this.low ? 80 : 190, base));
    const tints = ['255,255,255', '255,236,200', '255,205,160', '255,170,150', '255,220,190'];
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

  /* Brasinhas pixel caindo devagar, balançando de leve */
  buildEmbers() {
    const count = this.low ? 22 : Math.max(26, Math.min(54, Math.round(this.w / 9)));
    const colors = ['255,120,60', '255,170,70', '255,90,50', '255,210,110', '255,140,90'];
    this.embers = [];
    for (let i = 0; i < count; i += 1) {
      this.embers.push({
        x: Math.random() * this.w,
        y: Math.random() * this.h,
        size: Math.random() < 0.25 ? 3 : 2,
        vy: 14 + Math.random() * 30,
        sway: 6 + Math.random() * 16,
        phase: Math.random() * Math.PI * 2,
        speed: 0.5 + Math.random() * 1.1,
        alpha: 0.35 + Math.random() * 0.55,
        color: colors[Math.floor(Math.random() * colors.length)],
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
      hue: Math.random() < 0.5 ? '255,190,120' : '255,232,190',
    });
  }

  /* Pedrinha de fogo pixel caindo do céu, com rastro */
  spawnFaller() {
    const dir = Math.random() < 0.72 ? -1 : 1; // maioria cai pra esquerda, igual ao asteroide da imagem
    const speed = 130 + Math.random() * 150;
    this.fallers.push({
      x: this.w * (0.15 + Math.random() * 0.95),
      y: -30 - Math.random() * 60,
      vx: dir * speed * (0.35 + Math.random() * 0.3),
      vy: speed,
      size: 5 + Math.random() * 7,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 2.4,
      seed: Math.random() * 1000,
    });
  }

  start() {
    if (this.running || this.reduced) return;
    this.running = true;
    this.last = performance.now();
    if (!this.nextMeteor) this.nextMeteor = this.last + 900 + Math.random() * 1600;
    if (!this.nextFaller) this.nextFaller = this.last + 500 + Math.random() * 900;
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
    const dt = this.reduced ? 0 : Math.min(0.05, (t - this.last) / 1000 || 0.016);
    if (!this.reduced) this.last = t;

    /* Estrelas cintilando */
    for (const s of this.stars) {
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

    if (this.reduced) return;

    /* Brasinhas caindo */
    for (const e of this.embers) {
      e.y += e.vy * dt;
      if (e.y > this.h + 6) { e.y = -6; e.x = Math.random() * this.w; }
      const x = e.x + Math.sin(time * e.speed + e.phase) * e.sway * 0.35;
      const flicker = 0.65 + 0.35 * Math.sin(time * 3.2 * e.speed + e.phase * 2);
      ctx.fillStyle = `rgba(${e.color},${(e.alpha * flicker).toFixed(3)})`;
      ctx.fillRect(Math.round(x), Math.round(e.y), e.size, e.size);
    }

    /* Pedrinhas de fogo caindo do céu */
    if (t > this.nextFaller && this.fallers.length < (this.low ? 3 : 5)) {
      this.spawnFaller();
      this.nextFaller = t + 1100 + Math.random() * 1700;
    }
    for (let i = this.fallers.length - 1; i >= 0; i -= 1) {
      const f = this.fallers[i];
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.rot += f.vr * dt;
      if (f.y > this.h + 50 || f.x < -70 || f.x > this.w + 70) {
        this.fallers.splice(i, 1);
        continue;
      }
      const sp = Math.hypot(f.vx, f.vy) || 1;
      const nx = f.vx / sp;
      const ny = f.vy / sp;
      const tail = f.size * 7;
      const grad = ctx.createLinearGradient(f.x, f.y, f.x - nx * tail, f.y - ny * tail);
      grad.addColorStop(0, 'rgba(255,190,110,0.85)');
      grad.addColorStop(0.4, 'rgba(255,110,50,0.38)');
      grad.addColorStop(1, 'rgba(255,80,40,0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = Math.max(2, f.size * 0.55);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(f.x, f.y);
      ctx.lineTo(f.x - nx * tail, f.y - ny * tail);
      ctx.stroke();
      /* corpo pixel da pedrinha: quadradinhos marrons/dourados girando */
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.rot);
      const s = f.size;
      const cells = [
        [-0.5, -0.5, '#8a5a2b'], [0, -0.5, '#c98a3d'], [0.5, -0.5, '#6e451f'],
        [-0.5, 0, '#a87434'], [0, 0, '#e8b25e'], [0.5, 0, '#8a5a2b'],
        [-0.5, 0.5, '#5e3a1a'], [0, 0.5, '#b57f36'], [0.5, 0.5, '#7c5226'],
      ];
      for (const [cx, cy, color] of cells) {
        ctx.fillStyle = color;
        ctx.fillRect(Math.round(cx * s), Math.round(cy * s), Math.ceil(s / 2), Math.ceil(s / 2));
      }
      ctx.fillStyle = 'rgba(255,220,150,0.95)';
      ctx.fillRect(-1, -1, 3, 3);
      ctx.restore();
    }

    /* Meteoros rápidos */
    if (t > this.nextMeteor && this.meteors.length < 3) {
      this.spawnMeteor();
      this.nextMeteor = t + 2000 + Math.random() * 3200;
    }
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

  destroy() {
    this.stop();
    window.removeEventListener('resize', this._onResize);
    document.removeEventListener('visibilitychange', this._onVisibility);
  }
}
