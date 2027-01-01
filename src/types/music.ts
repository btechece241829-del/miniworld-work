export type SongGenre = 'House' | 'Techno' | 'Synthwave' | 'Trance' | 'Ambient' | 'Other';
export interface UploadedSong {
  id: string;
  title: string;
  artist: string;
  genre: SongGenre;
  bpm: number;
  audioUrl: string;
  createdAt: string;
  fingerprint?: string;
}
export const SONG_GENRES: SongGenre[] = ['House', 'Techno', 'Synthwave', 'Trance', 'Ambient', 'Other'];
