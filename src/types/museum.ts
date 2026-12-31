export type FrameStyle = 'oak' | 'ebony' | 'brass' | 'frameless';

export type MatStyle = 'generous' | 'slim' | 'none';

export type LightingMode = 'daylight' | 'evening';

export type GalleryViewMode = '3d' | 'hall' | 'catalogue';

export interface MuseumRoom {
  id: string;
  code: string;
  title: string;
  subtitle: string;
  description: string;
  order: number;
}

export interface CameraMeta {
  camera?: string;
  lens?: string;
  aperture?: string;
  shutter?: string;
  iso?: string;
}

export interface Artwork {
  id: string;
  accessionNumber: string;
  title: string;
  year: string;
  dateTaken?: string;
  location: string;
  photographer: string;
  roomId: string;
  category?: string;
  displayOrder?: number;
  publicationStatus?: 'published' | 'draft';
  story: string;
  imageUrl: string;
  imageVersion?: string;
  aspectRatio: number; // width / height
  frameStyle: FrameStyle;
  matStyle: MatStyle;
  /** Multiplier for 3D wall frame dimensions (0.65 to 1.85, default 1.0) */
  scale?: number;
  featured: boolean;
  isSample?: boolean;
  medium?: string;
  dimensions?: string;
  cameraMeta?: CameraMeta;
  createdAt: number;
  updatedAt?: number;
}

export interface MuseumSettings {
  museumName: string;
  subtitle: string;
  curatorNote: string;
  defaultFrame: FrameStyle;
  defaultMat: MatStyle;
  showSpotlights: boolean;
  lightingMode: LightingMode;
  openingHours: string;
}

export interface MuseumState {
  version: number;
  settings: MuseumSettings;
  rooms: MuseumRoom[];
  artworks: Artwork[];
}
