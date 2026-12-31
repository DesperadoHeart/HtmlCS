(function (root) {
  'use strict';

  /**
   * High-Realism Zero-Asset Web Audio API Acoustic Engine
   * Features:
   *  - Master DynamicsCompressor + Procedural Cargo-Ship Steel Deck Convolver Reverb
   *  - Analog Soft-Clipping Saturation (WaveShaper) for ferocious firearm transients
   *  - 3D Stereo Panning + Outdoor Air-Absorption Distance Filtering
   *  - 4-Layer Firearm Synthesis (Supersonic Crack + Propellant Blast + Mechanical Bolt + Ship Echo)
   *  - Surface-Aware Tactical Boot Footsteps (Steel Deck / Container / Wood Crate) & Gear Landing
   *  - Realistic Bullet Impacts (Metal Ricochet / Wood Splinter), Brass Shell Clinks & Helmet/Flesh Hits
   *  - Continuous Transport Ship Maritime Ambience (Ocean Hull Swells, Sea Breeze, Deep Engine Hum)
   */
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.noiseBuf = null;
      this.pinkBuf = null;
      this.master = null;
      this.reverbSend = null;
      this.shaperCurve = null;
      this.ambienceStarted = false;
      this.ambienceGain = null;
      this.stepToggle = 0;
      this.muted = false;
    }

    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;
      const sr = ctx.sampleRate;

      // 1. Pre-generate 2.0s White Noise & 4.0s Pink/Brown Maritime Noise buffers
      const wBuf = ctx.createBuffer(1, sr * 2.0, sr);
      const wd = wBuf.getChannelData(0);
      for (let i = 0; i < wd.length; i++) wd[i] = Math.random() * 2 - 1;
      this.noiseBuf = wBuf;

      const pBuf = ctx.createBuffer(2, sr * 4.0, sr);
      for (let ch = 0; ch < 2; ch++) {
        const pd = pBuf.getChannelData(ch);
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < pd.length; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          pd[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
          b6 = white * 0.115926;
        }
      }
      this.pinkBuf = pBuf;

      // 2. Soft-Clipping Analog Saturation Curve for punchy firearm cracks
      const curve = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) {
        const x = (i * 2) / 1024 - 1;
        curve[i] = Math.tanh(x * 2.8);
      }
      this.shaperCurve = curve;

      // 3. Master Bus with Broadcast Dynamics Compressor (prevents clipping, maximizes punch)
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 14;
      comp.ratio.value = 6;
      comp.attack.value = 0.002;
      comp.release.value = 0.14;

      const master = ctx.createGain();
      master.gain.value = 0.92;
      master.connect(comp).connect(ctx.destination);
      this.master = master;

      // 4. Procedural Stereo Cargo-Ship Deck Convolver Reverb (steel container slapback + open-sea tail)
      const irLen = Math.floor(sr * 1.15);
      const irBuf = ctx.createBuffer(2, irLen, sr);
      for (let ch = 0; ch < 2; ch++) {
        const d = irBuf.getChannelData(ch);
        for (let i = 0; i < irLen; i++) {
          const t = i / sr;
          // Natural outdoor-industrial exponential decay
          let env = Math.exp(-t * 4.2) * 0.36;
          // Early metallic container reflections (slapback at 26ms, 53ms, 89ms)
          const r1 = Math.abs(t - (ch === 0 ? 0.026 : 0.029));
          const r2 = Math.abs(t - (ch === 0 ? 0.054 : 0.049));
          const r3 = Math.abs(t - (ch === 0 ? 0.088 : 0.094));
          if (r1 < 0.003) env += 0.55;
          if (r2 < 0.004) env += 0.35;
          if (r3 < 0.005) env += 0.22;
          d[i] = (Math.random() * 2 - 1) * env;
        }
      }
      const convolver = ctx.createConvolver();
      convolver.buffer = irBuf;
      const revLP = ctx.createBiquadFilter();
      revLP.type = 'lowpass';
      revLP.frequency.value = 2600;
      const revGain = ctx.createGain();
      revGain.gain.value = 0.42;
      convolver.connect(revLP).connect(revGain).connect(master);
      this.reverbSend = convolver;

      this.startAmbience();
    }

    _makeOut(pan, reverbAmt) {
      const ctx = this.ctx;
      const input = ctx.createGain();
      let node = input;
      if (ctx.createStereoPanner && typeof pan === 'number' && Math.abs(pan) > 0.01) {
        const p = ctx.createStereoPanner();
        p.pan.value = Math.max(-0.92, Math.min(0.92, pan));
        node.connect(p);
        node = p;
      }
      node.connect(this.master);
      if (reverbAmt > 0 && this.reverbSend) {
        const rg = ctx.createGain();
        rg.gain.value = reverbAmt;
        node.connect(rg).connect(this.reverbSend);
      }
      return input;
    }

    // =========================================================================
    // 1. Continuous Transport Ship Maritime Ambience
    // =========================================================================
    startAmbience() {
      if (this.ambienceStarted || !this.ctx || !this.pinkBuf) return;
      this.ambienceStarted = true;
      const ctx = this.ctx;

      const ambBus = ctx.createGain();
      ambBus.gain.value = 0.24;
      ambBus.connect(this.master);
      this.ambienceGain = ambBus;

      // Layer A: Ocean waves lapping against steel hull (slowly modulated low-mid pink noise)
      const waveSrc = ctx.createBufferSource();
      waveSrc.buffer = this.pinkBuf;
      waveSrc.loop = true;
      const waveLP = ctx.createBiquadFilter();
      waveLP.type = 'lowpass';
      waveLP.frequency.value = 340;
      waveLP.Q.value = 0.7;
      const waveGain = ctx.createGain();
      waveGain.gain.value = 0.36;

      // Slow ocean swell LFO (0.14 Hz = ~7s wave period)
      const waveLfo = ctx.createOscillator();
      waveLfo.frequency.value = 0.14;
      const waveLfoGain = ctx.createGain();
      waveLfoGain.gain.value = 140;
      waveLfo.connect(waveLfoGain).connect(waveLP.frequency);
      waveLfo.start();

      waveSrc.connect(waveLP).connect(waveGain).connect(ambBus);
      waveSrc.start();

      // Layer B: Open-sea coastal wind breeze across containers
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = this.pinkBuf;
      windSrc.loop = true;
      const windBP = ctx.createBiquadFilter();
      windBP.type = 'bandpass';
      windBP.frequency.value = 720;
      windBP.Q.value = 0.9;
      const windGain = ctx.createGain();
      windGain.gain.value = 0.16;

      const windLfo = ctx.createOscillator();
      windLfo.frequency.value = 0.085;
      const windLfoGain = ctx.createGain();
      windLfoGain.gain.value = 260;
      windLfo.connect(windLfoGain).connect(windBP.frequency);
      windLfo.start();

      windSrc.connect(windBP).connect(windGain).connect(ambBus);
      windSrc.start();

      // Layer C: Deep Transport Ship diesel engine room hum (subtle physical hull vibration)
      const eng = ctx.createOscillator();
      eng.type = 'sine';
      eng.frequency.value = 54;
      const eng2 = ctx.createOscillator();
      eng2.type = 'triangle';
      eng2.frequency.value = 108;
      const engLP = ctx.createBiquadFilter();
      engLP.type = 'lowpass';
      engLP.frequency.value = 130;
      const engGain = ctx.createGain();
      engGain.gain.value = 0.055;
      eng.connect(engLP);
      eng2.connect(engLP);
      engLP.connect(engGain).connect(ambBus);
      eng.start();
      eng2.start();
    }

    // =========================================================================
    // 2. 4-Layer Realistic Firearm Acoustics (Crack + Blast + Bolt + Ship Echo)
    // =========================================================================
    playShot(weaponId, dist, pan) {
      if (this.muted || !this.ctx || !this.noiseBuf) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const d = dist || 0;
      const atten = d > 0.5 ? Math.max(0.05, 1 / (1 + d * 0.068)) : 1.0;
      // Outdoor air absorption: distant gunshots lose high-frequency crack & gain more echo
      const airCutoff = d > 1 ? Math.max(900, 9500 / (1 + d * 0.14)) : 16000;
      const revSend = weaponId === 'm4a1' ? (0.14 + Math.min(0.25, d * 0.01)) : (0.36 + Math.min(0.45, d * 0.018));

      if (weaponId === 'knife') {
        const out = this._makeOut(pan || 0, 0.08);
        // Aerodynamic steel blade whoosh + subtle edge whistle
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1350, now);
        bp.frequency.exponentialRampToValueAtTime(320, now + 0.14);
        bp.Q.value = 1.4;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.01, now);
        g.gain.linearRampToValueAtTime(0.26 * atten, now + 0.035);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        src.connect(bp).connect(g).connect(out);
        src.start(now, Math.random() * 0.8, 0.16);
        return;
      }

      const out = this._makeOut(pan || 0, revSend);
      const airLP = ctx.createBiquadFilter();
      airLP.type = 'lowpass';
      airLP.frequency.value = airCutoff;
      airLP.connect(out);

      // Analog waveshaper for raw ballistic punch
      const shaper = ctx.createWaveShaper();
      shaper.curve = this.shaperCurve;
      shaper.connect(airLP);

      // Helper: crisp mechanical bolt/action clack
      const playBoltClack = (delay, freq, vol) => {
        if (d > 14) return;
        const t = now + delay;
        const bSrc = ctx.createBufferSource();
        bSrc.buffer = this.noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(freq, t);
        bp.Q.value = 3.2;
        const bg = ctx.createGain();
        bg.gain.setValueAtTime(vol * atten, t);
        bg.gain.exponentialRampToValueAtTime(0.001, t + 0.028);
        bSrc.connect(bp).connect(bg).connect(airLP);
        bSrc.start(t, Math.random() * 1.0, 0.032);
      };

      // Layer 1: Supersonic Muzzle Transient Crack (0..18ms)
      const crackSrc = ctx.createBufferSource();
      crackSrc.buffer = this.noiseBuf;
      const crackHP = ctx.createBiquadFilter();
      crackHP.type = 'bandpass';
      crackHP.Q.value = 0.75;
      const crackG = ctx.createGain();

      // Layer 2: Propellant Blast Body
      const bodySrc = ctx.createBufferSource();
      bodySrc.buffer = this.noiseBuf;
      const bodyLP = ctx.createBiquadFilter();
      bodyLP.type = 'lowpass';
      const bodyG = ctx.createGain();

      // Layer 3: Chest-Thumping Sub-Bass Punch
      const subOsc = ctx.createOscillator();
      subOsc.type = 'sine';
      const subG = ctx.createGain();

      const jitter = 0.94 + Math.random() * 0.12;
      let dur = 0.24;

      if (weaponId === 'm4a1') {
        // M4A1-S: Suppressed pneumatic gas puff + tight sub thump + crisp bolt carrier click
        crackHP.frequency.setValueAtTime(2400 * jitter, now);
        crackG.gain.setValueAtTime(0.22 * atten, now);
        crackG.gain.exponentialRampToValueAtTime(0.001, now + 0.035);

        bodyLP.frequency.setValueAtTime(1650 * jitter, now);
        bodyLP.frequency.exponentialRampToValueAtTime(420, now + 0.095);
        bodyG.gain.setValueAtTime(0.26 * atten, now);
        bodyG.gain.exponentialRampToValueAtTime(0.001, now + 0.105);

        subOsc.frequency.setValueAtTime(210 * jitter, now);
        subOsc.frequency.exponentialRampToValueAtTime(58, now + 0.065);
        subG.gain.setValueAtTime(0.26 * atten, now);
        subG.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

        playBoltClack(0.024, 3800, 0.14);
        dur = 0.12;
      } else if (weaponId === 'ak47') {
        // AK-47: Ferocious 7.62mm booming bark + heavy steel receiver slam
        crackHP.frequency.setValueAtTime(2900 * jitter, now);
        crackG.gain.setValueAtTime(0.54 * atten, now);
        crackG.gain.exponentialRampToValueAtTime(0.001, now + 0.028);

        bodyLP.frequency.setValueAtTime(3200 * jitter, now);
        bodyLP.frequency.exponentialRampToValueAtTime(280, now + 0.21);
        bodyG.gain.setValueAtTime(0.52 * atten, now);
        bodyG.gain.exponentialRampToValueAtTime(0.001, now + 0.23);

        subOsc.frequency.setValueAtTime(175 * jitter, now);
        subOsc.frequency.exponentialRampToValueAtTime(38, now + 0.13);
        subG.gain.setValueAtTime(0.48 * atten, now);
        subG.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

        playBoltClack(0.036, 2600, 0.18);
        dur = 0.25;
      } else if (weaponId === 'awp') {
        // AWP .338 Lapua: Thunderous supersonic cannon crack + massive sub boom + bolt-action cycle!
        crackHP.frequency.setValueAtTime(3600 * jitter, now);
        crackG.gain.setValueAtTime(0.82 * atten, now);
        crackG.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

        bodyLP.frequency.setValueAtTime(4200 * jitter, now);
        bodyLP.frequency.exponentialRampToValueAtTime(160, now + 0.52);
        bodyG.gain.setValueAtTime(0.68 * atten, now);
        bodyG.gain.exponentialRampToValueAtTime(0.001, now + 0.56);

        subOsc.frequency.setValueAtTime(140 * jitter, now);
        subOsc.frequency.exponentialRampToValueAtTime(26, now + 0.28);
        subG.gain.setValueAtTime(0.66 * atten, now);
        subG.gain.exponentialRampToValueAtTime(0.001, now + 0.32);

        // Authentic AWP bolt-action rack after shot (for first-person shooter)
        if (d < 2) {
          playBoltClack(0.40, 3200, 0.16);
          playBoltClack(0.54, 2100, 0.18);
          playBoltClack(0.68, 3600, 0.17);
        }
        dur = 0.60;
      } else if (weaponId === 'p90') {
        // P90 5.7mm: High-velocity crisp supersonic snap
        crackHP.frequency.setValueAtTime(3400 * jitter, now);
        crackG.gain.setValueAtTime(0.36 * atten, now);
        crackG.gain.exponentialRampToValueAtTime(0.001, now + 0.020);

        bodyLP.frequency.setValueAtTime(2400 * jitter, now);
        bodyLP.frequency.exponentialRampToValueAtTime(480, now + 0.09);
        bodyG.gain.setValueAtTime(0.28 * atten, now);
        bodyG.gain.exponentialRampToValueAtTime(0.001, now + 0.10);

        subOsc.frequency.setValueAtTime(240 * jitter, now);
        subOsc.frequency.exponentialRampToValueAtTime(72, now + 0.055);
        subG.gain.setValueAtTime(0.24 * atten, now);
        subG.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

        playBoltClack(0.020, 4200, 0.10);
        dur = 0.11;
      } else if (weaponId === 'shotgun') {
        // XM1014 12-Gauge: Deep wide shotgun blast + semi-auto heavy bolt clack
        crackHP.frequency.setValueAtTime(2200 * jitter, now);
        crackG.gain.setValueAtTime(0.68 * atten, now);
        crackG.gain.exponentialRampToValueAtTime(0.001, now + 0.040);

        bodyLP.frequency.setValueAtTime(2800 * jitter, now);
        bodyLP.frequency.exponentialRampToValueAtTime(190, now + 0.36);
        bodyG.gain.setValueAtTime(0.66 * atten, now);
        bodyG.gain.exponentialRampToValueAtTime(0.001, now + 0.39);

        subOsc.frequency.setValueAtTime(138 * jitter, now);
        subOsc.frequency.exponentialRampToValueAtTime(28, now + 0.24);
        subG.gain.setValueAtTime(0.62 * atten, now);
        subG.gain.exponentialRampToValueAtTime(0.001, now + 0.27);

        playBoltClack(0.065, 2200, 0.20);
        dur = 0.42;
      } else if (weaponId === 'rpg') {
        // RPG-7: Hollow steel launch-tube thoomp + pressurized rocket booster roar
        crackHP.frequency.setValueAtTime(1100 * jitter, now);
        crackG.gain.setValueAtTime(0.45 * atten, now);
        crackG.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

        bodyLP.frequency.setValueAtTime(1400 * jitter, now);
        bodyLP.frequency.exponentialRampToValueAtTime(260, now + 0.72);
        bodyG.gain.setValueAtTime(0.06 * atten, now);
        bodyG.gain.linearRampToValueAtTime(0.58 * atten, now + 0.055);
        bodyG.gain.exponentialRampToValueAtTime(0.001, now + 0.75);

        subOsc.frequency.setValueAtTime(155 * jitter, now);
        subOsc.frequency.exponentialRampToValueAtTime(34, now + 0.34);
        subG.gain.setValueAtTime(0.54 * atten, now);
        subG.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
        dur = 0.78;
      } else {
        // Desert Eagle .50 AE: Brutal sharp metallic hand-cannon crack + heavy slide snap
        crackHP.frequency.setValueAtTime(3500 * jitter, now);
        crackG.gain.setValueAtTime(0.64 * atten, now);
        crackG.gain.exponentialRampToValueAtTime(0.001, now + 0.032);

        bodyLP.frequency.setValueAtTime(3600 * jitter, now);
        bodyLP.frequency.exponentialRampToValueAtTime(340, now + 0.24);
        bodyG.gain.setValueAtTime(0.54 * atten, now);
        bodyG.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

        subOsc.frequency.setValueAtTime(188 * jitter, now);
        subOsc.frequency.exponentialRampToValueAtTime(42, now + 0.15);
        subG.gain.setValueAtTime(0.48 * atten, now);
        subG.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

        playBoltClack(0.032, 3400, 0.18);
        dur = 0.28;
      }

      crackSrc.connect(crackHP).connect(crackG).connect(shaper);
      bodySrc.connect(bodyLP).connect(bodyG).connect(shaper);
      subOsc.connect(subG).connect(airLP);

      const off1 = Math.random() * 0.9;
      const off2 = Math.random() * 0.9;
      crackSrc.start(now, off1, 0.08);
      bodySrc.start(now, off2, dur);
      subOsc.start(now); subOsc.stop(now + dur);
    }

    // =========================================================================
    // 3. Realistic Bullet Impacts (Metal Container Ricochet & Wood Splinter)
    // =========================================================================
    playImpact(material, dist, pan) {
      if (this.muted || !this.ctx || !this.noiseBuf) return;
      const d = dist || 0;
      if (d > 38) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const atten = Math.max(0.04, 1 / (1 + d * 0.095));
      const out = this._makeOut(pan || 0, 0.18);

      if (material === 'wood') {
        // Dry timber splinter crack + hollow crate thump
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(980 + Math.random() * 350, now);
        bp.Q.value = 1.6;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.24 * atten, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
        src.connect(bp).connect(g).connect(out);
        src.start(now, Math.random(), 0.07);

        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(220 + Math.random() * 60, now);
        osc.frequency.exponentialRampToValueAtTime(75, now + 0.05);
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.18 * atten, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
        osc.connect(og).connect(out);
        osc.start(now); osc.stop(now + 0.06);
      } else {
        // Steel container / deck bullet impact: metallic clang + occasional high ricochet ping!
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const hp = ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.setValueAtTime(2800 + Math.random() * 900, now);
        hp.Q.value = 2.4;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.24 * atten, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
        src.connect(hp).connect(g).connect(out);
        src.start(now, Math.random(), 0.06);

        // Metallic steel container modal ping
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        const baseF = 1650 + Math.random() * 1100;
        osc.frequency.setValueAtTime(baseF, now);
        osc.frequency.exponentialRampToValueAtTime(baseF * (Math.random() < 0.3 ? 0.62 : 0.92), now + 0.14);
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.13 * atten, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        osc.connect(og).connect(out);
        osc.start(now); osc.stop(now + 0.16);
      }
    }

    // Brass shell casing hitting steel ship deck (tiny realistic metallic tink-tink!)
    playShellClink() {
      if (this.muted || !this.ctx) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const out = this._makeOut(0.32, 0.12);
      const tink = (delay, pitch, vol) => {
        const t = now + delay;
        const o1 = ctx.createOscillator();
        const o2 = ctx.createOscillator();
        o1.type = 'sine'; o2.type = 'sine';
        o1.frequency.setValueAtTime(pitch, t);
        o2.frequency.setValueAtTime(pitch * 1.47, t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(vol, t);
        g.gain.exponentialRampToValueAtTime(0.0005, t + 0.045);
        o1.connect(g); o2.connect(g); g.connect(out);
        o1.start(t); o2.start(t);
        o1.stop(t + 0.05); o2.stop(t + 0.05);
      };
      const base = 5400 + Math.random() * 1400;
      tink(0.32 + Math.random() * 0.06, base, 0.042);
      tink(0.45 + Math.random() * 0.07, base * 1.04, 0.024);
    }

    // =========================================================================
    // 4. Realistic Tactical Reload Foley (Mag Out -> Mag Slap -> Bolt Rack)
    // =========================================================================
    playReload() {
      if (this.muted || !this.ctx || !this.noiseBuf) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const out = this._makeOut(0.12, 0.10);

      const mechBurst = (t, freq, q, dur, vol) => {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(freq, t);
        bp.Q.value = q;
        const g = ctx.createGain();
        g.gain.setValueAtTime(vol, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        src.connect(bp).connect(g).connect(out);
        src.start(t, Math.random(), dur + 0.01);
      };

      // 1. Mag catch release click + magazine sliding out
      mechBurst(now + 0.08, 2800, 3.5, 0.035, 0.16);
      mechBurst(now + 0.16, 1100, 1.4, 0.12, 0.11);
      // 2. Fresh magazine seated firmly with solid slap
      mechBurst(now + 0.85, 720, 1.8, 0.065, 0.24);
      mechBurst(now + 0.88, 2400, 3.0, 0.040, 0.18);
      // 3. Charging handle pull & metallic bolt slam forward
      mechBurst(now + 1.38, 1900, 2.2, 0.08, 0.16);
      mechBurst(now + 1.50, 3200, 3.8, 0.055, 0.25);
    }

    // =========================================================================
    // 5. Realistic Hit Confirmation (CS Kevlar Helmet Dink / Ballistic Flesh Thump / Knife Slash)
    // =========================================================================
    playHit(headshot, killed, melee) {
      if (this.muted || !this.ctx || !this.noiseBuf) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const out = this._makeOut(0, 0.10);

      if (melee) {
        // Visceral knife flesh cut + low thud
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1400, now);
        bp.frequency.exponentialRampToValueAtTime(420, now + 0.11);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.32, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        src.connect(bp).connect(g).connect(out);
        src.start(now, Math.random(), 0.13);
      }

      if (headshot) {
        // Iconic CS ballistic helmet crunch + crisp steel dink!
        const o1 = ctx.createOscillator();
        const o2 = ctx.createOscillator();
        o1.type = 'sine'; o2.type = 'triangle';
        o1.frequency.setValueAtTime(1780, now);
        o1.frequency.exponentialRampToValueAtTime(1120, now + 0.09);
        o2.frequency.setValueAtTime(2840, now);
        o2.frequency.exponentialRampToValueAtTime(1960, now + 0.075);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.24, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        o1.connect(g); o2.connect(g); g.connect(out);
        o1.start(now); o2.start(now);
        o1.stop(now + 0.12); o2.stop(now + 0.12);

        // Short helmet shell crunch
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 2600;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.26, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
        src.connect(bp).connect(ng).connect(out);
        src.start(now, Math.random(), 0.05);
      } else {
        // Realistic Kevlar/flesh ballistic impact thump (not an arcade beep!)
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const lp = ctx.createBiquadFilter();
        lp.type = 'bandpass';
        lp.frequency.setValueAtTime(680, now);
        lp.Q.value = 1.2;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.24, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
        src.connect(lp).connect(ng).connect(out);
        src.start(now, Math.random(), 0.06);

        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(190, now);
        osc.frequency.exponentialRampToValueAtTime(68, now + 0.055);
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.22, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
        osc.connect(og).connect(out);
        osc.start(now); osc.stop(now + 0.065);
      }

      if (killed) {
        // Crisp subtle kill confirmation click
        const k = ctx.createOscillator();
        const kg = ctx.createGain();
        k.type = 'sine';
        k.frequency.setValueAtTime(920, now + 0.03);
        k.frequency.exponentialRampToValueAtTime(1280, now + 0.09);
        kg.gain.setValueAtTime(0.11, now + 0.03);
        kg.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        k.connect(kg).connect(out);
        k.start(now + 0.03); k.stop(now + 0.15);
      }
    }

    playScope(stage) {
      if (this.muted || !this.ctx || !this.noiseBuf) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const out = this._makeOut(0, 0.04);
      // Crisp mechanical turret click
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = stage === 0 ? 1800 : (stage === 2 ? 3200 : 2500);
      bp.Q.value = 4.0;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.14, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.024);
      src.connect(bp).connect(g).connect(out);
      src.start(now, Math.random(), 0.03);
    }

    // =========================================================================
    // 6. Realistic Explosions, Smoke Hiss, Grenade Bounce & Flashbang
    // =========================================================================
    playExplosion(dist, pan) {
      if (this.muted || !this.ctx || !this.noiseBuf) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const d = dist || 0;
      const atten = Math.max(0.08, 1 / (1 + d * 0.040));
      const out = this._makeOut(pan || 0, 0.58);

      const shaper = ctx.createWaveShaper();
      shaper.curve = this.shaperCurve;
      shaper.connect(out);

      // 1. Supersonic detonation shockwave crack
      const crack = ctx.createBufferSource();
      crack.buffer = this.noiseBuf;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.85 * atten, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      crack.connect(cg).connect(shaper);
      crack.start(now, Math.random(), 0.10);

      // 2. Heavy rolling low-frequency explosion roar + shrapnel debris
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1400, now);
      lp.frequency.exponentialRampToValueAtTime(85, now + 1.25);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.82 * atten, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.35);
      src.connect(lp).connect(g).connect(shaper);
      src.start(now, 0, 1.40);

      // 3. Chest-rattling sub-bass concussion thump
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(118, now);
      osc.frequency.exponentialRampToValueAtTime(22, now + 0.65);
      og.gain.setValueAtTime(0.75 * atten, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.70);
      osc.connect(og).connect(out);
      osc.start(now); osc.stop(now + 0.72);
    }

    playSmoke(dist, pan) {
      if (this.muted || !this.ctx || !this.noiseBuf) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const atten = Math.max(0.06, 1 / (1 + (dist || 0) * 0.065));
      const out = this._makeOut(pan || 0, 0.25);

      // Pin pop + pressurized canister smoke hiss
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2600, now);
      bp.frequency.exponentialRampToValueAtTime(720, now + 1.45);
      bp.Q.value = 0.65;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.02, now);
      g.gain.linearRampToValueAtTime(0.32 * atten, now + 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.55);
      src.connect(bp).connect(g).connect(out);
      src.start(now, 0, 1.60);
    }

    playBounce(dist, pan) {
      if (this.muted || !this.ctx || !this.noiseBuf) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const atten = Math.max(0.04, 1 / (1 + (dist || 0) * 0.10));
      const out = this._makeOut(pan || 0, 0.18);

      // Metallic grenade canister clank on steel deck
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      o1.type = 'triangle'; o2.type = 'sine';
      const f = 780 + Math.random() * 220;
      o1.frequency.setValueAtTime(f, now);
      o1.frequency.exponentialRampToValueAtTime(f * 0.55, now + 0.055);
      o2.frequency.setValueAtTime(f * 2.31, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.16 * atten, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      o1.connect(g); o2.connect(g); g.connect(out);
      o1.start(now); o2.start(now);
      o1.stop(now + 0.07); o2.stop(now + 0.07);
    }

    playThrow() {
      if (this.muted || !this.ctx || !this.noiseBuf) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const out = this._makeOut(0.15, 0.06);
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(880, now);
      bp.frequency.exponentialRampToValueAtTime(240, now + 0.15);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.22, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
      src.connect(bp).connect(g).connect(out);
      src.start(now, Math.random(), 0.18);
    }

    playFlash(intensity) {
      if (this.muted || !this.ctx || !this.noiseBuf) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const amt = Math.max(0.15, Math.min(1, intensity || 0.5));
      const out = this._makeOut(0, 0.35);

      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(1400, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.55 * amt, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      src.connect(hp).connect(g).connect(out);
      src.start(now, Math.random(), 0.21);

      if (amt > 0.35) {
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(3480, now);
        og.gain.setValueAtTime(0.13 * amt, now);
        og.gain.exponentialRampToValueAtTime(0.0006, now + 2.5 * amt);
        osc.connect(og).connect(this.master);
        osc.start(now); osc.stop(now + 2.6 * amt);
      }
    }

    // =========================================================================
    // 7. Surface-Aware Tactical Boot Footsteps & Landing Gear Thud
    // =========================================================================
    playFootstep(surface, isLand) {
      if (this.muted || !this.ctx || !this.noiseBuf) return;
      const ctx = this.ctx;
      const now = ctx.currentTime;
      this.stepToggle = 1 - this.stepToggle;
      const sidePan = isLand ? 0 : (this.stepToggle ? 0.12 : -0.12);
      const volMult = isLand ? 1.85 : 1.0;
      const pitchJit = (this.stepToggle ? 1.04 : 0.96) * (0.95 + Math.random() * 0.10);
      const out = this._makeOut(sidePan, surface === 'wood' ? 0.08 : 0.18);

      // 1. Tactical rubber boot heel thump
      const thump = ctx.createOscillator();
      thump.type = 'sine';
      thump.frequency.setValueAtTime((surface === 'wood' ? 150 : 128) * pitchJit, now);
      thump.frequency.exponentialRampToValueAtTime(42, now + (isLand ? 0.095 : 0.065));
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.16 * volMult, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + (isLand ? 0.10 : 0.07));
      thump.connect(tg).connect(out);
      thump.start(now); thump.stop(now + 0.11);

      // 2. Surface resonance (hollow steel deck clang vs warm wood crate thud)
      const resSrc = ctx.createBufferSource();
      resSrc.buffer = this.noiseBuf;
      const resBP = ctx.createBiquadFilter();
      resBP.type = 'bandpass';
      if (surface === 'wood') {
        resBP.frequency.setValueAtTime(340 * pitchJit, now);
        resBP.Q.value = 2.4;
      } else {
        // Steel deck / shipping container metallic plate resonance!
        resBP.frequency.setValueAtTime((surface === 'container' ? 580 : 460) * pitchJit, now);
        resBP.Q.value = 4.2;
      }
      const rg = ctx.createGain();
      rg.gain.setValueAtTime(0.13 * volMult, now);
      rg.gain.exponentialRampToValueAtTime(0.001, now + (isLand ? 0.11 : 0.075));
      resSrc.connect(resBP).connect(rg).connect(out);
      resSrc.start(now, Math.random(), 0.12);

      // 3. Boot sole grit / scuff transient (subtle crisp realism)
      const gritSrc = ctx.createBufferSource();
      gritSrc.buffer = this.noiseBuf;
      const gritBP = ctx.createBiquadFilter();
      gritBP.type = 'bandpass';
      gritBP.frequency.setValueAtTime(2200 * pitchJit, now + 0.012);
      gritBP.Q.value = 1.4;
      const gg = ctx.createGain();
      gg.gain.setValueAtTime(0.055 * volMult, now + 0.012);
      gg.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      gritSrc.connect(gritBP).connect(gg).connect(out);
      gritSrc.start(now + 0.012, Math.random(), 0.05);

      // 4. Heavy landing tactical gear / webbing rustle
      if (isLand) {
        const gearSrc = ctx.createBufferSource();
        gearSrc.buffer = this.noiseBuf;
        const gBP = ctx.createBiquadFilter();
        gBP.type = 'bandpass';
        gBP.frequency.value = 1450;
        gBP.Q.value = 1.0;
        const gearG = ctx.createGain();
        gearG.gain.setValueAtTime(0.10, now + 0.02);
        gearG.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        gearSrc.connect(gBP).connect(gearG).connect(out);
        gearSrc.start(now + 0.02, Math.random(), 0.14);
      }
    }
  }

  root.SoundEngine = SoundEngine;
})(window);
