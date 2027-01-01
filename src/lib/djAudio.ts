import { FESTIVAL_ORIGIN, festivalAudioGain } from '../types/festivalLayout';
import { BUILTIN_SONGS } from '../types/builtinMusic';
export interface DJTrackInfo {
  id: string;
  title: string;
  artist: string;
  genre: 'House' | 'Techno' | 'Synthwave' | 'Trance' | 'Ambient' | 'Other';
  audioUrl?: string;
  bpm: number;
}

export const INITIAL_DJ_PLAYLIST: DJTrackInfo[] = BUILTIN_SONGS;

class DJAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private inputGain: GainNode | null = null;
  private zoneGain: GainNode | null = null;
  private zoneVolume = 0;
  private panner: PannerNode | null = null;
  private analyser: AnalyserNode | null = null;
  private isRunning = false;
  private currentTrackId = 'track-1';
  private media: HTMLAudioElement | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private bassGain: BiquadFilterNode | null = null;
  private featuresAt = -Infinity;
  private bassAverage = 0;
  private lastBeat = -Infinity;
  private features = { bass: 0, mid: 0, treble: 0, beat: 0, active: false };
  private spectrum = new Float32Array(64);
  private filterNode: BiquadFilterNode | null = null;
  private timer: number | null = null;
  private step = 0;
  private ticksPlayed = 0;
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
        void this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.volume;
    this.inputGain = this.ctx.createGain();
    this.zoneGain = this.ctx.createGain();
    this.zoneGain.gain.value = this.zoneVolume;

    this.bassGain = this.ctx.createBiquadFilter();
    this.bassGain.type = 'lowshelf';
    this.bassGain.frequency.value = 180;
    this.bassGain.gain.value = (this.bassLevel - 1) * 9;

    this.filterNode = this.ctx.createBiquadFilter();
    this.filterNode.type = 'lowpass';
    this.filterNode.frequency.value = 4000;

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.65;
    this.analyserBuffer = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
    // Analyse before volume and spatial attenuation so muted listeners still see the show.
    this.inputGain.connect(this.analyser);
    this.analyser.connect(this.masterGain);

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
      this.filterNode.connect(this.zoneGain);
      this.zoneGain.connect(this.panner);
      this.panner.connect(this.ctx.destination);
    } else {
      this.masterGain.connect(this.bassGain);
      this.bassGain.connect(this.filterNode);
      this.filterNode.connect(this.zoneGain);
      this.zoneGain.connect(this.ctx.destination);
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
  public getLevels() { return { volume: this.volume, bass: this.bassLevel, crossfade: this.crossfader }; }

  public setBass(val: number) {
    this.bassLevel = Math.max(0, Math.min(2, val));
    if (this.bassGain && this.ctx) {
      this.bassGain.gain.setTargetAtTime((this.bassLevel - 1) * 9, this.ctx.currentTime, 0.05);
    }
  }

  public playTrack(trackId: string, bpm = 124, audioUrl?: string, offsetSeconds = 0) {
    this.initialize();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const resumeMedia = this.media && this.currentTrackId === trackId && Boolean(audioUrl);
    if (!resumeMedia && this.media) {
      this.media.pause();
      this.mediaSource?.disconnect();
      this.media.removeAttribute('src');
      this.media.load();
      this.media = null;
      this.mediaSource = null;
    }
    this.currentTrackId = trackId;
    this.currentBpm = bpm;
    this.isRunning = true;
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    if (this.filterNode) this.filterNode.frequency.setTargetAtTime(audioUrl ? 22000 : 4000, this.ctx.currentTime, 0.05);
    if (audioUrl && this.masterGain) {
      if (!this.media) {
        this.media = new Audio(audioUrl);
        this.media.loop = true;
        this.mediaSource = this.ctx.createMediaElementSource(this.media);
        this.mediaSource.connect(this.inputGain!);
      }
      const media = this.media;
      if (offsetSeconds > 0) {
        const seek = () => {
          if (Number.isFinite(media.duration) && media.duration > 0) media.currentTime = offsetSeconds % media.duration;
        };
        if (media.readyState >= 1) seek();
        else media.addEventListener('loadedmetadata', seek, { once: true });
      }
      void media.play().catch(() => {});
      return;
    }
    const intervalMs = (60 / this.currentBpm / 4) * 1000;
    this.ticksPlayed = Math.floor(Math.max(0, offsetSeconds) * this.currentBpm * 4 / 60);
    this.step = this.ticksPlayed % 64;
    this.timer = window.setInterval(() => {
      this.onTick();
    }, intervalMs);
  }

  public getPlaybackPosition() {
    const loopDuration = 64 * 60 / this.currentBpm / 4;
    const duration = this.media && Number.isFinite(this.media.duration) ? this.media.duration : this.media ? 0 : loopDuration;
    const seconds = this.media ? this.media.currentTime : (this.ticksPlayed * 60 / this.currentBpm / 4) % loopDuration;
    return { running: this.isRunning, seconds, duration, bpm: this.currentBpm };
  }
  public seek(seconds: number) {
    if (!Number.isFinite(seconds) || seconds < 0) return;
    if (this.media) {
      const media = this.media;
      const apply = () => { if (Number.isFinite(media.duration) && media.duration > 0) media.currentTime = Math.min(seconds, media.duration); };
      if (media.readyState >= 1) apply();
      else media.addEventListener('loadedmetadata', apply, { once: true });
    } else {
      this.ticksPlayed = Math.floor(seconds * this.currentBpm * 4 / 60);
      this.step = this.ticksPlayed % 64;
    }
  }
  public enableListening() {
    this.initialize();
    if (this.isRunning && this.media) void this.media.play().catch(() => {});
  }

  public stop() {
    this.isRunning = false;
    this.media?.pause();
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  public updatePosition(listenerX: number, listenerZ: number, djX: number = FESTIVAL_ORIGIN.x, djZ: number = FESTIVAL_ORIGIN.z) {
    const zoneVolume = festivalAudioGain(listenerX, listenerZ);
    if (zoneVolume !== this.zoneVolume) {
      this.zoneVolume = zoneVolume;
      if (this.zoneGain && this.ctx) {
        const gain = this.zoneGain.gain, now = this.ctx.currentTime;
        const current = gain.value;
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(current, now);
        gain.linearRampToValueAtTime(zoneVolume, now + 0.12);
      }
    }
    if (!this.ctx) return;
    if (this.ctx.listener && typeof this.ctx.listener.positionX?.setTargetAtTime === 'function') {
      this.ctx.listener.positionX.setTargetAtTime(listenerX, this.ctx.currentTime, 0.1);
      this.ctx.listener.positionY.setTargetAtTime(1.6, this.ctx.currentTime, 0.1);
      this.ctx.listener.positionZ.setTargetAtTime(listenerZ, this.ctx.currentTime, 0.1);
    }
    if (!this.panner) return;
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
        g.connect(this.inputGain!);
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
      g.connect(this.inputGain!);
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
      g.connect(this.inputGain!);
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
      g.connect(this.inputGain!);
      noise.start(now);
    }
  }

  public getAudioFeatures() {
    const now = performance.now();
    if (!this.analyser || !this.isRunning || this.ctx?.state !== 'running') {
      this.features.active = false;
      this.features.bass = this.features.mid = this.features.treble = this.features.beat = 0;
      this.spectrum.fill(0);
      return this.features;
    }
    if (now - this.featuresAt < 12) return this.features;
    this.featuresAt = now;
    if (!this.analyserBuffer || this.analyserBuffer.length !== this.analyser.frequencyBinCount) {
      this.analyserBuffer = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
    }
    const data = this.analyserBuffer;
    this.analyser.getByteFrequencyData(data);
    const hzPerBin = (this.ctx?.sampleRate ?? 48000) / this.analyser.fftSize;
    const average = (low: number, high: number) => {
      const start = Math.max(1, Math.floor(low / hzPerBin));
      const end = Math.min(data.length, Math.max(start + 1, Math.ceil(high / hzPerBin)));
      let sum = 0;
      for (let i = start; i < end; i++) sum += data[i] / 255;
      return sum / (end - start);
    };
    const bass = average(40, 180), mid = average(180, 2000), treble = average(2000, 12000);
    const active = bass + mid + treble > 0.035;
    if (active && bass > Math.max(0.12, this.bassAverage * 1.22) && now - this.lastBeat > 220) this.lastBeat = now;
    this.bassAverage = this.bassAverage * 0.92 + bass * 0.08;
    for (let i = 0; i < this.spectrum.length; i++) {
      const low = 40 * Math.pow(300, i / this.spectrum.length);
      const high = 40 * Math.pow(300, (i + 1) / this.spectrum.length);
      this.spectrum[i] = average(low, high);
    }
    Object.assign(this.features, { bass, mid, treble, active, beat: active ? Math.exp(-(now - this.lastBeat) / 150) : 0 });
    return this.features;
  }
  public getAudioIntensity() { return this.getAudioFeatures(); }
  public getSpectrum() { this.getAudioFeatures(); return this.spectrum; }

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
      gain.connect(this.inputGain!);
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
      gain.connect(this.inputGain!);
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
      gain.connect(this.inputGain!);
      osc.start(now);
      osc.stop(now + 0.18);
    }

    this.step = (this.step + 1) % 64;
    this.ticksPlayed += 1;
  }
}

export const djAudio = new DJAudioEngine();
