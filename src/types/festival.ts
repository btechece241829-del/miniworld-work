export interface DJTrack {
  id: string;
  title: string;
  artist: string;
  duration: string;
  genre: 'House' | 'Techno' | 'Synthwave' | 'Trance' | 'Ambient';
  bpm: number;
  audioUrl?: string;
}

export interface DJQueueItem {
  requestId: string;
  trackId: string;
  title: string;
  artist: string;
  requestedBy: string;
  timestamp: number;
}

export interface SharedDJState {
  currentTrackId: string;
  isPlaying: boolean;
  playbackPosition: number;
  controllerId: string | null;
  controllerName: string | null;
  playlist: DJTrack[];
  queue: DJQueueItem[];
}
