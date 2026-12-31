(function (root) {
  'use strict';

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.noiseBuf = null;
      this.muted = false;
    }

    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      // Pre-generate 1.5s white noise buffer
      const sr = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, sr * 1.5, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }

    playShot(weaponId, dist) {
      if (this.muted || !this.ctx || !this.noiseBuf) return;
      const now = this.ctx.currentTime;
      const atten = dist ? Math.max(0.05, 1 / (1 + dist * 0.085)) : 1.0;

      if (weaponId === 'knife') {
        // Air whoosh
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(900, now);
        bp.frequency.exponentialRampToValueAtTime(280, now + 0.14);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.18 * atten, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        src.connect(bp).connect(g).connect(this.ctx.destination);
        src.start(now); src.stop(now + 0.16);
        return;
      }

      // Noise burst (gunpowder crack)
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      // Low punch oscillator
      const osc = this.ctx.createOscillator();
      const oscGain = this.ctx.createGain();
      osc.type = 'triangle';

      let dur = 0.18;
      if (weaponId === 'm4a1') {
        // Suppressed crisp tactical pop
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1400, now);
        filter.Q.value = 0.8;
        gain.gain.setValueAtTime(0.24 * atten, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(65, now + 0.07);
        oscGain.gain.setValueAtTime(0.22 * atten, now);
        oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        dur = 0.12;
      } else if (weaponId === 'ak47') {
        // Heavy booming AK bark
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(2600, now);
        filter.frequency.exponentialRampToValueAtTime(340, now + 0.18);
        gain.gain.setValueAtTime(0.36 * atten, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
        osc.frequency.setValueAtTime(170, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.12);
        oscGain.gain.setValueAtTime(0.35 * atten, now);
        oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
        dur = 0.21;
      } else if (weaponId === 'awp') {
        // Thunderous sniper cannon
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(3800, now);
        filter.frequency.exponentialRampToValueAtTime(180, now + 0.42);
        gain.gain.setValueAtTime(0.48 * atten, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        osc.frequency.setValueAtTime(135, now);
        osc.frequency.exponentialRampToValueAtTime(28, now + 0.24);
        oscGain.gain.setValueAtTime(0.46 * atten, now);
        oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
        dur = 0.48;
      } else {
        // Deagle heavy sharp crack
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(3200, now);
        filter.frequency.exponentialRampToValueAtTime(400, now + 0.22);
        gain.gain.setValueAtTime(0.40 * atten, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.frequency.setValueAtTime(195, now);
        osc.frequency.exponentialRampToValueAtTime(48, now + 0.14);
        oscGain.gain.setValueAtTime(0.38 * atten, now);
        oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        dur = 0.25;
      }

      src.connect(filter).connect(gain).connect(this.ctx.destination);
      osc.connect(oscGain).connect(this.ctx.destination);
      src.start(now); src.stop(now + dur);
      osc.start(now); osc.stop(now + dur);
    }

    playReload() {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const click = (t, freq) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(freq, t);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.4, t + 0.045);
        g.gain.setValueAtTime(0.09, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
        osc.connect(g).connect(this.ctx.destination);
        osc.start(t); osc.stop(t + 0.055);
      };
      click(now + 0.05, 520);
      click(now + 0.65, 380);
      click(now + 1.25, 680);
    }

    playHit(headshot, killed) {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      if (headshot) {
        // Metallic helmet dink!
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1650, now);
        osc.frequency.exponentialRampToValueAtTime(920, now + 0.11);
        g.gain.setValueAtTime(0.26, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      } else {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(820, now);
        osc.frequency.exponentialRampToValueAtTime(420, now + 0.06);
        g.gain.setValueAtTime(0.18, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      }
      osc.connect(g).connect(this.ctx.destination);
      osc.start(now); osc.stop(now + 0.14);

      if (killed) {
        const k = this.ctx.createOscillator();
        const kg = this.ctx.createGain();
        k.type = 'sine';
        k.frequency.setValueAtTime(660, now + 0.04);
        k.frequency.setValueAtTime(990, now + 0.10);
        kg.gain.setValueAtTime(0.14, now + 0.04);
        kg.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        k.connect(kg).connect(this.ctx.destination);
        k.start(now + 0.04); k.stop(now + 0.23);
      }
    }

    playScope(stage) {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const base = stage === 0 ? 480 : (stage === 2 ? 1020 : 760);
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(base * 0.55, now + 0.045);
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(now); osc.stop(now + 0.055);
    }

    playExplosion(dist) {
      if (this.muted || !this.ctx || !this.noiseBuf) return;
      const now = this.ctx.currentTime;
      const atten = Math.max(0.08, 1 / (1 + (dist || 0) * 0.045));

      // Heavy low-pass shockwave roar
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1100, now);
      lp.frequency.exponentialRampToValueAtTime(90, now + 0.95);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.75 * atten, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
      src.connect(lp).connect(g).connect(this.ctx.destination);
      src.start(now); src.stop(now + 1.08);

      // Sub-bass concussion thump
      const osc = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(110, now);
      osc.frequency.exponentialRampToValueAtTime(24, now + 0.55);
      og.gain.setValueAtTime(0.65 * atten, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.60);
      osc.connect(og).connect(this.ctx.destination);
      osc.start(now); osc.stop(now + 0.62);
    }

    playSmoke(dist) {
      if (this.muted || !this.ctx || !this.noiseBuf) return;
      const now = this.ctx.currentTime;
      const atten = Math.max(0.06, 1 / (1 + (dist || 0) * 0.07));
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2200, now);
      bp.frequency.exponentialRampToValueAtTime(650, now + 1.2);
      bp.Q.value = 0.7;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.02, now);
      g.gain.linearRampToValueAtTime(0.28 * atten, now + 0.12);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.35);
      src.connect(bp).connect(g).connect(this.ctx.destination);
      src.start(now); src.stop(now + 1.38);
    }

    playBounce(dist) {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const atten = Math.max(0.04, 1 / (1 + (dist || 0) * 0.11));
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(640 + Math.random() * 140, now);
      osc.frequency.exponentialRampToValueAtTime(260, now + 0.05);
      g.gain.setValueAtTime(0.14 * atten, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(now); osc.stop(now + 0.06);
    }

    playThrow() {
      if (this.muted || !this.ctx || !this.noiseBuf) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(750, now);
      bp.frequency.exponentialRampToValueAtTime(220, now + 0.16);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.20, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      src.connect(bp).connect(g).connect(this.ctx.destination);
      src.start(now); src.stop(now + 0.19);
    }

    playFlash(intensity) {
      if (this.muted || !this.ctx || !this.noiseBuf) return;
      const now = this.ctx.currentTime;
      const amt = Math.max(0.15, Math.min(1, intensity || 0.5));
      // Sharp magnesium pop
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(1600, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.45 * amt, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      src.connect(hp).connect(g).connect(this.ctx.destination);
      src.start(now); src.stop(now + 0.18);

      // High-pitched CS tinnitus ear-ringing when heavily blinded
      if (amt > 0.35) {
        const osc = this.ctx.createOscillator();
        const og = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(3450, now);
        og.gain.setValueAtTime(0.14 * amt, now);
        og.gain.exponentialRampToValueAtTime(0.0008, now + 2.4 * amt);
        osc.connect(og).connect(this.ctx.destination);
        osc.start(now); osc.stop(now + 2.5 * amt);
      }
    }

    playFootstep() {
      if (this.muted || !this.ctx || !this.noiseBuf) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'bandpass';
      lp.frequency.setValueAtTime(240 + Math.random() * 90, now);
      lp.Q.value = 1.6;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.07, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      src.connect(lp).connect(g).connect(this.ctx.destination);
      src.start(now); src.stop(now + 0.08);
    }
  }

  root.SoundEngine = SoundEngine;
})(window);
