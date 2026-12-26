// Procedural Web Audio: every sound effect and the battle loop are synthesized.
// No audio files, no external requests. Audio only starts after a user gesture.

import type { SimEvent } from './game/sim';

type Ctx = AudioContext;

interface ToneOpts {
  freq: number;
  freqTo?: number;
  type?: OscillatorType;
  dur?: number;
  gain?: number;
  attack?: number;
  delay?: number;
  lowpass?: number;
  detune?: number;
}

interface NoiseOpts {
  dur?: number;
  gain?: number;
  freq?: number;
  freqTo?: number;
  q?: number;
  filterType?: BiquadFilterType;
  delay?: number;
  attack?: number;
}

const BPM = 126;
const STEP = 60 / BPM / 4;

export class SoundEngine {
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private lastPlayed: Record<string, number> = {};
  private nextStepTime = 0;
  private stepIndex = 0;
  private musicTarget = 0;
  muted = false;

  get unlocked(): boolean {
    return !!this.ctx;
  }

  /** Must be called from a user gesture handler. Safe to call repeatedly. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      const AC: typeof AudioContext | undefined =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.62;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 18;
      comp.ratio.value = 6;
      comp.attack.value = 0.004;
      comp.release.value = 0.18;
      this.master.connect(comp);
      comp.connect(ctx.destination);
      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = 0.9;
      this.sfxBus.connect(this.master);
      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = 0.34;
      this.musicBus.connect(this.master);
      // 1 second of white noise for percussive effects.
      const len = Math.floor(ctx.sampleRate * 1.2);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;
      this.nextStepTime = ctx.currentTime + 0.06;
      if (ctx.state === 'suspended') void ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.62, this.ctx.currentTime, 0.02);
    }
  }

  /** Controls the procedural battle loop. Call every animation frame. */
  updateMusic(playing: boolean, boss: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const target = playing ? (boss ? 0.46 : 0.3) : 0;
    if (Math.abs(target - this.musicTarget) > 0.001) {
      this.musicTarget = target;
      this.musicBus.gain.setTargetAtTime(target, ctx.currentTime, 0.25);
    }
    if (!playing) {
      this.nextStepTime = Math.max(this.nextStepTime, ctx.currentTime + 0.05);
      return;
    }
    if (this.nextStepTime < ctx.currentTime - 0.1) this.nextStepTime = ctx.currentTime + 0.04;
    let guard = 0;
    while (this.nextStepTime < ctx.currentTime + 0.14 && guard++ < 8) {
      this.scheduleStep(this.stepIndex, this.nextStepTime, boss);
      this.nextStepTime += STEP;
      this.stepIndex = (this.stepIndex + 1) % 32;
    }
  }

  private scheduleStep(step: number, t: number, boss: boolean): void {
    // Two bars of 16 sixteenth-notes, in D Phrygian.
    const s = step % 16;
    const bar = Math.floor(step / 16) % 2;

    // Kick: driving war-drum pattern.
    const kicks = boss ? [0, 3, 6, 8, 11, 14] : [0, 6, 8, 14];
    if (kicks.includes(s)) this.kick(t, boss ? 0.85 : 0.7);
    // Snare on backbeats.
    if (s === 4 || s === 12) this.snare(t, boss ? 0.34 : 0.26);
    // Hats: more active against bosses.
    if (boss ? s % 2 === 0 || s === 15 : s % 4 === 2) this.hat(t, s % 4 === 0 ? 0.18 : 0.11);
    // Toms for extra momentum.
    if (boss && (s === 7 || s === 13 || (bar === 1 && s === 15))) this.tom(t, s === 13 ? 95 : 130, 0.4);
    if (!boss && bar === 1 && s === 15) this.tom(t, 120, 0.24);
    // Bass ostinato.
    if (s % 2 === 0) {
      const bassA = [38, 38, 38, 41, 38, 38, 43, 36];
      const bassB = [38, 38, 41, 38, 38, 36, 43, 41];
      const note = (bar === 0 ? bassA : bassB)[s / 2];
      this.bass(t, note, boss ? 0.27 : 0.21, boss);
    }
    // Ominous horn drone at the top of each bar when the boss is out.
    if (boss && s === 0) {
      this.horn(t, 38, 0.16, 0.75);
      this.horn(t, 45, 0.08, 0.75);
    }
    // A sparse high bell every other bar for a little melody.
    if (bar === 1 && s === 6) this.bell(t, 74, 0.08, 0.5);
    if (bar === 1 && s === 10) this.bell(t, 77, 0.06, 0.45);
  }

