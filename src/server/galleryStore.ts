import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { DEFAULT_MUSEUM_STATE } from '../data/seedMuseum.ts';
import type { Artwork, FrameStyle, MatStyle, MuseumState } from '../types/museum.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

export const STORAGE_ROOT = path.resolve(process.env.MUSEUM_STORAGE_DIR || path.join(ROOT_DIR, 'storage'));
export const UPLOADS_DIR = path.join(STORAGE_ROOT, 'uploads');
const GALLERY_MANIFEST_PATH = path.join(STORAGE_ROOT, 'gallery.json');
const ADMIN_AUTH_PATH = path.join(STORAGE_ROOT, 'admin-auth.json');

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB per photograph
export const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export interface StoredArtworkRecord extends Artwork {
  storedFileName?: string | null;
  storedMimeType?: string | null;
  storedSizeBytes?: number | null;
  imageSha256?: string | null;
}

export interface StoredGalleryState {
  version: number;
  settings: MuseumState['settings'];
  rooms: MuseumState['rooms'];
  artworks: StoredArtworkRecord[];
}

export interface PersistedAdminAuth {
  claimedCred: { saltHex: string; hashHex: string } | null;
  sessions: Record<string, number>;
}

const VALID_FRAMES = new Set<FrameStyle>(['oak', 'ebony', 'brass', 'frameless']);
const VALID_MATS = new Set<MatStyle>(['generous', 'slim', 'none']);

let writeChain: Promise<unknown> = Promise.resolve();

function serializeWrite<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeChain.then(fn, fn);
  writeChain = next.catch(() => {});
  return next;
}

function ensureStorageDirsSync() {
  if (!fs.existsSync(STORAGE_ROOT)) {
    fs.mkdirSync(STORAGE_ROOT, { recursive: true, mode: 0o750 });
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true, mode: 0o750 });
  }
}

