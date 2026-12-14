// Procedural Web Audio API synthesizer for ambient wind/water, footsteps, hydraulics, klaxons, and nuclear detonation

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private masterVolume = 0.65;
  private sirensEnabled = true;
  private ambientEnabled = true;
  private initialized = false;
  private lastStepTime = 0;
  private sirenOscA: OscillatorNode | null = null;
  private sirenOscB: OscillatorNode | null = null;
  private sirenLfo: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;

  public init(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;
      this.masterGain.connect(this.ctx.destination);

      // Generate 3-second white/pink noise buffer for wind, water, exhaust, blast
      const sampleRate = this.ctx.sampleRate;
      const length = sampleRate * 3;
      this.noiseBuffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      let b0 = 0,
        b1 = 0,
        b2 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.963 * b1 + white * 0.2965164;
        b2 = 0.57 * b2 + white * 1.0526913;
        data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.18;
      }

      // Continuous subtle ambient wind loop
      const windSource = this.ctx.createBufferSource();
      windSource.buffer = this.noiseBuffer;
      windSource.loop = true;

      const windFilter = this.ctx.createBiquadFilter();
      windFilter.type = 'lowpass';
      windFilter.frequency.value = 340;

      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = this.ambientEnabled ? 0.09 : 0;

      windSource.connect(windFilter);
      windFilter.connect(this.windGain);
      this.windGain.connect(this.masterGain);
      windSource.start();

      this.initialized = true;
    } catch {
      // AudioContext unavailable in headless / restricted environments
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.stopLaunchSiren();
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : this.masterVolume,
        this.ctx.currentTime,
        0.04,
      );
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMasterVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(
        this.masterVolume,
        this.ctx.currentTime,
        0.04,
      );
    }
  }

  public setSirensEnabled(enabled: boolean): void {
    this.sirensEnabled = enabled;
    if (!enabled) {
      this.stopLaunchSiren();
    }
  }

  public setAmbientEnabled(enabled: boolean): void {
    this.ambientEnabled = enabled;
    if (this.windGain && this.ctx) {
      this.windGain.gain.setTargetAtTime(
        enabled ? 0.09 : 0,
        this.ctx.currentTime,
        0.12,
      );
    }
  }

  public setIndoorAttenuation(indoor: boolean): void {
    if (!this.windGain || !this.ctx) return;
    const base = this.ambientEnabled ? (indoor ? 0.015 : 0.09) : 0;
    this.windGain.gain.setTargetAtTime(base, this.ctx.currentTime, 0.15);
  }

  public playFootstep(surface: 'grass' | 'concrete' | 'water'): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastStepTime < 0.34) return;
    this.lastStepTime = now;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    if (surface === 'grass') {
      filter.type = 'bandpass';
      filter.frequency.value = 1150 + Math.random() * 250;
      filter.Q.value = 1.2;
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    } else if (surface === 'water') {
      filter.type = 'bandpass';
      filter.frequency.value = 650 + Math.random() * 200;
      filter.Q.value = 0.9;
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    } else {
      filter.type = 'lowpass';
      filter.frequency.value = 520 + Math.random() * 120;
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    }

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, Math.random() * 1.5, 0.24);
  }

  public playDoorHydraulic(opening: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    // Hydraulic hiss
    const hiss = this.ctx.createBufferSource();
    hiss.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(opening ? 900 : 650, now);
    bp.frequency.linearRampToValueAtTime(opening ? 1400 : 420, now + 1.1);
    bp.Q.value = 2.0;

    const hissGain = this.ctx.createGain();
    hissGain.gain.setValueAtTime(0.001, now);
    hissGain.gain.linearRampToValueAtTime(0.16, now + 0.15);
    hissGain.gain.exponentialRampToValueAtTime(0.001, now + 1.4);

    hiss.connect(bp);
    bp.connect(hissGain);
    hissGain.connect(this.masterGain);
    hiss.start(now, 0, 1.45);

    // Heavy mechanical lock thud
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.28);

    const thudGain = this.ctx.createGain();
    thudGain.gain.setValueAtTime(0.28, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);

    osc.connect(thudGain);
    thudGain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.35);
  }

  public playKeypadBeep(freq = 880, duration = 0.08): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  public playKlaxon(): void {
    if (!this.ctx || !this.masterGain || this.muted || !this.sirensEnabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.linearRampToValueAtTime(310, now + 0.42);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1100;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.5);
  }

  public startLaunchSiren(): void {
    if (!this.ctx || !this.masterGain || this.muted || !this.sirensEnabled || this.sirenOscA) return;
    const now = this.ctx.currentTime;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.17, now + 0.35);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 680;
    filter.Q.value = 1.4;

    // Dual detuned sawtooth/triangle oscillators swept by a 0.55 Hz LFO for classic air-raid nuclear siren
    const oscA = this.ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.setValueAtTime(560, now);

    const oscB = this.ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.setValueAtTime(280, now);

    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.55, now);

    const lfoDepthA = this.ctx.createGain();
    lfoDepthA.gain.setValueAtTime(220, now);
    const lfoDepthB = this.ctx.createGain();
    lfoDepthB.gain.setValueAtTime(110, now);

    lfo.connect(lfoDepthA);
    lfoDepthA.connect(oscA.frequency);
    lfo.connect(lfoDepthB);
    lfoDepthB.connect(oscB.frequency);

    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    oscA.start(now);
    oscB.start(now);
    lfo.start(now);

    this.sirenOscA = oscA;
    this.sirenOscB = oscB;
    this.sirenLfo = lfo;
    this.sirenGain = gain;
  }

  public stopLaunchSiren(): void {
    if (!this.ctx || !this.sirenOscA) return;
    const now = this.ctx.currentTime;
    try {
      this.sirenGain?.gain.setTargetAtTime(0.0001, now, 0.08);
      this.sirenOscA.stop(now + 0.25);
      this.sirenOscB?.stop(now + 0.25);
      this.sirenLfo?.stop(now + 0.25);
    } catch {
      // Ignore already-stopped nodes
    }
    this.sirenOscA = null;
    this.sirenOscB = null;
    this.sirenLfo = null;
    this.sirenGain = null;
  }

  public playRocketIgnition(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const roar = this.ctx.createBufferSource();
    roar.buffer = this.noiseBuffer;
    roar.loop = true;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(140, now);
    lp.frequency.exponentialRampToValueAtTime(920, now + 1.8);
    lp.frequency.exponentialRampToValueAtTime(180, now + 8.5);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.55, now + 1.2);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 9.0);

    roar.connect(lp);
    lp.connect(gain);
    gain.connect(this.masterGain);
    roar.start(now);
    roar.stop(now + 9.2);
  }

  public playNuclearDetonation(attenuated: boolean): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const scale = attenuated ? 0.42 : 0.95;

    // Sub-bass shockwave thump
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(90, now);
    sub.frequency.exponentialRampToValueAtTime(22, now + 2.4);

    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.75 * scale, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 3.2);

    sub.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 3.3);

    // Rolling thunder / blast roar
    const blast = this.ctx.createBufferSource();
    blast.buffer = this.noiseBuffer;
    blast.loop = true;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(attenuated ? 420 : 1800, now);
    lp.frequency.exponentialRampToValueAtTime(110, now + 5.5);

    const blastGain = this.ctx.createGain();
    blastGain.gain.setValueAtTime(0.001, now);
    blastGain.gain.linearRampToValueAtTime(0.65 * scale, now + 0.08);
    blastGain.gain.exponentialRampToValueAtTime(0.001, now + 6.0);

    blast.connect(lp);
    lp.connect(blastGain);
    blastGain.connect(this.masterGain);
    blast.start(now);
    blast.stop(now + 6.1);
  }

  public dispose(): void {
    this.stopLaunchSiren();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}

export const soundEngine = new SoundEngine();
