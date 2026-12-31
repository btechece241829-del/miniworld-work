/**
 * Distance-aware procedural spatial Web Audio engine for Galerie.
 * Uses zero external audio files — every sound is synthesized live via the Web Audio API
 * (engine RPM hum, tire rolling noise, speed-bump thumps, surface-aware footsteps,
 * evening wind, subtle dusk chimes, indoor gallery air, ticket handover, scanner beeps,
 * automatic sliding glass gate servo, and NPC greetings).
 */

export type FootstepSurface = 'marble' | 'stone' | 'asphalt' | 'grass';

function createNoiseBuffer(ctx: AudioContext, seconds = 2.0): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    // Slightly softened pinkish rolloff for natural wind/tire/road noise
    last = (last + 0.04 * white) / 1.04;
    data[i] = white * 0.45 + last * 1.45;
  }
  return buffer;
}

class SpatialCampusAudio {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private masterGain: GainNode | null = null;

  // Continuous engine + road bed
  private engineOscA: OscillatorNode | null = null;
  private engineOscB: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private tireNoise: AudioBufferSourceNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private tireGain: GainNode | null = null;
  private screechNoise: AudioBufferSourceNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;
  private screechOsc: OscillatorNode | null = null;
  private screechOscGain: GainNode | null = null;

  // Continuous outdoor wind vs indoor gallery quiet room-tone
  private windNoise: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  // Continuous distance-attenuated fountain & cascade water murmur
  private waterNoise: AudioBufferSourceNode | null = null;
  private waterFilter: BiquadFilterNode | null = null;
  private waterGain: GainNode | null = null;

  private initialized = false;
  private enabled = true;
  private masterVolume = 0.85;
  private lastBirdTime = 0;
  private activeWildlifeVoices = 0;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public getMasterVolume(): number {
    return this.masterVolume;
  }

