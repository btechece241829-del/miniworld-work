export interface DJTrackInfo {
  id: string;
  title: string;
  artist: string;
  genre: 'House' | 'Techno' | 'Synthwave' | 'Trance' | 'Ambient';
  bpm: number;
}

export const INITIAL_DJ_PLAYLIST: DJTrackInfo[] = [
  { id: 'track-1', title: 'Neon Horizon (Club Mix)', artist: 'Pradip Sound Labs', genre: 'House', bpm: 124 },
  { id: 'track-2', title: 'Cybernetic Pulse', artist: 'Aetheris', genre: 'Techno', bpm: 130 },
  { id: 'track-3', title: 'Midnight Boulevard', artist: 'Kavinsky Vibe', genre: 'Synthwave', bpm: 118 },
  { id: 'track-4', title: 'Stellar Odyssey', artist: 'Celestial Groove', genre: 'Trance', bpm: 135 },
  { id: 'track-5', title: 'Ambient Atrium Resonance', artist: 'Galerie Soundscape', genre: 'Ambient', bpm: 95 },
];

class DJAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private panner: PannerNode | null = null;
  private analyser: AnalyserNode | null = null;
  private isRunning = false;
  private currentTrackId = 'track-1';
  private bassGain: GainNode | null = null;
  private filterNode: BiquadFilterNode | null = null;
  private timer: number | null = null;
  private step = 0;
  private currentBpm = 124;
  private volume = 0.8;
  private bassLevel = 1.0;
  private isPersonalMode = false;
  private crossfader = 0.5; // 0 = Deck A, 1 = Deck B
  private analyserBuffer: Uint8Array<ArrayBuffer> | null = null;
  private hiHatNoiseBuffer: AudioBuffer | null = null;
  private washNoiseBuffer: AudioBuffer | null = null;

  public initialize() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.volume;

    this.bassGain = this.ctx.createGain();
    this.bassGain.gain.value = this.bassLevel;

    this.filterNode = this.ctx.createBiquadFilter();
    this.filterNode.type = 'lowpass';
    this.filterNode.frequency.value = 4000;

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyserBuffer = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

    // Pre-bake reusable white noise buffers once (avoids 8 AudioBuffer allocations/sec)
    const hhLen = Math.max(1, Math.floor(this.ctx.sampleRate * 0.05));
    this.hiHatNoiseBuffer = this.ctx.createBuffer(1, hhLen, this.ctx.sampleRate);
    const hhData = this.hiHatNoiseBuffer.getChannelData(0);
    for (let i = 0; i < hhLen; i++) hhData[i] = Math.random() * 2 - 1;

    const washLen = Math.max(1, Math.floor(this.ctx.sampleRate * 0.8));
    this.washNoiseBuffer = this.ctx.createBuffer(1, washLen, this.ctx.sampleRate);
    const washData = this.washNoiseBuffer.getChannelData(0);
    for (let i = 0; i < washLen; i++) washData[i] = Math.random() * 2 - 1;

    if (this.ctx.createPanner) {
      this.panner = this.ctx.createPanner();
      this.panner.panningModel = 'HRTF';
      this.panner.distanceModel = 'inverse';
      this.panner.refDistance = 3.5;
      this.panner.maxDistance = 24.0;
      this.panner.rolloffFactor = 1.25;

      this.masterGain.connect(this.bassGain);
      this.bassGain.connect(this.filterNode);
      this.filterNode.connect(this.panner);
      this.panner.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    } else {
      this.masterGain.connect(this.bassGain);
      this.bassGain.connect(this.filterNode);
      this.filterNode.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }
  }

  public setPersonalMode(personal: boolean) {
    this.isPersonalMode = personal;
  }

  public setCrossfader(val: number) {
    this.crossfader = Math.max(0, Math.min(1, val));
  }

  public setVolume(val: number) {
    this.volume = Math.max(0, Math.min(1, val));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
    }
  }

  public setBass(val: number) {
    this.bassLevel = Math.max(0, Math.min(2, val));
    if (this.bassGain && this.ctx) {
      this.bassGain.gain.setTargetAtTime(this.bassLevel, this.ctx.currentTime, 0.05);
    }
  }

  public playTrack(trackId: string, bpm = 124) {
    this.initialize();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.currentTrackId = trackId;
    this.currentBpm = bpm;
    this.isRunning = true;
    if (this.timer !== null) {
      window.clearInterval(this.timer);
    }
    const intervalMs = (60 / this.currentBpm / 4) * 1000;
    this.step = 0;
    this.timer = window.setInterval(() => {
      this.onTick();
    }, intervalMs);
  }

  public stop() {
    this.isRunning = false;
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  public updatePosition(listenerX: number, listenerZ: number, djX = 26.0, djZ = 48.0) {
    if (!this.panner || !this.ctx) return;
    if (this.isPersonalMode) {
      // In personal mode, audio is positioned right at listener (no spatial dropoff)
      this.panner.positionX.setTargetAtTime(listenerX, this.ctx.currentTime, 0.05);
      this.panner.positionY.setTargetAtTime(1.6, this.ctx.currentTime, 0.05);
      this.panner.positionZ.setTargetAtTime(listenerZ, this.ctx.currentTime, 0.05);
      return;
    }
    this.panner.positionX.setTargetAtTime(djX, this.ctx.currentTime, 0.1);
    this.panner.positionY.setTargetAtTime(1.2, this.ctx.currentTime, 0.1);
    this.panner.positionZ.setTargetAtTime(djZ, this.ctx.currentTime, 0.1);

    if (this.ctx.listener) {
      if (typeof this.ctx.listener.positionX?.setTargetAtTime === 'function') {
        this.ctx.listener.positionX.setTargetAtTime(listenerX, this.ctx.currentTime, 0.1);
        this.ctx.listener.positionY.setTargetAtTime(1.6, this.ctx.currentTime, 0.1);
        this.ctx.listener.positionZ.setTargetAtTime(listenerZ, this.ctx.currentTime, 0.1);
      }
    }
  }

  public triggerSoundEffect(kind: 'airhorn' | 'laser' | 'drop' | 'wash') {
    this.initialize();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    if (kind === 'airhorn') {
      const freqs = [466.16, 554.37, 622.25]; // B-flat minor dancehall chord
      freqs.forEach((f) => {
        const osc = this.ctx!.createOscillator();
        const g = this.ctx!.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, now);
        g.gain.setValueAtTime(0.3, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        osc.connect(g);
        g.connect(this.masterGain!);
        osc.start(now);
        osc.stop(now + 0.45);
      });
    } else if (kind === 'laser') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(1800, now);
      osc.frequency.exponentialRampToValueAtTime(150, now + 0.28);
      g.gain.setValueAtTime(0.4, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.3);
    } else if (kind === 'drop') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.65);
      g.gain.setValueAtTime(0.7, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.7);
    } else if (kind === 'wash') {
      if (!this.washNoiseBuffer) return;
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.washNoiseBuffer;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.Q.value = 3.5;
      filt.frequency.setValueAtTime(400, now);
      filt.frequency.exponentialRampToValueAtTime(3200, now + 0.75);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.45, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
      noise.connect(filt);
      filt.connect(g);
      g.connect(this.masterGain);
      noise.start(now);
    }
  }

  public getAudioIntensity(): { bass: number; mid: number; treble: number } {
    if (!this.analyser || !this.isRunning) return { bass: 0.1, mid: 0.1, treble: 0.1 };
    if (!this.analyserBuffer || this.analyserBuffer.length !== this.analyser.frequencyBinCount) {
      this.analyserBuffer = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
    }
    const data = this.analyserBuffer;
    this.analyser.getByteFrequencyData(data);
    let bassSum = 0;
    let midSum = 0;
    let trebleSum = 0;
    const binCount = data.length;
    for (let i = 0; i < binCount; i++) {
      if (i < binCount * 0.15) bassSum += data[i];
      else if (i < binCount * 0.6) midSum += data[i];
      else trebleSum += data[i];
    }
    return {
      bass: bassSum / (binCount * 0.15 * 255),
      mid: midSum / (binCount * 0.45 * 255),
      treble: trebleSum / (binCount * 0.4 * 255),
    };
  }

  private onTick() {
    if (!this.ctx || !this.masterGain || !this.isRunning) return;
    const now = this.ctx.currentTime;
    const s = this.step % 16;

    // 1. Kick on 0, 4, 8, 12 (4-on-the-floor club beat)
    if (s % 4 === 0) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.12);
      gain.gain.setValueAtTime(0.9, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.22);
    }

    // 2. Hi-hat on every off-beat (2, 6, 10, 14) or 16th (reuses pre-baked noise buffer)
    if ((s % 2 === 1 || s % 4 === 2) && this.hiHatNoiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.hiHatNoiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 6000;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.25, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      noise.start(now);
    }

    // 3. Melodic synth bass / arpeggio
    if (s === 2 || s === 5 || s === 8 || s === 11 || s === 14) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const notes = [110, 130.81, 146.83, 164.81, 196.0];
      const freq = notes[Math.floor((this.step / 4) % notes.length)];
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.35, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.18);
    }

    this.step = (this.step + 1) % 64;
  }
}

export const djAudio = new DJAudioEngine();
