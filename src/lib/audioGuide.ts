import { Artwork } from '../types/museum';

/**
 * Calm procedural museum soundscape built with the Web Audio API.
 * Uses zero external audio files so playback works immediately offline.
 */
class AmbientGalleryAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private oscs: OscillatorNode[] = [];
  private lfos: OscillatorNode[] = [];
  private chordTimer: number | null = null;
  private playing = false;
  private volume = 0.28;
  private chordIndex = 0;

  // Serene museum harmonic progressions (Hz)
  private readonly chords: number[][] = [
    [130.81, 196.0, 246.94, 293.66], // Cmaj9
    [110.0, 164.81, 220.0, 261.63], // Am7
    [174.61, 220.0, 261.63, 329.63], // Fmaj7
    [146.83, 220.0, 261.63, 329.63], // Dm9
  ];

  public isPlaying(): boolean {
    return this.playing;
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(vol: number): void {
    this.volume = Math.min(1, Math.max(0, vol));
    if (this.masterGain && this.ctx && this.playing) {
      this.masterGain.gain.setTargetAtTime(this.volume * 0.14, this.ctx.currentTime, 0.2);
    }
  }

  public start(): void {
    if (this.playing) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = this.ctx ?? new AudioCtx();
    this.ctx = ctx;

    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.exponentialRampToValueAtTime(Math.max(0.001, this.volume * 0.14), ctx.currentTime + 2.2);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(680, ctx.currentTime);
    filter.Q.setValueAtTime(0.7, ctx.currentTime);

    // Subtle slow breathing LFO on filter cutoff
    const filterLfo = ctx.createOscillator();
    const filterLfoGain = ctx.createGain();
    filterLfo.type = 'sine';
    filterLfo.frequency.setValueAtTime(0.08, ctx.currentTime);
    filterLfoGain.gain.setValueAtTime(160, ctx.currentTime);
    filterLfo.connect(filterLfoGain);
    filterLfoGain.connect(filter.frequency);
    filterLfo.start();

    filter.connect(master);
    master.connect(ctx.destination);

    this.masterGain = master;
    this.lfos.push(filterLfo);

    const initial = this.chords[this.chordIndex % this.chords.length];
    this.oscs = initial.map((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      osc.detune.setValueAtTime((idx - 1.5) * 4.5, ctx.currentTime);

      const voiceGain = ctx.createGain();
      voiceGain.gain.setValueAtTime(idx === 0 ? 0.45 : 0.2, ctx.currentTime);

      osc.connect(voiceGain);
      voiceGain.connect(filter);
      osc.start();
      return osc;
    });

    this.playing = true;

    this.chordTimer = window.setInterval(() => {
      if (!this.ctx || !this.playing) return;
      this.chordIndex = (this.chordIndex + 1) % this.chords.length;
      const nextChord = this.chords[this.chordIndex];
      const now = this.ctx.currentTime;
      this.oscs.forEach((osc, idx) => {
        if (nextChord[idx] !== undefined) {
          osc.frequency.exponentialRampToValueAtTime(nextChord[idx], now + 3.6);
        }
      });
    }, 9500);
  }

  public stop(): void {
    if (!this.playing) return;
    this.playing = false;

    if (this.chordTimer !== null) {
      window.clearInterval(this.chordTimer);
      this.chordTimer = null;
    }

    const ctx = this.ctx;
    const master = this.masterGain;
    const oscsToStop = [...this.oscs];
    const lfosToStop = [...this.lfos];
    this.oscs = [];
    this.lfos = [];

    if (ctx && master) {
      const now = ctx.currentTime;
      try {
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
        master.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
      } catch {
        // Ignore fade errors
      }
      window.setTimeout(() => {
        oscsToStop.forEach((o) => {
          try {
            o.stop();
            o.disconnect();
          } catch {
            // Already stopped
          }
        });
        lfosToStop.forEach((l) => {
          try {
            l.stop();
            l.disconnect();
          } catch {
            // Already stopped
          }
        });
        try {
          master.disconnect();
        } catch {
          // Ignore disconnect error
        }
      }, 1000);
    }
  }

  public toggle(): boolean {
    if (this.playing) {
      this.stop();
      return false;
    }
    this.start();
    return true;
  }
}

export const ambientAudio = new AmbientGalleryAudio();

type NarrationListener = (speakingArtworkId: string | null) => void;

class AudioGuideNarrator {
  private speakingId: string | null = null;
  private listeners = new Set<NarrationListener>();

  public isSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  public getSpeakingId(): string | null {
    return this.speakingId;
  }

  public subscribe(listener: NarrationListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    this.listeners.forEach((cb) => cb(this.speakingId));
  }

  public stop(): void {
    if (this.isSupported()) {
      window.speechSynthesis.cancel();
    }
    if (this.speakingId !== null) {
      this.speakingId = null;
      this.emit();
    }
  }

  public speakArtwork(artwork: Artwork, roomTitle?: string): void {
    if (!this.isSupported()) return;

    if (this.speakingId === artwork.id) {
      this.stop();
      return;
    }

    window.speechSynthesis.cancel();

    const parts = [
      artwork.title,
      artwork.year ? `Photographed in ${artwork.year}` : '',
      artwork.location ? `at ${artwork.location}` : '',
      roomTitle ? `Displayed in the ${roomTitle} wing.` : '',
      artwork.story || 'A quiet work from the permanent collection.',
    ].filter(Boolean);

    const utterance = new SpeechSynthesisUtterance(parts.join('. '));
    utterance.rate = 0.92;
    utterance.pitch = 0.98;
    utterance.volume = 0.95;

    const voices = window.speechSynthesis.getVoices();
    const calmVoice =
      voices.find((v) => v.lang.startsWith('en') && /natural|samantha|daniel|serena|moira|google uk/i.test(v.name)) ||
      voices.find((v) => v.lang.startsWith('en'));
    if (calmVoice) {
      utterance.voice = calmVoice;
    }

    utterance.onend = () => {
      if (this.speakingId === artwork.id) {
        this.speakingId = null;
        this.emit();
      }
    };
    utterance.onerror = () => {
      if (this.speakingId === artwork.id) {
        this.speakingId = null;
        this.emit();
      }
    };

    this.speakingId = artwork.id;
    this.emit();
    window.speechSynthesis.speak(utterance);
  }
}

export const audioGuide = new AudioGuideNarrator();
