/* Motor de áudio 100% sintetizado (sem arquivos externos).
   Sons suaves, música ambiente espacial e controles de volume separados. */

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.reverb = null;
    this.delay = null;
    this.noiseBuffer = null;
    this.musicTimer = null;
    this.windNode = null;
    this.musicVolume = 0.45;
    this.sfxVolume = 0.7;
    this.muted = false;
    this.unlocked = false;
    this.lastClickAt = 0;
    this.chordIndex = 0;
    this.nextChord = 0;
    this.nextArp = 0;
    this.arpStep = 0;
    this.hidden = false;
    this.supported = typeof window !== 'undefined'
      && !!(window.AudioContext || window.webkitAudioContext);
  }

  init() {
    if (!this.supported || this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    this.master.connect(ctx.destination);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicVolume;
    this.musicBus.connect(this.master);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.sfxVolume;
    this.sfxBus.connect(this.master);

    // reverb gerado proceduralmente
    const len = Math.floor(ctx.sampleRate * 2.6);
    const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch += 1) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < len; i += 1) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
      }
    }
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse;
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    this.reverb.connect(wet);
    wet.connect(this.musicBus);

    // eco para arpejos
    this.delay = ctx.createDelay(1);
    this.delay.delayTime.value = 0.32;
    const fb = ctx.createGain();
    fb.gain.value = 0.32;
    const delayWet = ctx.createGain();
    delayWet.gain.value = 0.35;
    this.delay.connect(fb);
    fb.connect(this.delay);
    this.delay.connect(delayWet);
    delayWet.connect(this.musicBus);

    // buffer de ruído reaproveitado
    const nLen = Math.floor(ctx.sampleRate * 1.2);
    const buffer = ctx.createBuffer(1, nLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < nLen; i += 1) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;
  }

  unlock() {
    this.init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    if (!this.unlocked) {
      this.unlocked = true;
      this.startMusic();
    }
  }

  applySettings(settings = {}) {
    if (typeof settings.music === 'number') this.musicVolume = settings.music;
    if (typeof settings.sfx === 'number') this.sfxVolume = settings.sfx;
    if (typeof settings.muted === 'boolean') this.muted = settings.muted;
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.08);
    this.musicBus.gain.setTargetAtTime(this.musicVolume, this.ctx.currentTime, 0.1);
    this.sfxBus.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.05);
    if (this.muted || this.musicVolume <= 0) this.stopMusic();
    else if (this.unlocked) this.startMusic();
  }

  setMusicVolume(v) {
    this.musicVolume = v;
    this.applySettings({ music: v });
  }

  setSfxVolume(v) {
    this.sfxVolume = v;
    this.applySettings({ sfx: v });
  }

  setMuted(v) {
    this.muted = v;
    this.applySettings({ muted: v });
  }

  onVisibility(hidden) {
    this.hidden = hidden;
    if (hidden) this.stopMusic();
    else if (this.unlocked && !this.muted && this.musicVolume > 0) this.startMusic();
  }

  /* ----------------------------- primitivas ---------------------------- */
  now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  tone({
    freq = 440, freq2 = null, dur = 0.2, type = 'sine', gain = 0.15,
    attack = 0.008, when = 0, bus = 'sfx', pan = 0,
  } = {}) {
    if (!this.ctx || this.muted) return;
    const t = this.now() + when;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t);
    if (freq2) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq2), t + dur);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    let node = g;
    if (pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      node = p;
    }
    osc.connect(g);
    node.connect(bus === 'music' ? this.musicBus : this.sfxBus);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  noise({
    dur = 0.2, gain = 0.15, type = 'lowpass', freq = 800, freq2 = null,
    q = 0.8, when = 0, bus = 'sfx',
  } = {}) {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const t = this.now() + when;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    if (freq2) filter.frequency.exponentialRampToValueAtTime(Math.max(40, freq2), t + dur);
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(bus === 'music' ? this.musicBus : this.sfxBus);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  /* -------------------------------- SFX -------------------------------- */
  play(name = 'click') {
    if (!this.supported) return;
    this.init();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    if (this.muted || this.sfxVolume <= 0) return;

    const now = performance.now();
    if (name === 'click' && now - this.lastClickAt < 35) return;
    this.lastClickAt = now;

    switch (name) {
      case 'click':
        this.tone({ freq: 660, freq2: 920, dur: 0.07, type: 'sine', gain: 0.10 });
        this.noise({ dur: 0.04, gain: 0.02, type: 'highpass', freq: 2400 });
        break;
      case 'tap':
        this.tone({ freq: 880, freq2: 1170, dur: 0.05, type: 'triangle', gain: 0.07 });
        break;
      case 'open':
        this.noise({ dur: 0.22, gain: 0.035, type: 'bandpass', freq: 600, freq2: 2200, q: 1.2 });
        this.tone({ freq: 440, freq2: 660, dur: 0.14, type: 'sine', gain: 0.07 });
        break;
      case 'close':
        this.noise({ dur: 0.18, gain: 0.03, type: 'bandpass', freq: 1800, freq2: 500, q: 1.2 });
        this.tone({ freq: 520, freq2: 320, dur: 0.12, type: 'sine', gain: 0.06 });
        break;
      case 'plant':
        this.noise({ dur: 0.24, gain: 0.13, type: 'lowpass', freq: 1100, freq2: 260, q: 0.9 });
        this.tone({ freq: 190, freq2: 95, dur: 0.26, type: 'sine', gain: 0.14 });
        this.tone({ freq: 620, freq2: 880, dur: 0.12, type: 'triangle', gain: 0.05, when: 0.12 });
        break;
      case 'water':
        this.noise({ dur: 0.4, gain: 0.07, type: 'highpass', freq: 900, q: 0.7 });
        [0, 0.08, 0.17, 0.27].forEach((w, i) => {
          this.tone({ freq: 420 + i * 130, freq2: 760 + i * 160, dur: 0.1, type: 'sine', gain: 0.06, when: w });
        });
        break;
      case 'harvest':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
          this.tone({ freq: f, dur: 0.34, type: 'triangle', gain: 0.10, when: i * 0.075 });
          this.tone({ freq: f * 2, dur: 0.2, type: 'sine', gain: 0.035, when: i * 0.075 + 0.01 });
        });
        this.noise({ dur: 0.3, gain: 0.03, type: 'highpass', freq: 3000, when: 0.05 });
        break;
      case 'coins':
        [1318.5, 1568, 2093].forEach((f, i) => {
          this.tone({ freq: f, dur: 0.16, type: 'sine', gain: 0.08, when: i * 0.055 });
        });
        break;
      case 'buy':
        this.tone({ freq: 880, freq2: 1320, dur: 0.12, type: 'triangle', gain: 0.09 });
        this.tone({ freq: 1760, dur: 0.22, type: 'sine', gain: 0.06, when: 0.09 });
        this.noise({ dur: 0.1, gain: 0.025, type: 'highpass', freq: 4000, when: 0.02 });
        break;
      case 'sell':
        this.tone({ freq: 1174, dur: 0.1, type: 'sine', gain: 0.07 });
        this.tone({ freq: 1568, dur: 0.18, type: 'sine', gain: 0.06, when: 0.07 });
        break;
      case 'evolve':
        this.tone({ freq: 140, freq2: 900, dur: 1.1, type: 'sawtooth', gain: 0.07 });
        this.tone({ freq: 280, freq2: 1800, dur: 1.0, type: 'sine', gain: 0.05, when: 0.05 });
        this.noise({ dur: 1.0, gain: 0.05, type: 'bandpass', freq: 400, freq2: 4200, q: 1.4 });
        [523, 659, 784, 1046, 1318].forEach((f, i) => {
          this.tone({ freq: f, dur: 0.5, type: 'triangle', gain: 0.07, when: 0.5 + i * 0.09 });
        });
        break;
      case 'unlock':
        this.tone({ freq: 90, freq2: 55, dur: 0.9, type: 'sine', gain: 0.18 });
        [392, 523, 659, 784, 1046, 1318].forEach((f, i) => {
          this.tone({ freq: f, dur: 0.9, type: 'triangle', gain: 0.08, when: 0.18 + i * 0.1 });
          this.tone({ freq: f * 1.5, dur: 0.5, type: 'sine', gain: 0.03, when: 0.2 + i * 0.1 });
        });
        this.noise({ dur: 1.4, gain: 0.045, type: 'highpass', freq: 2000, when: 0.1 });
        break;
      case 'reward':
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
          this.tone({ freq: f, dur: 0.6, type: 'triangle', gain: 0.075, when: i * 0.08 });
        });
        this.noise({ dur: 0.7, gain: 0.03, type: 'highpass', freq: 3500, when: 0.05 });
        break;
      case 'levelup':
        [392, 523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
          this.tone({ freq: f, dur: 0.8, type: 'triangle', gain: 0.09, when: i * 0.085 });
        });
        break;
      case 'ready':
        this.tone({ freq: 1046.5, dur: 0.5, type: 'sine', gain: 0.055 });
        this.tone({ freq: 1318.5, dur: 0.7, type: 'sine', gain: 0.045, when: 0.1 });
        break;
      case 'gift':
        this.tone({ freq: 659.25, dur: 0.3, type: 'sine', gain: 0.08 });
        this.tone({ freq: 987.77, dur: 0.45, type: 'sine', gain: 0.06, when: 0.1 });
        break;
      case 'error':
        this.tone({ freq: 190, freq2: 120, dur: 0.22, type: 'square', gain: 0.05 });
        break;
      case 'toggle':
        this.tone({ freq: 520, freq2: 780, dur: 0.09, type: 'triangle', gain: 0.07 });
        break;
      default:
        this.tone({ freq: 700, dur: 0.06, type: 'sine', gain: 0.08 });
    }
  }

  /* -------------------------------- Música ------------------------------ */
  startMusic() {
    this.init();
    if (!this.ctx || this.musicTimer || this.muted || this.musicVolume <= 0 || this.hidden) return;
    const t = this.now();
    this.nextChord = t + 0.3;
    this.nextArp = t + 2.2;
    this.musicTimer = setInterval(() => this.scheduleMusic(), 400);
    this.startWind();
    this.scheduleMusic();
  }

  stopMusic() {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.windNode) {
      try { this.windNode.stop(); } catch { /* ignore */ }
      this.windNode = null;
    }
  }

  startWind() {
    if (!this.ctx || !this.noiseBuffer || this.windNode) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 420;
    filter.Q.value = 0.6;
    const g = this.ctx.createGain();
    g.gain.value = 0.018;
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.06;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 0.01;
    lfo.connect(lfoGain);
    lfoGain.connect(g.gain);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.musicBus);
    src.start();
    lfo.start();
    this.windNode = { stop: () => { try { src.stop(); lfo.stop(); } catch { /* ignore */ } } };
  }

  scheduleMusic() {
    if (!this.ctx || this.hidden) return;
    const lookahead = this.now() + 1.4;

    const chords = [
      [110.0, 130.81, 164.81, 220.0],
      [87.31, 110.0, 130.81, 174.61],
      [130.81, 164.81, 196.0, 261.63],
      [98.0, 123.47, 146.83, 196.0],
    ];

    while (this.nextChord < lookahead) {
      const chord = chords[this.chordIndex % chords.length];
      const when = Math.max(0.05, this.nextChord - this.now());
      chord.forEach((freq, i) => {
        this.padNote(freq, 9, when + i * 0.06, i === 0 ? 0.05 : 0.032);
      });
      this.nextChord += 8.5;
      this.chordIndex += 1;
    }

    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    while (this.nextArp < lookahead) {
      const when = Math.max(0.05, this.nextArp - this.now());
      const idx = (this.arpStep * 3 + this.chordIndex) % scale.length;
      const freq = scale[idx];
      this.pluck(freq, when);
      if (this.arpStep % 4 === 2) this.pluck(freq * 0.5, when + 0.42);
      this.nextArp += 1.7;
      this.arpStep += 1;
    }
  }

  padNote(freq, dur, when, gain) {
    if (!this.ctx) return;
    const t = this.now() + when;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    osc.type = 'sine';
    osc2.type = 'triangle';
    osc.frequency.value = freq;
    osc2.frequency.value = freq * 2.002;
    filter.type = 'lowpass';
    filter.frequency.value = 760;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 2.4);
    g.gain.linearRampToValueAtTime(gain * 0.85, t + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    osc2.connect(g);
    g.connect(filter);
    filter.connect(this.musicBus);
    filter.connect(this.reverb);
    osc.start(t);
    osc2.start(t);
    osc.stop(t + dur + 0.1);
    osc2.stop(t + dur + 0.1);
  }

  pluck(freq, when = 0) {
    if (!this.ctx) return;
    const t = this.now() + when;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.045, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    osc.connect(g);
    g.connect(this.musicBus);
    g.connect(this.delay);
    osc.start(t);
    osc.stop(t + 1.7);
  }
}

export const audio = new AudioEngine();