  public setMasterVolume(vol: number): number {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.masterGain) {
      const target = this.enabled ? this.masterVolume : 0.0001;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    }
    if (this.masterVolume > 0 && !this.enabled) {
      this.enabled = true;
    }
    this.ensureInitialized();
    return this.masterVolume;
  }

  public setEnabled(on: boolean): boolean {
    this.enabled = on;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(on ? this.masterVolume : 0.0001, this.ctx.currentTime, 0.14);
    }
    if (on) {
      this.ensureInitialized();
    }
    return this.enabled;
  }

  public toggle(): boolean {
    return this.setEnabled(!this.enabled);
  }

  /**
   * Safely initializes or resumes the AudioContext after a user interaction.
   */
  public ensureInitialized(): void {
    if (typeof window === 'undefined') return;
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const master = ctx.createGain();
    master.gain.setValueAtTime(this.enabled ? this.masterVolume : 0.0001, ctx.currentTime);
    master.connect(ctx.destination);
    this.masterGain = master;

    const noise = createNoiseBuffer(ctx, 2.5);
    this.noiseBuf = noise;

    // 1. Luxury coupe engine harmonic hum
    const engOscA = ctx.createOscillator();
    engOscA.type = 'sawtooth';
    engOscA.frequency.setValueAtTime(52, ctx.currentTime);

    const engOscB = ctx.createOscillator();
    engOscB.type = 'triangle';
    engOscB.frequency.setValueAtTime(104, ctx.currentTime);

    const engFilter = ctx.createBiquadFilter();
    engFilter.type = 'lowpass';
    engFilter.frequency.setValueAtTime(160, ctx.currentTime);
    engFilter.Q.setValueAtTime(1.8, ctx.currentTime);

    const engGain = ctx.createGain();
    engGain.gain.setValueAtTime(0.0001, ctx.currentTime);

    engOscA.connect(engFilter);
    engOscB.connect(engFilter);
    engFilter.connect(engGain);
    engGain.connect(master);
    engOscA.start();
    engOscB.start();

    this.engineOscA = engOscA;
    this.engineOscB = engOscB;
    this.engineFilter = engFilter;
    this.engineGain = engGain;

    // 2. Tire/asphalt road rolling friction
    const tireSrc = ctx.createBufferSource();
    tireSrc.buffer = noise;
    tireSrc.loop = true;

    const tireFilter = ctx.createBiquadFilter();
    tireFilter.type = 'bandpass';
    tireFilter.frequency.setValueAtTime(420, ctx.currentTime);
    tireFilter.Q.setValueAtTime(0.7, ctx.currentTime);

    const tireGain = ctx.createGain();
    tireGain.gain.setValueAtTime(0.0001, ctx.currentTime);

    tireSrc.connect(tireFilter);
    tireFilter.connect(tireGain);
    tireGain.connect(master);
    tireSrc.start();

    this.tireNoise = tireSrc;
    this.tireFilter = tireFilter;
    this.tireGain = tireGain;

    // 2b. Tire drift screech (resonant bandpass rubber-on-asphalt + subtle harmonic)
    const screechSrc = ctx.createBufferSource();
    screechSrc.buffer = noise;
    screechSrc.loop = true;

    const screechFilter = ctx.createBiquadFilter();
    screechFilter.type = 'bandpass';
    screechFilter.frequency.setValueAtTime(1650, ctx.currentTime);
    screechFilter.Q.setValueAtTime(8.5, ctx.currentTime);

    const screechGain = ctx.createGain();
    screechGain.gain.setValueAtTime(0.0001, ctx.currentTime);

    screechSrc.connect(screechFilter);
    screechFilter.connect(screechGain);
    screechGain.connect(master);
    screechSrc.start();

    const screechOsc = ctx.createOscillator();
    screechOsc.type = 'triangle';
    screechOsc.frequency.setValueAtTime(1240, ctx.currentTime);
    const screechOscGain = ctx.createGain();
    screechOscGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    screechOsc.connect(screechOscGain);
    screechOscGain.connect(screechFilter);
    screechOsc.start();

    this.screechNoise = screechSrc;
    this.screechFilter = screechFilter;
    this.screechGain = screechGain;
    this.screechOsc = screechOsc;
    this.screechOscGain = screechOscGain;

    // 3. Soft evening breeze (attenuates gently inside the museum)
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noise;
    windSrc.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.setValueAtTime(280, ctx.currentTime);

    const windGain = ctx.createGain();
    windGain.gain.setValueAtTime(0.0001, ctx.currentTime);

    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    windSrc.start();

    this.windNoise = windSrc;
    this.windFilter = windFilter;
    this.windGain = windGain;

    // 4. Fountain & stepped water channel murmur (distance-attenuated outdoors)
    const waterSrc = ctx.createBufferSource();
    waterSrc.buffer = noise;
    waterSrc.loop = true;

    const waterFilter = ctx.createBiquadFilter();
    waterFilter.type = 'bandpass';
    waterFilter.frequency.setValueAtTime(1150, ctx.currentTime);
    waterFilter.Q.setValueAtTime(0.65, ctx.currentTime);

    const waterGain = ctx.createGain();
    waterGain.gain.setValueAtTime(0.0001, ctx.currentTime);

    waterSrc.connect(waterFilter);
    waterFilter.connect(waterGain);
    waterGain.connect(master);
    waterSrc.start();

    this.waterNoise = waterSrc;
    this.waterFilter = waterFilter;
    this.waterGain = waterGain;

    this.initialized = true;
  }

  /**
   * Called each frame from the 3D scene to keep continuous audio smoothly coupled
   * to vehicle speed, indoor/outdoor location, and gentle evening atmosphere.
   */
  public updateContinuous(params: {
    time: number;
    isDriving: boolean;
    vehicleSpeed: number; // m/s
    isIndoors: boolean;
    waterProximity?: number; // 0..1 nearest fountain/cascade proximity
    driftIntensity?: number; // 0..1 rear-tire lateral slip intensity
  }): void {
    if (!this.initialized || !this.ctx || !this.enabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const absSpeed = Math.abs(params.vehicleSpeed);
    const speedRatio = Math.min(1, absSpeed / 18.5);
    const drift = params.isDriving ? Math.max(0, Math.min(1, params.driftIntensity ?? 0)) : 0;

    if (this.engineOscA && this.engineOscB && this.engineFilter && this.engineGain) {
      const targetGain = params.isDriving ? 0.032 + speedRatio * 0.068 + drift * 0.022 : 0.0001;
      const baseHz =
        48 +
        speedRatio * 96 +
        drift * 28 +
        (params.isDriving ? Math.sin(params.time * 22) * 0.6 : 0);
      this.engineOscA.frequency.setTargetAtTime(baseHz, now, 0.08);
      this.engineOscB.frequency.setTargetAtTime(baseHz * 1.98, now, 0.08);
      this.engineFilter.frequency.setTargetAtTime(140 + speedRatio * 480 + drift * 180, now, 0.09);
      this.engineGain.gain.setTargetAtTime(targetGain, now, 0.14);
    }

    if (this.tireFilter && this.tireGain) {
      const targetTire =
        params.isDriving && absSpeed > 0.35
          ? 0.015 + speedRatio * 0.085 + drift * 0.055
          : 0.0001;
      this.tireFilter.frequency.setTargetAtTime(280 + speedRatio * 560 + drift * 320, now, 0.1);
      this.tireGain.gain.setTargetAtTime(targetTire, now, 0.12);
    }

    if (this.screechFilter && this.screechGain && this.screechOsc && this.screechOscGain) {
      const active = drift > 0.08 && absSpeed > 1.8;
      const targetScreech = active ? Math.min(0.068, (drift - 0.06) * 0.072) : 0.0001;
      const squealHz =
        1420 +
        drift * 460 +
        speedRatio * 240 +
        Math.sin(params.time * 13.7) * 58 +
        Math.sin(params.time * 29.1) * 24;
      this.screechFilter.frequency.setTargetAtTime(squealHz, now, 0.05);
      this.screechGain.gain.setTargetAtTime(targetScreech, now, active ? 0.05 : 0.1);
      this.screechOsc.frequency.setTargetAtTime(squealHz * 0.84, now, 0.05);
      this.screechOscGain.gain.setTargetAtTime(active ? 0.18 + drift * 0.22 : 0.0001, now, 0.06);
    }

    if (this.windFilter && this.windGain) {
      const windLevel = params.isIndoors ? 0.006 : 0.024 + Math.sin(params.time * 0.24) * 0.008;
      this.windFilter.frequency.setTargetAtTime(params.isIndoors ? 160 : 320 + Math.sin(params.time * 0.3) * 80, now, 0.35);
      this.windGain.gain.setTargetAtTime(windLevel, now, 0.35);
    }

    if (this.waterFilter && this.waterGain) {
      const prox = params.isIndoors ? 0 : Math.max(0, Math.min(1, params.waterProximity ?? 0));
      const targetWater = prox > 0.01 ? 0.002 + prox * 0.032 : 0.0001;
      this.waterFilter.frequency.setTargetAtTime(
        920 + Math.sin(params.time * 1.7) * 140 + prox * 380,
        now,
        0.22
      );
      this.waterGain.gain.setTargetAtTime(targetWater, now, 0.25);
    }

    // Subtle distant ambient dusk note only if no close-range 3D birds vocalized recently
    if (!params.isIndoors && params.time - this.lastBirdTime > 16.0) {
      this.lastBirdTime = params.time + Math.random() * 6;
      this.playDuskChirp();
    }
  }

  private playDuskChirp(): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const startF = 1850 + Math.random() * 650;
    osc.frequency.setValueAtTime(startF, now);
    osc.frequency.exponentialRampToValueAtTime(startF * 1.28, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(startF * 0.94, now + 0.21);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.011, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  /**
   * Distance-attenuated, stereo-panned avian call triggered by real 3D birds outdoors.
   */
  public playBirdCall(
    species: 'robin' | 'bluetit' | 'blackbird' | 'dove',
    dx: number,
    dy: number,
    dz: number,
    listenerYaw: number
  ): void {
    if (!this.ctx || !this.masterGain || !this.enabled || this.ctx.state !== 'running') return;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 34 || this.activeWildlifeVoices >= 4) return;

    this.lastBirdTime = performance.now() * 0.001;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const atten = Math.pow(Math.max(0, 1 - dist / 34), 1.65);
    const volScale = 0.012 + atten * 0.048;

    // Listener right vector in XZ plane (+X when yaw=0)
    const rightX = Math.cos(listenerYaw);
    const rightZ = -Math.sin(listenerYaw);
    const pan = Math.max(-0.88, Math.min(0.88, (dx * rightX + dz * rightZ) / Math.max(4.5, dist)));

    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.setValueAtTime(pan, now);
      panner.connect(this.masterGain);
    }
    const dest: AudioNode = panner ?? this.masterGain;

    this.activeWildlifeVoices++;
    const notes =
      species === 'robin'
        ? [
            { f0: 2780, f1: 3420, t: 0, d: 0.11 },
            { f0: 3320, f1: 2650, t: 0.14, d: 0.12 },
            { f0: 2940, f1: 3680, t: 0.30, d: 0.13 },
          ]
        : species === 'bluetit'
          ? [
              { f0: 4100, f1: 4680, t: 0, d: 0.075 },
              { f0: 4250, f1: 4820, t: 0.10, d: 0.075 },
              { f0: 3920, f1: 3250, t: 0.21, d: 0.14 },
            ]
          : species === 'blackbird'
            ? [
                { f0: 1920, f1: 2240, t: 0, d: 0.18 },
                { f0: 2180, f1: 1790, t: 0.20, d: 0.22 },
                { f0: 1760, f1: 1580, t: 0.45, d: 0.26 },
              ]
            : [
                { f0: 540, f1: 635, t: 0, d: 0.22 },
                { f0: 615, f1: 525, t: 0.27, d: 0.28 },
              ];

    let maxStop = 0.4;
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = species === 'dove' ? 'triangle' : 'sine';
      const st = now + n.t;
      osc.frequency.setValueAtTime(n.f0, st);
      osc.frequency.exponentialRampToValueAtTime(n.f1, st + n.d);

      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(volScale * (species === 'dove' ? 0.8 : 1.0), st + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, st + n.d + 0.02);

      osc.connect(g);
      g.connect(dest);
      osc.start(st);
      osc.stop(st + n.d + 0.04);
      if (n.t + n.d + 0.04 > maxStop) maxStop = n.t + n.d + 0.04;
    }

    window.setTimeout(() => {
      this.activeWildlifeVoices = Math.max(0, this.activeWildlifeVoices - 1);
      panner?.disconnect();
    }, Math.ceil((maxStop + 0.06) * 1000));
  }

  /**
   * Stereo-panned water splash & underwater bubble plop synchronized with fish jump exit/re-entry.
   */
  public playFishJumpSplash(
    dx: number,
    dz: number,
    listenerYaw: number,
    intensity = 0.85
  ): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuf || !this.enabled || this.ctx.state !== 'running') return;
    const dist = Math.hypot(dx, dz);
    if (dist > 28) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const atten = Math.pow(Math.max(0, 1 - dist / 28), 1.55) * Math.max(0.3, Math.min(1.2, intensity));
    if (atten < 0.04) return;

    const rightX = Math.cos(listenerYaw);
    const rightZ = -Math.sin(listenerYaw);
    const pan = Math.max(-0.88, Math.min(0.88, (dx * rightX + dz * rightZ) / Math.max(3.5, dist)));
    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panner) {
      panner.pan.setValueAtTime(pan, now);
      panner.connect(this.masterGain);
    }
    const dest: AudioNode = panner ?? this.masterGain;

    // 1. Hollow water plop bubble sweep
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210 + Math.random() * 60, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.075);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.14);
    oscGain.gain.setValueAtTime(0.0001, now);
    oscGain.gain.exponentialRampToValueAtTime(0.075 * atten, now + 0.014);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(oscGain);
    oscGain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.18);

    // 2. Aerated water spray burst
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1650, now);
    filter.frequency.exponentialRampToValueAtTime(620, now + 0.28);
    filter.Q.setValueAtTime(0.95, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.0001, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.095 * atten, now + 0.018);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);

    src.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(dest);
    src.start(now, Math.random() * 1.4, 0.34);

    if (panner) {
      window.setTimeout(() => panner.disconnect(), 420);
    }
  }

  public playFootstep(surface: FootstepSurface, running: boolean): void {
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain || !this.noiseBuf || !this.enabled) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    const vol = running ? 0.075 : 0.042;
    if (surface === 'marble') {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1150 + Math.random() * 240, now);
      filter.Q.setValueAtTime(2.6, now);
    } else if (surface === 'stone') {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(760 + Math.random() * 180, now);
      filter.Q.setValueAtTime(1.6, now);
    } else if (surface === 'grass') {
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(420 + Math.random() * 120, now);
    } else {
      // crisp asphalt tap
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(640 + Math.random() * 160, now);
      filter.Q.setValueAtTime(1.1, now);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(vol, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (surface === 'grass' ? 0.095 : 0.065));

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, Math.random() * 1.4, 0.12);
  }

  public playSpeedBumpThump(intensity = 0.7): void {
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(98, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.12);

    const amp = Math.min(0.28, 0.08 + intensity * 0.18);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(amp, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playCarDoor(): void {
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.13);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.18, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playNpcGreeting(role: 'employee' | 'guard'): void {
    if (!this.ctx || !this.masterGain || !this.enabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const notes = role === 'employee' ? [523.25, 659.25] : [392.0, 493.88];
    notes.forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.09);
      g.gain.setValueAtTime(0.0001, now + i * 0.09);
      g.gain.exponentialRampToValueAtTime(0.032, now + i * 0.09 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.09 + 0.28);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.3);
    });
  }

  public playTicketIssued(): void {
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const st = now + i * 0.085;
      osc.frequency.setValueAtTime(freq, st);
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(0.08, st + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.38);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(st);
      osc.stop(st + 0.4);
    });
  }

  public playScanApproved(): void {
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    [880, 1174.66].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const st = now + i * 0.11;
      osc.frequency.setValueAtTime(freq, st);
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(0.11, st + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.18);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(st);
      osc.stop(st + 0.2);
    });
    this.playGateSlide();
  }

  public playScanDenied(): void {
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    [220, 180].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(520, now);
      const st = now + i * 0.14;
      osc.frequency.setValueAtTime(freq, st);
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(0.08, st + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.12);
      osc.connect(filter);
      filter.connect(g);
      g.connect(this.masterGain);
      osc.start(st);
      osc.stop(st + 0.14);
    });
  }

  public playGateSlide(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuf || !this.enabled) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(340, now + 0.12);
    filter.frequency.exponentialRampToValueAtTime(220, now + 1.15);
    filter.Q.setValueAtTime(2.4, now + 0.12);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now + 0.12);
    g.gain.exponentialRampToValueAtTime(0.055, now + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.25);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now + 0.12, 0.2, 1.2);
  }

  public playPuppyBark(distance = 0): void {
    if (!this.ctx || !this.masterGain || !this.enabled || this.ctx.state !== 'running') return;
    if (distance > 20) return;
    const atten = Math.max(0.08, 1 - distance / 20);
    const vol = 0.055 * atten;
    const now = this.ctx.currentTime;

    // Gentle soft double puppy yip-woof (friendly, never harsh or loud)
    [0, 0.19].forEach((offset, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const st = now + offset;
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const baseF = idx === 0 ? 390 : 440;
      osc.frequency.setValueAtTime(baseF * 0.85, st);
      osc.frequency.exponentialRampToValueAtTime(baseF * 1.18, st + 0.03);
      osc.frequency.exponentialRampToValueAtTime(baseF * 0.56, st + 0.125);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1100, st);
      filter.frequency.exponentialRampToValueAtTime(420, st + 0.13);

      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(vol * (idx === 0 ? 1 : 0.72), st + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.135);

      osc.connect(filter);
      filter.connect(g);
      g.connect(this.masterGain);
      osc.start(st);
      osc.stop(st + 0.15);
    });
  }

  public playPuppyHappyChirp(): void {
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain || !this.enabled || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.085);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.17);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.036, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }
}

export const spatialAudio = new SpatialCampusAudio();