async function atomicWriteJson(targetPath: string, data: unknown, mode = 0o640) {
  ensureStorageDirsSync();
  const tempPath = `${targetPath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fsp.writeFile(tempPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode });
  await fsp.rename(tempPath, targetPath);
}

function buildSeedState(): StoredGalleryState {
  const seeded = structuredClone(DEFAULT_MUSEUM_STATE);
  return {
    version: seeded.version,
    settings: seeded.settings,
    rooms: seeded.rooms,
    artworks: seeded.artworks.map((art, index) => ({
      ...art,
      category: seeded.rooms.find((r) => r.id === art.roomId)?.title ?? 'General',
      displayOrder: index + 1,
      publicationStatus: 'published',
      updatedAt: art.createdAt,
      storedFileName: null,
      storedMimeType: null,
      storedSizeBytes: null,
      imageSha256: null,
    })),
  };
}

let cachedState: StoredGalleryState | null = null;

export async function getGalleryState(): Promise<StoredGalleryState> {
  if (cachedState) return cachedState;
  ensureStorageDirsSync();
  try {
    const raw = await fsp.readFile(GALLERY_MANIFEST_PATH, 'utf8');
    const parsed = JSON.parse(raw) as StoredGalleryState;
    if (parsed && Array.isArray(parsed.rooms) && Array.isArray(parsed.artworks)) {
      cachedState = {
        version: typeof parsed.version === 'number' ? parsed.version : 1,
        settings: { ...DEFAULT_MUSEUM_STATE.settings, ...(parsed.settings || {}), lightingMode: 'evening' },
        rooms: parsed.rooms,
        artworks: parsed.artworks.map((art, idx) => ({
          ...art,
          imageUrl:
            typeof art.imageUrl === 'string' && /^\/src\/assets\/images\/.+\.jpg$/i.test(art.imageUrl)
              ? art.imageUrl.replace(/\.jpg$/i, '.webp')
              : art.imageUrl,
          publicationStatus: art.publicationStatus === 'draft' ? 'draft' : 'published',
          displayOrder: typeof art.displayOrder === 'number' ? art.displayOrder : idx + 1,
          updatedAt: typeof art.updatedAt === 'number' ? art.updatedAt : art.createdAt,
        })),
      };
      return cachedState;
    }
  } catch {
    // Seed fresh manifest if missing or unreadable
  }
  const initial = buildSeedState();
  await atomicWriteJson(GALLERY_MANIFEST_PATH, initial);
  cachedState = initial;
  return initial;
}

export function toPublicArtwork(record: StoredArtworkRecord): Artwork {
  const {
    storedFileName: _file,
    storedMimeType: _mime,
    storedSizeBytes: _size,
    imageSha256: _sha,
    ...publicFields
  } = record;
  return publicFields;
}

export async function getPublicGalleryPayload(): Promise<MuseumState> {
  const state = await getGalleryState();
  const published = state.artworks
    .filter((a) => (a.publicationStatus ?? 'published') === 'published')
    .sort((a, b) => (a.displayOrder ?? 9999) - (b.displayOrder ?? 9999) || b.createdAt - a.createdAt)
    .map(toPublicArtwork);

  return {
    version: state.version,
    settings: state.settings,
    rooms: state.rooms,
    artworks: published,
  };
}

/**
 * Inspect actual image binary magic bytes to prevent spoofed Content-Type or extensions.
 */
export function detectValidatedImageMime(buffer: Buffer): { mime: 'image/jpeg' | 'image/png' | 'image/webp'; ext: 'jpg' | 'png' | 'webp' } | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

function sanitizeText(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  return cleaned.slice(0, maxLen) || fallback;
}

function sanitizeFrameStyle(raw: unknown, fallback: FrameStyle = 'oak'): FrameStyle {
  return typeof raw === 'string' && VALID_FRAMES.has(raw as FrameStyle) ? (raw as FrameStyle) : fallback;
}

function sanitizeMatStyle(raw: unknown, fallback: MatStyle = 'generous'): MatStyle {
  return typeof raw === 'string' && VALID_MATS.has(raw as MatStyle) ? (raw as MatStyle) : fallback;
}

function sanitizeNumber(raw: unknown, min: number, max: number, fallback: number): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function createAccession(year: string, roomOrder: number, sequence: number): string {
  const safeYear = /^\d{4}$/.test(year) ? year : String(new Date().getFullYear());
  const wing = String(Math.max(1, roomOrder)).padStart(2, '0');
  const seq = String(Math.max(1, sequence)).padStart(3, '0');
  return `ACC. ${safeYear}.${wing}.${seq}`;
}

export function resolveSafeStoredImagePath(fileName: string): string | null {
  if (!/^[a-zA-Z0-9_-]+\.(jpg|png|webp)$/.test(fileName)) return null;
  const resolved = path.resolve(UPLOADS_DIR, fileName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
  return resolved;
}

async function writeUploadedImageFile(artworkId: string, ext: string, buffer: Buffer): Promise<{ fileName: string; sha256: string; version: string }> {
  ensureStorageDirsSync();
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const version = `${Date.now().toString(36)}-${sha256.slice(0, 8)}`;
  const safeId = artworkId.replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `${safeId}_${version}.${ext}`;
  const fullPath = resolveSafeStoredImagePath(fileName);
  if (!fullPath) {
    throw new Error('Invalid generated image storage path');
  }
  const tmpPath = `${fullPath}.tmp`;
  await fsp.writeFile(tmpPath, buffer, { mode: 0o640 });
  const stat = await fsp.stat(tmpPath);
  if (!stat.isFile() || stat.size !== buffer.length) {
    await fsp.unlink(tmpPath).catch(() => {});
    throw new Error('Upload verification failed');
  }
  await fsp.rename(tmpPath, fullPath);
  return { fileName, sha256, version };
}

async function safeDeleteStoredFile(fileName: string | null | undefined) {
  if (!fileName) return;
  const resolved = resolveSafeStoredImagePath(fileName);
  if (!resolved) return;
  await fsp.unlink(resolved).catch(() => {});
}

export interface UploadArtworkMetaInput {
  title?: unknown;
  year?: unknown;
  dateTaken?: unknown;
  location?: unknown;
  photographer?: unknown;
  roomId?: unknown;
  story?: unknown;
  aspectRatio?: unknown;
  frameStyle?: unknown;
  matStyle?: unknown;
  scale?: unknown;
  featured?: unknown;
  dimensions?: unknown;
  medium?: unknown;
  replaceSamples?: unknown;
}

export async function createPublishedArtwork(
  imageBuffer: Buffer,
  meta: UploadArtworkMetaInput
): Promise<{ created: Artwork; removedSampleIds: string[] }> {
  if (imageBuffer.length === 0 || imageBuffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Image size must be between 1 byte and 15 MB.');
  }
  const detected = detectValidatedImageMime(imageBuffer);
  if (!detected) {
    throw new Error('Unsupported file format. Only valid JPG, JPEG, PNG, and WebP images are accepted.');
  }

  return serializeWrite(async () => {
    const state = await getGalleryState();
    const now = Date.now();
    const id = `art-${crypto.randomUUID()}`;

    // Write & verify image bytes on disk BEFORE publishing record
    const written = await writeUploadedImageFile(id, detected.ext, imageBuffer);

    try {
      const replaceSamples = Boolean(meta.replaceSamples);
      const removedSampleFiles: string[] = [];
      const removedSampleIds: string[] = [];

      let nextArtworks = state.artworks;
      if (replaceSamples) {
        for (const existing of state.artworks) {
          if (existing.isSample) {
            removedSampleIds.push(existing.id);
            if (existing.storedFileName) removedSampleFiles.push(existing.storedFileName);
          }
        }
        nextArtworks = state.artworks.filter((a) => !a.isSample);
      }

      const room =
        state.rooms.find((r) => r.id === meta.roomId) ?? state.rooms[0];
      const year = sanitizeText(meta.year, 16, String(new Date().getFullYear()));
      const minOrder = nextArtworks.reduce(
        (min, a) => Math.min(min, typeof a.displayOrder === 'number' ? a.displayOrder : 1),
        1
      );

      const newRecord: StoredArtworkRecord = {
        id,
        accessionNumber: createAccession(year, room?.order ?? 1, nextArtworks.length + 1),
        title: sanitizeText(meta.title, 120, 'Untitled Study'),
        year,
        dateTaken: sanitizeText(meta.dateTaken, 40) || undefined,
        location: sanitizeText(meta.location, 120, room?.title ?? 'Personal Archive'),
        photographer: sanitizeText(meta.photographer, 80, 'Personal Collection'),
        roomId: room?.id ?? 'room-light-form',
        category: room?.title ?? 'General',
        displayOrder: minOrder - 1,
        publicationStatus: 'published',
        story: sanitizeText(meta.story, 2000, ''),
        imageUrl: `/api/artworks/${id}/image?v=${written.version}`,
        imageVersion: written.version,
        aspectRatio: sanitizeNumber(meta.aspectRatio, 0.35, 3.0, 1.333),
        frameStyle: sanitizeFrameStyle(meta.frameStyle, state.settings.defaultFrame),
        matStyle: sanitizeMatStyle(meta.matStyle, state.settings.defaultMat),
        scale: sanitizeNumber(meta.scale, 0.65, 1.85, 1.0),
        featured: Boolean(meta.featured),
        isSample: false,
        medium: sanitizeText(meta.medium, 100, `Archival ${detected.ext.toUpperCase()} display`),
        dimensions: sanitizeText(meta.dimensions, 64) || undefined,
        createdAt: now,
        updatedAt: now,
        storedFileName: written.fileName,
        storedMimeType: detected.mime,
        storedSizeBytes: imageBuffer.length,
        imageSha256: written.sha256,
      };

      const nextState: StoredGalleryState = {
        ...state,
        artworks: [newRecord, ...nextArtworks],
      };

      await atomicWriteJson(GALLERY_MANIFEST_PATH, nextState);
      cachedState = nextState;

      // Clean up replaced sample files only after manifest commit
      for (const oldFile of removedSampleFiles) {
        await safeDeleteStoredFile(oldFile);
      }

      return { created: toPublicArtwork(newRecord), removedSampleIds };
    } catch (err) {
      await safeDeleteStoredFile(written.fileName);
      throw err;
    }
  });
}

export async function replaceArtworkImage(
  artworkId: string,
  imageBuffer: Buffer,
  meta: { aspectRatio?: unknown; dimensions?: unknown; medium?: unknown }
): Promise<Artwork | null> {
  if (imageBuffer.length === 0 || imageBuffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Image size must be between 1 byte and 15 MB.');
  }
  const detected = detectValidatedImageMime(imageBuffer);
  if (!detected) {
    throw new Error('Unsupported file format. Only valid JPG, JPEG, PNG, and WebP images are accepted.');
  }

  return serializeWrite(async () => {
    const state = await getGalleryState();
    const index = state.artworks.findIndex((a) => a.id === artworkId);
    if (index === -1) return null;

    const existing = state.artworks[index];
    const previousFileName = existing.storedFileName;

    // Step 1: Upload and verify new image file BEFORE mutating database record
    const written = await writeUploadedImageFile(artworkId, detected.ext, imageBuffer);

    try {
      const now = Date.now();
      const updatedRecord: StoredArtworkRecord = {
        ...existing,
        imageUrl: `/api/artworks/${artworkId}/image?v=${written.version}`,
        imageVersion: written.version,
        aspectRatio: sanitizeNumber(meta.aspectRatio, 0.35, 3.0, existing.aspectRatio),
        dimensions: sanitizeText(meta.dimensions, 64) || existing.dimensions,
        medium: sanitizeText(meta.medium, 100) || `Archival ${detected.ext.toUpperCase()} display`,
        isSample: false,
        publicationStatus: 'published',
        updatedAt: now,
        storedFileName: written.fileName,
        storedMimeType: detected.mime,
        storedSizeBytes: imageBuffer.length,
        imageSha256: written.sha256,
      };

      const nextArtworks = [...state.artworks];
      nextArtworks[index] = updatedRecord;
      const nextState: StoredGalleryState = { ...state, artworks: nextArtworks };

      // Step 2: Persist updated record with same ID and slot
      await atomicWriteJson(GALLERY_MANIFEST_PATH, nextState);
      cachedState = nextState;

      // Step 3: Remove old image asset ONLY AFTER replacement succeeded
      if (previousFileName && previousFileName !== written.fileName) {
        await safeDeleteStoredFile(previousFileName);
      }

      return toPublicArtwork(updatedRecord);
    } catch (err) {
      await safeDeleteStoredFile(written.fileName);
      throw err;
    }
  });
}

export async function updateArtworkMetadata(
  artworkId: string,
  patch: Record<string, unknown>
): Promise<Artwork | null> {
  return serializeWrite(async () => {
    const state = await getGalleryState();
    const index = state.artworks.findIndex((a) => a.id === artworkId);
    if (index === -1) return null;

    const existing = state.artworks[index];
    const room =
      typeof patch.roomId === 'string'
        ? state.rooms.find((r) => r.id === patch.roomId) ?? state.rooms.find((r) => r.id === existing.roomId)
        : state.rooms.find((r) => r.id === existing.roomId);

    const nextCamera =
      patch.cameraMeta === undefined
        ? existing.cameraMeta
        : typeof patch.cameraMeta === 'object' && patch.cameraMeta !== null
        ? {
            camera: sanitizeText((patch.cameraMeta as Record<string, unknown>).camera, 80) || undefined,
            lens: sanitizeText((patch.cameraMeta as Record<string, unknown>).lens, 80) || undefined,
            aperture: sanitizeText((patch.cameraMeta as Record<string, unknown>).aperture, 32) || undefined,
            shutter: sanitizeText((patch.cameraMeta as Record<string, unknown>).shutter, 32) || undefined,
            iso: sanitizeText((patch.cameraMeta as Record<string, unknown>).iso, 32) || undefined,
          }
        : undefined;

    const updatedRecord: StoredArtworkRecord = {
      ...existing,
      title: patch.title !== undefined ? sanitizeText(patch.title, 120, existing.title) : existing.title,
      year: patch.year !== undefined ? sanitizeText(patch.year, 16, existing.year) : existing.year,
      dateTaken:
        patch.dateTaken !== undefined
          ? sanitizeText(patch.dateTaken, 40) || undefined
          : existing.dateTaken,
      location:
        patch.location !== undefined ? sanitizeText(patch.location, 120, '') : existing.location,
      photographer:
        patch.photographer !== undefined
          ? sanitizeText(patch.photographer, 80, existing.photographer)
          : existing.photographer,
      roomId: room?.id ?? existing.roomId,
      category: room?.title ?? existing.category,
      story: patch.story !== undefined ? sanitizeText(patch.story, 2000, '') : existing.story,
      frameStyle:
        patch.frameStyle !== undefined
          ? sanitizeFrameStyle(patch.frameStyle, existing.frameStyle)
          : existing.frameStyle,
      matStyle:
        patch.matStyle !== undefined
          ? sanitizeMatStyle(patch.matStyle, existing.matStyle)
          : existing.matStyle,
      scale:
        patch.scale !== undefined
          ? sanitizeNumber(patch.scale, 0.65, 1.85, existing.scale ?? 1.0)
          : existing.scale,
      featured: patch.featured !== undefined ? Boolean(patch.featured) : existing.featured,
      medium:
        patch.medium !== undefined ? sanitizeText(patch.medium, 100) || undefined : existing.medium,
      dimensions:
        patch.dimensions !== undefined
          ? sanitizeText(patch.dimensions, 64) || undefined
          : existing.dimensions,
      displayOrder:
        patch.displayOrder !== undefined
          ? sanitizeNumber(patch.displayOrder, -10000, 10000, existing.displayOrder ?? 1)
          : existing.displayOrder,
      cameraMeta: nextCamera,
      updatedAt: Date.now(),
    };

    const nextArtworks = [...state.artworks];
    nextArtworks[index] = updatedRecord;
    const nextState: StoredGalleryState = { ...state, artworks: nextArtworks };
    await atomicWriteJson(GALLERY_MANIFEST_PATH, nextState);
    cachedState = nextState;
    return toPublicArtwork(updatedRecord);
  });
}

export async function bulkScaleArtworks(rawScale: unknown): Promise<Artwork[]> {
  const scale = sanitizeNumber(rawScale, 0.65, 1.85, 1.0);
  return serializeWrite(async () => {
    const state = await getGalleryState();
    const now = Date.now();
    const nextArtworks = state.artworks.map((art) => ({
      ...art,
      scale,
      updatedAt: now,
    }));
    const nextState: StoredGalleryState = { ...state, artworks: nextArtworks };
    await atomicWriteJson(GALLERY_MANIFEST_PATH, nextState);
    cachedState = nextState;
    return nextArtworks.map(toPublicArtwork);
  });
}

export async function deleteArtworkRecord(artworkId: string): Promise<boolean> {
  return serializeWrite(async () => {
    const state = await getGalleryState();
    const target = state.artworks.find((a) => a.id === artworkId);
    if (!target) return false;

    const nextState: StoredGalleryState = {
      ...state,
      artworks: state.artworks.filter((a) => a.id !== artworkId),
    };
    await atomicWriteJson(GALLERY_MANIFEST_PATH, nextState);
    cachedState = nextState;

    await safeDeleteStoredFile(target.storedFileName);
    return true;
  });
}

export async function getStoredImageDescriptor(artworkId: string): Promise<{
  filePath: string;
  mimeType: string;
  sha256: string;
  version: string;
} | null> {
  const state = await getGalleryState();
  const record = state.artworks.find(
    (a) => a.id === artworkId && (a.publicationStatus ?? 'published') === 'published'
  );
  if (!record || !record.storedFileName || !record.storedMimeType) return null;
  const resolved = resolveSafeStoredImagePath(record.storedFileName);
  if (!resolved) return null;
  return {
    filePath: resolved,
    mimeType: record.storedMimeType,
    sha256: record.imageSha256 || record.imageVersion || record.id,
    version: record.imageVersion || String(record.updatedAt || record.createdAt),
  };
}

export function loadPersistedAdminAuthSync(): PersistedAdminAuth {
  ensureStorageDirsSync();
  try {
    const raw = fs.readFileSync(ADMIN_AUTH_PATH, 'utf8');
    const parsed = JSON.parse(raw) as PersistedAdminAuth;
    const now = Date.now();
    const validSessions: Record<string, number> = {};
    if (parsed.sessions && typeof parsed.sessions === 'object') {
      for (const [token, exp] of Object.entries(parsed.sessions)) {
        if (typeof exp === 'number' && exp > now) {
          validSessions[token] = exp;
        }
      }
    }
    return {
      claimedCred:
        parsed.claimedCred &&
        typeof parsed.claimedCred.saltHex === 'string' &&
        typeof parsed.claimedCred.hashHex === 'string'
          ? parsed.claimedCred
          : null,
      sessions: validSessions,
    };
  } catch {
    return { claimedCred: null, sessions: {} };
  }
}

export async function savePersistedAdminAuth(data: PersistedAdminAuth): Promise<void> {
  await atomicWriteJson(ADMIN_AUTH_PATH, data, 0o600);
}
