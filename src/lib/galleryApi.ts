import { getAdminBearerToken } from './adminAuth';
import type { Artwork, FrameStyle, MatStyle, MuseumState } from '../types/museum';

export const MAX_ARTWORK_FILE_BYTES = 15 * 1024 * 1024; // 15 MB
export const SUPPORTED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export interface ImageInspectResult {
  aspectRatio: number;
  width: number;
  height: number;
  suggestedTitle: string;
  year: string;
}

export interface UploadArtworkPayload {
  title?: string;
  year?: string;
  dateTaken?: string;
  location?: string;
  photographer?: string;
  roomId?: string;
  story?: string;
  frameStyle?: FrameStyle;
  matStyle?: MatStyle;
  scale?: number;
  featured?: boolean;
  replaceSamples?: boolean;
}

function getNormalizedImageMime(file: File): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  const type = (file.type || '').toLowerCase();
  if (type === 'image/jpg' || type === 'image/jpeg') return 'image/jpeg';
  if (type === 'image/png') return 'image/png';
  if (type === 'image/webp') return 'image/webp';
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return null;
}

export function validateImageFile(file: File): { ok: true; mime: 'image/jpeg' | 'image/png' | 'image/webp' } | { ok: false; error: string } {
  const mime = getNormalizedImageMime(file);
  if (!mime || !SUPPORTED_IMAGE_MIME_TYPES.has(mime)) {
    return { ok: false, error: `${file.name}: Only JPG, JPEG, PNG, and WebP images are supported.` };
  }
  if (file.size <= 0) {
    return { ok: false, error: `${file.name}: File appears empty.` };
  }
  if (file.size > MAX_ARTWORK_FILE_BYTES) {
    return {
      ok: false,
      error: `${file.name}: File exceeds the 15 MB upload limit.`,
    };
  }
  return { ok: true, mime };
}

export async function inspectImageDimensions(file: File): Promise<ImageInspectResult> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Unable to read image dimensions: ${file.name}`));
      el.src = objectUrl;
    });
    const width = img.naturalWidth || 1200;
    const height = img.naturalHeight || 900;
    const rawName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
    const suggestedTitle = rawName
      ? rawName.replace(/\b\w/g, (ch) => ch.toUpperCase())
      : 'Untitled Study';
    const year = file.lastModified
      ? String(new Date(file.lastModified).getFullYear())
      : String(new Date().getFullYear());

    return {
      aspectRatio: width / height,
      width,
      height,
      suggestedTitle,
      year,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function fetchCentralGallery(): Promise<MuseumState> {
  const res = await fetch('/api/gallery', {
    method: 'GET',
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    gallery?: MuseumState;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.gallery) {
    throw new Error(data.error || 'Could not load gallery from server.');
  }
  return data.gallery;
}

function sendBinaryUpload(params: {
  method: 'POST' | 'PUT';
  url: string;
  file: File;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  metadata: Record<string, unknown>;
  onProgress?: (percent: number) => void;
}): Promise<{ artwork: Artwork; gallery: MuseumState }> {
  const token = getAdminBearerToken();
  if (!token) {
    return Promise.reject(new Error('Unlock Master Admin PIN before uploading photographs.'));
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(params.method, params.url, true);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Content-Type', params.mime);
    xhr.setRequestHeader('X-Artwork-Metadata', encodeURIComponent(JSON.stringify(params.metadata)));

    xhr.upload.onprogress = (ev) => {
      if (params.onProgress && ev.lengthComputable && ev.total > 0) {
        params.onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      let parsed: { ok?: boolean; artwork?: Artwork; gallery?: MuseumState; error?: string } = {};
      try {
        parsed = JSON.parse(xhr.responseText || '{}') as typeof parsed;
      } catch {
        // non-JSON response
      }
      if (xhr.status >= 200 && xhr.status < 300 && parsed.ok && parsed.artwork && parsed.gallery) {
        if (params.onProgress) params.onProgress(100);
        resolve({ artwork: parsed.artwork, gallery: parsed.gallery });
        return;
      }
      reject(new Error(parsed.error || `Upload failed with status ${xhr.status}.`));
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading image to museum storage.'));
    };

    xhr.send(params.file);
  });
}

export async function uploadArtworkPhoto(
  file: File,
  meta: UploadArtworkPayload,
  onProgress?: (percent: number) => void
): Promise<{ artwork: Artwork; gallery: MuseumState }> {
  const valid = validateImageFile(file);
  if (!valid.ok) {
    throw new Error(valid.error);
  }
  const inspected = await inspectImageDimensions(file);
  const metadata = {
    title: meta.title?.trim() || inspected.suggestedTitle,
    year: meta.year?.trim() || inspected.year,
    dateTaken: meta.dateTaken?.trim() || inspected.year,
    location: meta.location?.trim() || undefined,
    photographer: meta.photographer?.trim() || 'Personal Collection',
    roomId: meta.roomId,
    story: meta.story ?? '',
    aspectRatio: inspected.aspectRatio,
    dimensions: `${inspected.width} × ${inspected.height} px`,
    frameStyle: meta.frameStyle,
    matStyle: meta.matStyle,
    scale: meta.scale ?? 1.0,
    featured: meta.featured ?? false,
    replaceSamples: meta.replaceSamples ?? false,
  };

  return sendBinaryUpload({
    method: 'POST',
    url: '/api/artworks/upload',
    file,
    mime: valid.mime,
    metadata,
    onProgress,
  });
}

export async function replaceArtworkPhoto(
  artworkId: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<{ artwork: Artwork; gallery: MuseumState }> {
  const valid = validateImageFile(file);
  if (!valid.ok) {
    throw new Error(valid.error);
  }
  const inspected = await inspectImageDimensions(file);
  return sendBinaryUpload({
    method: 'PUT',
    url: `/api/artworks/${encodeURIComponent(artworkId)}/replace`,
    file,
    mime: valid.mime,
    metadata: {
      aspectRatio: inspected.aspectRatio,
      dimensions: `${inspected.width} × ${inspected.height} px`,
    },
    onProgress,
  });
}

function getRequiredAdminHeaders(): Record<string, string> {
  const token = getAdminBearerToken();
  if (!token) {
    throw new Error('Administrator authentication required.');
  }
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function updateArtworkOnServer(
  artworkId: string,
  patch: Partial<Artwork>
): Promise<{ artwork: Artwork; gallery: MuseumState }> {
  const res = await fetch(`/api/artworks/${encodeURIComponent(artworkId)}`, {
    method: 'PATCH',
    headers: getRequiredAdminHeaders(),
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    artwork?: Artwork;
    gallery?: MuseumState;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.artwork || !data.gallery) {
    throw new Error(data.error || 'Could not save artwork update.');
  }
  return { artwork: data.artwork, gallery: data.gallery };
}

export async function applyGlobalScaleOnServer(scale: number): Promise<MuseumState> {
  const res = await fetch('/api/artworks/bulk-scale', {
    method: 'POST',
    headers: getRequiredAdminHeaders(),
    body: JSON.stringify({ scale }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    gallery?: MuseumState;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.gallery) {
    throw new Error(data.error || 'Could not update wall sizes.');
  }
  return data.gallery;
}

export async function deleteArtworkOnServer(artworkId: string): Promise<MuseumState> {
  const token = getAdminBearerToken();
  if (!token) {
    throw new Error('Administrator authentication required.');
  }
  const res = await fetch(`/api/artworks/${encodeURIComponent(artworkId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    gallery?: MuseumState;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.gallery) {
    throw new Error(data.error || 'Could not remove artwork.');
  }
  return data.gallery;
}
