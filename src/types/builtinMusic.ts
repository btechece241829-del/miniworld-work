import type { SongGenre } from './music';

export interface BuiltinSong { id: string; title: string; artist: string; genre: SongGenre; bpm: number }
export const BUILTIN_SONGS: BuiltinSong[] = [
  { id: 'track-1', title: 'Neon Horizon (Club Mix)', artist: 'Pradip Sound Labs', genre: 'House', bpm: 124 },
  { id: 'track-2', title: 'Cybernetic Pulse', artist: 'Aetheris', genre: 'Techno', bpm: 130 },
  { id: 'track-3', title: 'Midnight Boulevard', artist: 'Kavinsky Vibe', genre: 'Synthwave', bpm: 118 },
  { id: 'track-4', title: 'Stellar Odyssey', artist: 'Celestial Groove', genre: 'Trance', bpm: 135 },
  { id: 'track-5', title: 'Ambient Atrium Resonance', artist: 'Galerie Soundscape', genre: 'Ambient', bpm: 95 },
];