  private musicOut(): AudioNode | null {
    return this.musicBus;
  }

  // -----------------------------------------------------------------------
  // Synth primitives
  // -----------------------------------------------------------------------

  private envGain(dest: AudioNode, t: number, gain: number, attack: number, dur: number): GainNode {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), t + Math.min(attack, dur * 0.6));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(dest);
    return g;
  }

  private tone(dest: AudioNode, o: ToneOpts): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + (o.delay ?? 0);
    const dur = o.dur ?? 0.12;
    const g = this.envGain(dest, t, o.gain ?? 0.1, o.attack ?? 0.004, dur);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(Math.max(20, o.freq), t);
    if (o.freqTo != null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqTo), t + dur);
    }
    if (o.detune) osc.detune.value = o.detune;
    let out: AudioNode = g;
    if (o.lowpass) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.lowpass;
      f.Q.value = 1.2;
      f.connect(g);
      out = f;
    }
    osc.connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  private noise(dest: AudioNode, o: NoiseOpts): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer) return;
    const t = ctx.currentTime + (o.delay ?? 0);
    const dur = o.dur ?? 0.1;
    const g = this.envGain(dest, t, o.gain ?? 0.1, o.attack ?? 0.002, dur);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = o.filterType ?? 'bandpass';
    f.frequency.setValueAtTime(Math.max(30, o.freq ?? 1500), t);
    if (o.freqTo != null) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.freqTo), t + dur);
    f.Q.value = o.q ?? 0.8;
    src.connect(f);
    f.connect(g);
    src.start(t, Math.random() * 0.3);
    src.stop(t + dur + 0.04);
  }

  private kick(t: number, gain: number): void {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);
    g.connect(this.musicOut()!);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(148, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.11);
    osc.connect(g);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  private snare(t: number, gain: number): void {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    g.connect(this.musicOut()!);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer!;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1700;
    f.Q.value = 0.9;
    src.connect(f);
    f.connect(g);
    src.start(t, Math.random() * 0.5);
    src.stop(t + 0.14);
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(185, t);
    o.frequency.exponentialRampToValueAtTime(120, t + 0.08);
    o.connect(g);
    o.start(t);
    o.stop(t + 0.09);
  }

  private hat(t: number, gain: number): void {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
    g.connect(this.musicOut()!);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer!;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 7200;
    src.connect(f);
    f.connect(g);
    src.start(t, Math.random() * 0.5);
    src.stop(t + 0.04);
  }

  private tom(t: number, freq: number, gain: number): void {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
    g.connect(this.musicOut()!);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq * 1.5, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.65, t + 0.14);
    o.connect(g);
    o.start(t);
    o.stop(t + 0.18);
  }

  private bass(t: number, midi: number, gain: number, aggressive: boolean): void {
    const ctx = this.ctx!;
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);
    g.connect(this.musicOut()!);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(aggressive ? 520 : 360, t);
    f.frequency.exponentialRampToValueAtTime(160, t + 0.18);
    f.Q.value = 4;
    f.connect(g);
    for (const [type, det] of [['sawtooth', 0], ['square', -7]] as Array<[OscillatorType, number]>) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.detune.value = det;
      o.connect(f);
      o.start(t);
      o.stop(t + 0.22);
    }
  }

  private horn(t: number, midi: number, gain: number, dur: number): void {
    const ctx = this.ctx!;
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.08);
    g.gain.setValueAtTime(gain, t + dur * 0.65);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.musicOut()!);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 420;
    f.connect(g);
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(freq, t);
    o.frequency.linearRampToValueAtTime(freq * 1.015, t + dur);
    o.connect(f);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  private bell(t: number, midi: number, gain: number, dur: number): void {
    const ctx = this.ctx!;
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.musicOut()!);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq;
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = freq * 2.01;
    const g2 = ctx.createGain();
    g2.gain.value = 0.3;
    o2.connect(g2);
    g2.connect(g);
    o.connect(g);
    o.start(t);
    o.stop(t + dur + 0.03);
    o2.start(t);
    o2.stop(t + dur + 0.03);
  }

  // -----------------------------------------------------------------------
  // SFX
  // -----------------------------------------------------------------------

  private throttle(key: string, ms: number): boolean {
    const now = performance.now();
    const last = this.lastPlayed[key] ?? -1e9;
    if (now - last < ms) return false;
    this.lastPlayed[key] = now;
    return true;
  }

  private sfxTone(o: ToneOpts): void {
    if (!this.ctx || !this.sfxBus) return;
    this.tone(this.sfxBus, o);
  }

  private sfxNoise(o: NoiseOpts): void {
    if (!this.ctx || !this.sfxBus) return;
    this.noise(this.sfxBus, o);
  }

  click(): void {
    this.unlock();
    this.sfxTone({ freq: 520, freqTo: 720, type: 'triangle', dur: 0.06, gain: 0.09 });
  }

  back(): void {
    this.unlock();
    this.sfxTone({ freq: 460, freqTo: 300, type: 'triangle', dur: 0.07, gain: 0.08 });
  }

  error(): void {
    this.unlock();
    this.sfxTone({ freq: 170, freqTo: 120, type: 'square', dur: 0.13, gain: 0.06, lowpass: 900 });
  }

  hornSting(): void {
    if (!this.ctx || !this.sfxBus) return;
    for (const [midi, g] of [[55, 0.12], [62, 0.09], [67, 0.07]] as Array<[number, number]>) {
      const freq = 440 * Math.pow(2, (midi - 69) / 12);
      this.tone(this.sfxBus, { freq, type: 'sawtooth', dur: 0.55, gain: g, attack: 0.05, lowpass: 650 });
      this.tone(this.sfxBus, { freq: freq * 1.006, type: 'sawtooth', dur: 0.55, gain: g * 0.5, attack: 0.05, lowpass: 650 });
    }
  }

  handleEvents(events: SimEvent[]): void {
    if (!this.ctx) return;
    for (const e of events) this.playEvent(e);
  }

  private playEvent(e: SimEvent): void {
    switch (e.type) {
      case 'playerShoot':
        if (this.throttle('shoot', 55)) {
          const f = 780 + Math.random() * 120;
          this.sfxTone({ freq: f, freqTo: f * 1.55, type: 'square', dur: 0.055, gain: 0.035, lowpass: 4200 });
          this.sfxNoise({ dur: 0.035, gain: 0.022, freq: 3600, q: 1.2 });
        }
        break;
      case 'enemyHit':
        if (e.boss || e.elite) {
          if (this.throttle('bosshit', 70)) {
            this.sfxTone({ freq: 230, freqTo: 140, type: 'triangle', dur: 0.05, gain: 0.05 });
          }
        } else if (this.throttle('hit', 42)) {
          const f = 950 + Math.random() * 500;
          this.sfxNoise({ dur: 0.035, gain: 0.03, freq: f, q: 2.5 });
        }
        break;
      case 'enemyKilled':
        if (e.boss) {
          this.sfxTone({ freq: 160, freqTo: 38, type: 'sine', dur: 0.95, gain: 0.42 });
          this.sfxTone({ freq: 90, freqTo: 40, type: 'sawtooth', dur: 0.7, gain: 0.14, lowpass: 500 });
          this.sfxNoise({ dur: 0.7, gain: 0.26, freq: 1400, freqTo: 160, q: 0.5, filterType: 'lowpass' });
          [62, 66, 69, 74].forEach((m, i) => {
            const fr = 440 * Math.pow(2, (m - 69) / 12);
            this.sfxTone({ freq: fr, type: 'triangle', dur: 0.4, gain: 0.07, delay: 0.14 + i * 0.07 });
          });
        } else if (this.throttle('kill', 32)) {
          const base = e.elite ? 300 : 250 + Math.random() * 120;
          this.sfxTone({ freq: base, freqTo: base * 0.38, type: 'triangle', dur: e.elite ? 0.14 : 0.08, gain: e.elite ? 0.13 : 0.075 });
          this.sfxNoise({ dur: 0.06, gain: e.elite ? 0.07 : 0.04, freq: 650 + Math.random() * 300, q: 0.9 });
        }
        break;
      case 'boltBounce':
        if (this.throttle('bounce', 50)) {
          this.sfxTone({ freq: 1050, freqTo: 1600, type: 'sine', dur: 0.07, gain: 0.035 });
        }
        break;
      case 'arrowFired':
        if (this.throttle('arrow', 65)) {
          this.sfxNoise({ dur: 0.04, gain: 0.045, freq: 3200, q: 2 });
          this.sfxTone({ freq: 1100, freqTo: 620, type: 'triangle', dur: 0.04, gain: 0.025 });
        }
        break;
      case 'ballistaFire':
        if (this.throttle('ballista', 90)) {
          this.sfxTone({ freq: 190, freqTo: 55, type: 'sawtooth', dur: 0.2, gain: 0.17, lowpass: 900 });
          this.sfxNoise({ dur: 0.14, gain: 0.08, freq: 900, freqTo: 300, q: 0.7 });
        }
        break;
      case 'chainLightning':
        if (this.throttle('chain', 90)) {
          this.sfxNoise({ dur: 0.17, gain: 0.11, freq: 2400, freqTo: 900, q: 0.7, filterType: 'highpass' });
          this.sfxTone({ freq: 1650, freqTo: 380, type: 'sawtooth', dur: 0.09, gain: 0.035 });
        }
        break;
      case 'flamePulse':
        if (this.throttle('flame', 240)) {
          this.sfxNoise({ dur: 0.32, gain: 0.055, freq: 900, freqTo: 280, q: 0.5, filterType: 'lowpass' });
        }
        break;
      case 'towerBuilt':
        if (!e.free) this.sfxTone({ freq: 200, freqTo: 110, type: 'triangle', dur: 0.14, gain: 0.16 });
        this.sfxTone({ freq: 523, type: 'triangle', dur: 0.13, gain: 0.08, delay: 0.07 });
        this.sfxTone({ freq: 784, type: 'triangle', dur: 0.18, gain: 0.08, delay: 0.14 });
        break;
      case 'towerUpgraded':
        [523, 659, 880].forEach((f, i) =>
          this.sfxTone({ freq: f, type: 'triangle', dur: 0.15, gain: 0.075, delay: 0.04 + i * 0.065 }));
        break;
      case 'warChestBought':
        this.sfxTone({ freq: 250, freqTo: 150, type: 'triangle', dur: 0.14, gain: 0.12 });
        [587, 740, 880, 1175].forEach((f, i) =>
          this.sfxTone({ freq: f, type: 'triangle', dur: 0.18, gain: 0.075, delay: 0.03 + i * 0.055 }));
        break;
      case 'towerSold':
        this.sfxTone({ freq: 600, freqTo: 320, type: 'triangle', dur: 0.14, gain: 0.07 });
        break;
      case 'playerHit':
        if (this.throttle('playerhit', 120)) {
          this.sfxTone({ freq: 150, freqTo: 55, type: 'sawtooth', dur: 0.22, gain: 0.18, lowpass: 800 });
          this.sfxNoise({ dur: 0.16, gain: 0.1, freq: 500, q: 0.5, filterType: 'lowpass' });
        }
        break;
      case 'heal':
        this.sfxTone({ freq: 523, type: 'sine', dur: 0.2, gain: 0.08 });
        this.sfxTone({ freq: 784, type: 'sine', dur: 0.3, gain: 0.08, delay: 0.1 });
        break;
      case 'hexCast':
        if (this.throttle('hex', 110)) {
          this.sfxTone({ freq: e.kind === 'hex' ? 600 : 380, freqTo: e.kind === 'hex' ? 900 : 520, type: 'sine', dur: 0.2, gain: 0.045 });
        }
        break;
      case 'hexHit':
        if (this.throttle('hexhit', 80)) {
          this.sfxNoise({ dur: 0.05, gain: 0.04, freq: 1300, q: 1.5 });
        }
        break;
      case 'enemyLeak':
        if (e.boss) {
          this.sfxTone({ freq: 110, freqTo: 30, type: 'sawtooth', dur: 1.0, gain: 0.3, lowpass: 500 });
          this.sfxNoise({ dur: 0.7, gain: 0.2, freq: 700, freqTo: 90, filterType: 'lowpass', q: 0.5 });
        } else if (this.throttle('leak', 100)) {
          this.sfxTone({ freq: 165, freqTo: 85, type: 'triangle', dur: 0.2, gain: 0.14 });
          this.sfxNoise({ dur: 0.15, gain: 0.08, freq: 260, q: 0.6, filterType: 'lowpass' });
        }
        break;
      case 'bossSpawn':
        this.sfxTone({ freq: 62, freqTo: 48, type: 'sawtooth', dur: 0.95, gain: 0.2, lowpass: 420, attack: 0.12 });
        this.sfxTone({ freq: 93, freqTo: 70, type: 'sawtooth', dur: 0.9, gain: 0.1, lowpass: 500, attack: 0.15 });
        this.sfxNoise({ dur: 0.8, gain: 0.08, freq: 300, freqTo: 1400, q: 0.7, filterType: 'bandpass', attack: 0.25 });
        break;
      case 'bossSummon':
        this.sfxTone({ freq: 260, freqTo: 110, type: 'sawtooth', dur: 0.25, gain: 0.09, lowpass: 900 });
        this.sfxNoise({ dur: 0.22, gain: 0.06, freq: 600, freqTo: 200, q: 0.8 });
        break;
      case 'bossTeleport':
        this.sfxTone({ freq: 1400, freqTo: 240, type: 'sine', dur: 0.26, gain: 0.08 });
        this.sfxNoise({ dur: 0.2, gain: 0.04, freq: 2200, freqTo: 700, q: 1 });
        break;
      case 'bossShockwave':
        this.sfxTone({ freq: 125, freqTo: 42, type: 'sine', dur: 0.42, gain: 0.3 });
        this.sfxNoise({ dur: 0.35, gain: 0.15, freq: 420, freqTo: 110, filterType: 'lowpass', q: 0.5 });
        break;
      case 'bossEnrage':
        this.sfxTone({ freq: 85, freqTo: 190, type: 'sawtooth', dur: 0.55, gain: 0.16, lowpass: 700 });
        break;
      case 'waveStart':
        if (!e.boss) this.hornSting();
        break;
      case 'waveCleared':
        if (!e.boss) {
          [72, 76, 79].forEach((m, i) => {
            const f = 440 * Math.pow(2, (m - 69) / 12);
            this.sfxTone({ freq: f, type: 'triangle', dur: 0.2, gain: 0.06, delay: i * 0.07 });
          });
        }
        break;
      case 'comboMilestone':
        if (this.throttle('combo', 120)) {
          [880, 1108].forEach((f, i) =>
            this.sfxTone({ freq: f, type: 'square', dur: 0.09, gain: 0.035, delay: i * 0.055, lowpass: 3000 }));
        }
        break;
      case 'wrathTrigger':
        this.sfxNoise({ dur: 0.5, gain: 0.18, freq: 300, freqTo: 3200, q: 0.6, filterType: 'bandpass', attack: 0.1 });
        this.sfxTone({ freq: 58, freqTo: 30, type: 'sine', dur: 1.0, gain: 0.38, delay: 0.16 });
        this.sfxTone({ freq: 700, freqTo: 1700, type: 'sawtooth', dur: 0.45, gain: 0.05, lowpass: 2400, attack: 0.1 });
        break;
      case 'wrathStrike':
        if (this.throttle('smite', 34)) {
          const f = 780 + Math.random() * 260;
          this.sfxTone({ freq: f * 1.7, freqTo: f * 0.7, type: 'sine', dur: 0.22, gain: e.boss ? 0.15 : 0.06 });
          this.sfxNoise({ dur: 0.16, gain: e.boss ? 0.15 : 0.075, freq: 1800, freqTo: 420, q: 0.7, filterType: 'bandpass' });
          if (e.boss) this.sfxTone({ freq: 90, freqTo: 40, type: 'sine', dur: 0.5, gain: 0.3 });
        }
        break;
      case 'boonChosen':
        [523, 659, 784, 1047].forEach((f, i) =>
          this.sfxTone({ freq: f, type: 'triangle', dur: 0.24, gain: 0.075, delay: i * 0.07 }));
        this.sfxNoise({ dur: 0.5, gain: 0.025, freq: 5200, q: 0.8, filterType: 'highpass', attack: 0.1 });
        break;
      default:
        break;
    }
  }
}
