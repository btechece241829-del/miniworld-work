import 'dotenv/config';
import { addSong, deleteSong, deleteAllSongs, listBuiltinSongs, listSongs, songFile, MAX_SONG_BYTES, SONG_MIME_EXT } from './src/server/musicStore.ts';
import express from 'express';
import compression from 'compression';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  ALLOWED_IMAGE_MIMES,
  bulkScaleArtworks,
  createPublishedArtwork,
  deleteArtworkRecord,
  getPublicGalleryPayload,
  getStoredImageDescriptor,
  loadPersistedAdminAuthSync,
  MAX_UPLOAD_BYTES,
  replaceArtworkImage,
  savePersistedAdminAuth,
  updateArtworkMetadata,
  type UploadArtworkMetaInput,
} from './src/server/galleryStore.ts';
import {
  DEFAULT_SOCIAL_PREFERENCES,
  SOCIAL_DECLINE_LOCKOUT_MS,
  SOCIAL_MAX_SERVER_DISTANCE,
  SOCIAL_PAIR_COOLDOWN_MS,
  SOCIAL_REQUEST_TTL_MS,
  SOCIAL_TIMELINES,
  type PairedSocialInteractionType,
  type SocialParticipantSlot,
  type SocialPreferences,
  type SocialSessionState,
} from './src/types/social.ts';
import {
  FERRIS_WHEEL,
  WHEEL_NPC_CABINS,
  WHEEL_SEAT_COUNT,
  type WheelSeatIndex,
} from './src/museum3d/ferrisWheelLayout.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type VisitorGender = 'male' | 'female';
type VisitorAnimState = 'idle' | 'walk' | 'run' | 'jump' | 'sit' | 'wave' | 'driving' | 'passenger' | 'dance';
type LuckyAnimState = 'idle' | 'walk' | 'run' | 'sit' | 'sniff' | 'sleep' | 'jump' | 'pet' | 'look' | 'bench_sit' | 'dance' | 'play_bow' | 'butterfly_catch' | 'pool_watch' | 'drink';
type VehicleSeatRole = 'none' | 'driver' | 'passenger';
type DayNightMode = 'auto' | 'day' | 'night';

interface LuckyState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  animState: LuckyAnimState;
  mode: 'follow' | 'sit';
  petNonce: number;
  barkNonce: number;
  updatedAt: number;
}

interface VisitorAppearance {
  gender: VisitorGender;
  presetId: string;
  hairId: string;
  hairColor: string;
  skinId: string;
  outfitId: string;
}

interface ConnectedVisitor {
  id: string;
  displayName: string;
  appearance: VisitorAppearance;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  animState: VisitorAnimState;
  waveNonce: number;
  vehicleRole: VehicleSeatRole;
  vehicleKind: 'none' | 'car' | 'bike';
  seatedSeatId?: string | null;
  wheelRide?: { cabin: number; seat: WheelSeatIndex } | null;
  socialPrefs: SocialPreferences;
  lucky?: LuckyState;
  updatedAt: number;
}

const occupiedSeats = new Map<string, string>(); // seatId -> visitorId
const occupiedWheelSeats = new Map<string, string>(); // cabin:seat -> visitorId

function wheelSeatKey(cabin: number, seat: WheelSeatIndex): string {
  return `${cabin}:${seat}`;
}

function releaseWheelReservation(visitorId: string): boolean {
  let released = false;
  for (const [key, occupantId] of occupiedWheelSeats.entries()) {
    if (occupantId === visitorId) {
      occupiedWheelSeats.delete(key);
      released = true;
    }
  }
  const visitor = visitors.get(visitorId);
  if (visitor) visitor.wheelRide = null;
  return released;
}

function wheelStatePayload() {
  const playerCabins = FERRIS_WHEEL.cabins - WHEEL_NPC_CABINS.length;
  const total = playerCabins * WHEEL_SEAT_COUNT;
  const occupied = occupiedWheelSeats.size;
  return {
    type: 'wheel:state' as const,
    occupied,
    total,
    available: Math.max(0, total - occupied),
    cabins: playerCabins,
  };
}

function releaseSeatReservation(visitorId: string): boolean {
  let released = false;
  for (const [seatId, vId] of occupiedSeats.entries()) {
    if (vId === visitorId) {
      occupiedSeats.delete(seatId);
      released = true;
    }
  }
  const v = visitors.get(visitorId);
  if (v && v.seatedSeatId) {
    v.seatedSeatId = null;
  }
  return released;
}

interface SharedVehicleState {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  steer: number;
  headlightsOn: boolean;
  driverId: string | null;
  driverName: string | null;
  passengerId: string | null;
  passengerName: string | null;
}

interface ClientSocket extends WebSocket {
  visitorId?: string;
  isAlive?: boolean;
  msgCount?: number;
  msgWindowStart?: number;
}

const VALID_PRESETS = new Set(['m_marcus', 'm_julian', 'm_soren', 'f_elena', 'f_nadia', 'f_claire']);
const VALID_HAIR = new Set(['m_swept', 'm_sidepart', 'm_textured', 'm_curls', 'f_layered', 'f_bun', 'f_bob', 'f_waves']);
const VALID_SKINS = new Set(['porcelain', 'fair_warm', 'olive', 'golden_tan', 'chestnut', 'espresso']);
const VALID_OUTFITS = new Set([
  'm_charcoal_coat',
  'm_camel_trench',
  'm_navy_suit',
  'm_slate_knit',
  'f_ivory_coat',
  'f_burgundy_suit',
  'f_charcoal_blazer',
  'f_sand_trench',
]);
const VALID_ANIM = new Set<VisitorAnimState>(['idle', 'walk', 'run', 'jump', 'sit', 'wave', 'driving', 'passenger', 'dance']);
const VALID_LUCKY_ANIM = new Set<LuckyAnimState>(['idle', 'walk', 'run', 'sit', 'sniff', 'sleep', 'jump', 'pet', 'look', 'bench_sit', 'dance', 'play_bow', 'butterfly_catch', 'pool_watch', 'drink']);
const VALID_ROLES = new Set<VehicleSeatRole>(['none', 'driver', 'passenger']);

interface SharedDJState {
  playbackStartedAt: number | null;
  playbackOffset: number;
  currentTrackId: string;
  isPlaying: boolean;
  controllerId: string | null;
  controllerName: string | null;
  queue: { requestId: string; trackId: string; title: string; artist: string; requestedBy: string; timestamp: number }[];
}

const djState: SharedDJState = {
  playbackStartedAt: Date.now(),
  playbackOffset: 0,
  currentTrackId: 'track-1',
  isPlaying: true,
  controllerId: null,
  controllerName: null,
  queue: [],
};

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Guest';
  const cleaned = raw
    .replace(/[<>]/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, 24);
  return cleaned || 'Guest';
}

function sanitizeVisitorId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (!/^[a-zA-Z0-9_-]{8,48}$/.test(raw)) return null;
  return raw;
}

function sanitizeAppearance(raw: unknown): VisitorAppearance {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const gender: VisitorGender = obj.gender === 'female' ? 'female' : 'male';
  const presetId = typeof obj.presetId === 'string' && VALID_PRESETS.has(obj.presetId)
    ? obj.presetId
    : gender === 'female' ? 'f_elena' : 'm_marcus';
  const hairId = typeof obj.hairId === 'string' && VALID_HAIR.has(obj.hairId)
    ? obj.hairId
    : gender === 'female' ? 'f_layered' : 'm_swept';
  const skinId = typeof obj.skinId === 'string' && VALID_SKINS.has(obj.skinId)
    ? obj.skinId
    : 'fair_warm';
  const outfitId = typeof obj.outfitId === 'string' && VALID_OUTFITS.has(obj.outfitId)
    ? obj.outfitId
    : gender === 'female' ? 'f_ivory_coat' : 'm_charcoal_coat';
  const hairColor = typeof obj.hairColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.hairColor)
    ? obj.hairColor
    : gender === 'female' ? '#241A14' : '#1B1613';
  return { gender, presetId, hairId, hairColor, skinId, outfitId };
}

function sanitizeAnim(raw: unknown): VisitorAnimState {
  if (typeof raw === 'string' && VALID_ANIM.has(raw as VisitorAnimState)) {
    return raw as VisitorAnimState;
  }
  return 'idle';
}

function sanitizeRole(raw: unknown): VehicleSeatRole {
  if (typeof raw === 'string' && VALID_ROLES.has(raw as VehicleSeatRole)) {
    return raw as VehicleSeatRole;
  }
  return 'none';
}

function sanitizeDayNightMode(raw: unknown): DayNightMode {
  return raw === 'day' || raw === 'night' ? raw : 'auto';
}

function sanitizeLuckyAnim(raw: unknown): LuckyAnimState {
  if (typeof raw === 'string' && VALID_LUCKY_ANIM.has(raw as LuckyAnimState)) {
    return raw as LuckyAnimState;
  }
  return 'idle';
}

function sanitizeLuckyState(raw: unknown, fallback: ConnectedVisitor, now: number): LuckyState {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const prev = fallback.lucky;
  return {
    x: clampNum(obj.x, -120, 120, prev?.x ?? fallback.x + 1.2),
    y: clampNum(obj.y, -2, 18, prev?.y ?? fallback.y),
    z: clampNum(obj.z, -80, 140, prev?.z ?? fallback.z + 0.6),
    yaw: clampNum(obj.yaw, -Math.PI * 8, Math.PI * 8, prev?.yaw ?? fallback.yaw),
    speed: clampNum(obj.speed, 0, 20, 0),
    animState: sanitizeLuckyAnim(obj.animState),
    mode: obj.mode === 'sit' ? 'sit' : 'follow',
    petNonce: typeof obj.petNonce === 'number' && Number.isFinite(obj.petNonce) ? Math.max(0, Math.floor(obj.petNonce)) : prev?.petNonce ?? 0,
    barkNonce: typeof obj.barkNonce === 'number' && Number.isFinite(obj.barkNonce) ? Math.max(0, Math.floor(obj.barkNonce)) : prev?.barkNonce ?? 0,
    updatedAt: now,
  };
}

const visitors = new Map<string, ConnectedVisitor>();
let luckyControllerId: string | null = null;
let sharedLucky: LuckyState | null = null;
let sharedDayNightMode: DayNightMode = 'auto';
const socketsByVisitor = new Map<string, ClientSocket>();
const allConnectedSockets = new Set<ClientSocket>();

interface PendingSocialRequest {
  requestId: string;
  type: PairedSocialInteractionType;
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  createdAt: number;
  expiresAt: number;
}

const pendingSocialRequests = new Map<string, PendingSocialRequest>();
const activeSocialSessions = new Map<string, SocialSessionState>();
const visitorActiveSession = new Map<string, string>();
const socialSessionTimers = new Map<string, ReturnType<typeof setTimeout>>();
const socialPairCooldowns = new Map<string, number>();

function getPairKey(a: string, b: string): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

function sanitizeSocialPrefs(raw: unknown): SocialPreferences {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    dnd: Boolean(obj.dnd),
    allowRomantic: obj.allowRomantic !== false,
  };
}

function sanitizeSocialType(raw: unknown): PairedSocialInteractionType | null {
  if (raw === 'handshake' || raw === 'hug' || raw === 'kiss') return raw;
  return null;
}

// Keep paired interaction anchors clear of museum structural pillars/walls where possible
function clampMidpointAwayFromWalls(x: number, z: number): { x: number; z: number } {
  let outX = clampNum(x, -23.1, 23.1, x);
  let outZ = clampNum(z, -27.1, 106.0, z);
  // Nudge gently clear of reception desk AABB [-2.2..2.2, 1.9..3.1]
  if (outX > -2.65 && outX < 2.65 && outZ > 1.45 && outZ < 3.55) {
    if (Math.abs(outZ - 1.45) < Math.abs(outZ - 3.55)) outZ = 1.4;
    else outZ = 3.6;
  }
  return { x: outX, z: outZ };
}

function endSocialSession(sessionId: string, reason: 'completed' | 'cancelled' | 'disconnected', byId?: string) {
  const session = activeSocialSessions.get(sessionId);
  if (!session) return;
  activeSocialSessions.delete(sessionId);
  if (visitorActiveSession.get(session.initiatorId) === sessionId) {
    visitorActiveSession.delete(session.initiatorId);
  }
  if (visitorActiveSession.get(session.partnerId) === sessionId) {
    visitorActiveSession.delete(session.partnerId);
  }
  const timer = socialSessionTimers.get(sessionId);
  if (timer) {
    clearTimeout(timer);
    socialSessionTimers.delete(sessionId);
  }
  socialPairCooldowns.set(
    getPairKey(session.initiatorId, session.partnerId),
    Date.now() + SOCIAL_PAIR_COOLDOWN_MS
  );
  broadcastJson({
    type: 'social:ended',
    sessionId,
    reason,
    byId: byId ?? null,
    serverNow: Date.now(),
  });
}

function clearPendingRequestsForVisitor(visitorId: string, reason: string) {
  for (const [reqId, req] of pendingSocialRequests.entries()) {
    if (req.fromId === visitorId || req.toId === visitorId) {
      pendingSocialRequests.delete(reqId);
      const otherId = req.fromId === visitorId ? req.toId : req.fromId;
      const otherSock = socketsByVisitor.get(otherId);
      if (otherSock && otherSock.readyState === WebSocket.OPEN) {
        otherSock.send(
          JSON.stringify({
            type: 'social:request_closed',
            requestId: reqId,
            reason,
          })
        );
      }
    }
  }
}

function validatePairAvailability(
  initiator: ConnectedVisitor,
  partner: ConnectedVisitor,
  kind: PairedSocialInteractionType
): { ok: true } | { ok: false; reason: string } {
  if (initiator.id === partner.id) return { ok: false, reason: 'Cannot interact with yourself.' };
  if (initiator.vehicleRole !== 'none' || partner.vehicleRole !== 'none') {
    return { ok: false, reason: 'Step out of the vehicle before interacting.' };
  }
  if (initiator.animState === 'sit' || partner.animState === 'sit') {
    return { ok: false, reason: 'Stand up before starting a close interaction.' };
  }
  if (visitorActiveSession.has(initiator.id) || visitorActiveSession.has(partner.id)) {
    return { ok: false, reason: 'Visitor is currently in another interaction.' };
  }
  if (partner.socialPrefs.dnd) {
    return { ok: false, reason: `${partner.displayName} has Do Not Disturb enabled.` };
  }
  if (kind === 'kiss') {
    if (!initiator.socialPrefs.allowRomantic) {
      return { ok: false, reason: 'Enable romantic interactions in your preferences first.' };
    }
    if (!partner.socialPrefs.allowRomantic) {
      return { ok: false, reason: `${partner.displayName} has opted out of romantic interactions.` };
    }
  }
  const dist = Math.hypot(partner.x - initiator.x, partner.z - initiator.z);
  const dy = Math.abs(partner.y - initiator.y);
  if (dist > SOCIAL_MAX_SERVER_DISTANCE || dy > 0.55) {
    return { ok: false, reason: `Move closer to ${partner.displayName} to interact.` };
  }
  return { ok: true };
}

// Matches VEHICLE_SPAWN_POS [9.2, 0, 86.2] & VEHICLE_SPAWN_YAW 0 in campusLayout.ts
const vehicleState: SharedVehicleState = {
  x: 9.2,
  z: 86.2,
  yaw: 0,
  speed: 0,
  steer: 0,
  headlightsOn: true,
  driverId: null,
  driverName: null,
  passengerId: null,
  passengerName: null,
};

// Independent two-seat superbike parked beside the car plaza.
const bikeState: SharedVehicleState = {
  x: 12.5,
  z: 98.5,
  yaw: 0,
  speed: 0,
  steer: 0,
  headlightsOn: true,
  driverId: null,
  driverName: null,
  passengerId: null,
  passengerName: null,
};

function broadcastJson(payload: unknown, excludeId?: string) {
  const encoded = JSON.stringify(payload);
  for (const [id, sock] of socketsByVisitor.entries()) {
    if (excludeId && id === excludeId) continue;
    if (sock.readyState === WebSocket.OPEN) {
      sock.send(encoded);
    }
  }
}

function broadcastGallerySync(
  reason: 'artwork:created' | 'artwork:replaced' | 'artwork:updated' | 'artwork:deleted' | 'gallery:bulk_scaled',
  gallery: Awaited<ReturnType<typeof getPublicGalleryPayload>>,
  artworkId?: string
) {
  const encoded = JSON.stringify({
    type: 'gallery:sync',
    reason,
    artworkId,
    gallery,
    ts: Date.now(),
  });
  for (const sock of allConnectedSockets) {
    if (sock.readyState === WebSocket.OPEN) {
      sock.send(encoded);
    }
  }
}

function releaseVehicleSeat(visitorId: string): boolean {
  let changed = false;
  if (vehicleState.driverId === visitorId) {
    vehicleState.driverId = null;
    vehicleState.driverName = null;
    vehicleState.speed = 0;
    vehicleState.steer = 0;
    changed = true;
  }
  if (vehicleState.passengerId === visitorId) {
    vehicleState.passengerId = null;
    vehicleState.passengerName = null;
    changed = true;
  }
  const v = visitors.get(visitorId);
  if (v && v.vehicleKind === 'car') {
    v.vehicleRole = 'none';
    v.vehicleKind = 'none';
    v.updatedAt = Date.now();
  }
  return changed;
}

function releaseBikeSeat(visitorId: string): boolean {
  let changed = false;
  if (bikeState.driverId === visitorId) {
    bikeState.driverId = null;
    bikeState.driverName = null;
    bikeState.speed = 0;
    bikeState.steer = 0;
    changed = true;
  }
  if (bikeState.passengerId === visitorId) {
    bikeState.passengerId = null;
    bikeState.passengerName = null;
    changed = true;
  }
  const v = visitors.get(visitorId);
  if (v && v.vehicleKind === 'bike') {
    v.vehicleRole = 'none';
    v.vehicleKind = 'none';
    v.updatedAt = Date.now();
  }
  return changed;
}

function removeVisitor(visitorId: string) {
  const activeSessionId = visitorActiveSession.get(visitorId);
  if (activeSessionId) {
    endSocialSession(activeSessionId, 'disconnected', visitorId);
  }
  clearPendingRequestsForVisitor(visitorId, 'Visitor disconnected.');
  releaseSeatReservation(visitorId);
  const wheelChanged = releaseWheelReservation(visitorId);
  const existed = visitors.delete(visitorId);
  socketsByVisitor.delete(visitorId);
  const vehChanged = releaseVehicleSeat(visitorId);
  const bikeChanged = releaseBikeSeat(visitorId);
  if (existed) {
    broadcastJson({ type: 'visitor:left', id: visitorId });
  }
  if (luckyControllerId === visitorId) {
    luckyControllerId = visitors.keys().next().value ?? null;
    if (!luckyControllerId) sharedLucky = null;
    if (sharedLucky) sharedLucky.mode = 'follow';
    broadcastJson({ type: 'lucky:shared', controllerId: luckyControllerId, state: sharedLucky });
  }
  if (vehChanged) {
    broadcastJson({ type: 'vehicle:state', vehicle: vehicleState });
  }
  if (bikeChanged) {
    broadcastJson({ type: 'bike:state', vehicle: bikeState });
  }
  if (wheelChanged) {
    broadcastJson(wheelStatePayload());
  }
  if (djState.controllerId === visitorId) {
    djState.controllerId = null;
    djState.controllerName = null;
    broadcastJson({ type: 'dj:state', dj: djState });
  }
}

// --- Server-side Master Admin PIN Verification (scrypt + timing-safe compare + persistent storage) ---
interface AdminCredRecord {
  saltHex: string;
  hashHex: string;
}

const persistedAdmin = loadPersistedAdminAuthSync();
let claimedAdminCred: AdminCredRecord | null = persistedAdmin.claimedCred;
const adminSessions = new Map<string, number>(Object.entries(persistedAdmin.sessions)); // token -> expiresAtMs
const ADMIN_SESSION_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours
const pinAttempts = new Map<string, { count: number; windowStart: number }>();

function persistAdminAuthState() {
  const now = Date.now();
  const activeSessions: Record<string, number> = {};
  for (const [tok, exp] of adminSessions.entries()) {
    if (exp > now) activeSessions[tok] = exp;
    else adminSessions.delete(tok);
  }
  void savePersistedAdminAuth({
    claimedCred: claimedAdminCred,
    sessions: activeSessions,
  }).catch((err) => {
    console.error('Failed to persist admin auth state:', err);
  });
}

function hashPinScrypt(pin: string, saltHex: string): string {
  return crypto.scryptSync(pin, Buffer.from(saltHex, 'hex'), 32).toString('hex');
}

function safeEqualText(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getEnvAdminPin(): string {
  return (process.env.MASTER_ADMIN_PIN || '').trim();
}

function verifyPinAgainstServer(pin: string): boolean {
  const trimmed = pin.trim();
  if (!trimmed) return false;
  const envPin = getEnvAdminPin();
  if (envPin.length > 0) {
    // Configured env secret always overrides any first-run claimed fallback hash
    const a = crypto.createHash('sha256').update(trimmed).digest('hex');
    const b = crypto.createHash('sha256').update(envPin).digest('hex');
    return safeEqualText(a, b);
  }
  if (!claimedAdminCred) return false;
  const candidate = hashPinScrypt(trimmed, claimedAdminCred.saltHex);
  return safeEqualText(candidate, claimedAdminCred.hashHex);
}

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = pinAttempts.get(ip);
  if (!entry || now - entry.windowStart > 60_000) {
    pinAttempts.set(ip, { count: 1, windowStart: now });
    return false;
  }
  entry.count += 1;
  return entry.count > 12;
}

function issueAdminSession(): string {
  const token = crypto.randomBytes(24).toString('hex');
  adminSessions.set(token, Date.now() + ADMIN_SESSION_TTL_MS);
  persistAdminAuthState();
  return token;
}

function extractBearerToken(req: express.Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token) return null;
  const exp = adminSessions.get(token);
  if (!exp || exp < Date.now()) {
    if (exp) {
      adminSessions.delete(token);
      persistAdminAuthState();
    }
    return null;
  }
  return token;
}

function requireAdminAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  if (!extractBearerToken(req)) {
    res.status(401).json({ ok: false, error: 'Administrator authentication required.' });
    return;
  }
  next();
}

function parseArtworkMetadataHeader(rawHeader: unknown): UploadArtworkMetaInput {
  if (typeof rawHeader !== 'string' || !rawHeader.trim()) return {};
  try {
    const decoded = decodeURIComponent(rawHeader);
    const parsed: unknown = JSON.parse(decoded);
    if (typeof parsed === 'object' && parsed !== null) {
      return parsed as UploadArtworkMetaInput;
    }
  } catch {
    // Fallback to raw JSON parse if unencoded
    try {
      const parsed: unknown = JSON.parse(rawHeader);
      if (typeof parsed === 'object' && parsed !== null) {
        return parsed as UploadArtworkMetaInput;
      }
    } catch {
      return {};
    }
  }
  return {};
}

async function startServer() {
  const initialSongs = [...await listBuiltinSongs(), ...await listSongs()];
  djState.currentTrackId = initialSongs[0]?.id ?? '';
  djState.isPlaying = initialSongs.length > 0;
  djState.playbackStartedAt = djState.isPlaying ? Date.now() : null;
  const app = express();
  const jsonParser = express.json({ limit: '64kb' });
  const rawImageParser = express.raw({
    type: (req) => {
      const ct = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      return ALLOWED_IMAGE_MIMES.has(ct);
    },
    limit: MAX_UPLOAD_BYTES,
  });
  const server = http.createServer(app);
  // Keep one predictable local entry point. Apache can proxy this same
  // listener to http://localhost, while `npm run dev` adds Vite hot reload.
  const port = Number(process.env.PORT) || 3188;
  const host = process.env.HOST || '127.0.0.1';
  const isProd = process.env.NODE_ENV === 'production';

  app.get('/api/health', (_req, res) => {
    const memory = process.memoryUsage();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      status: 'healthy',
      visitors: visitors.size,
      connections: allConnectedSockets.size,
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: Math.round(memory.rss / 1024 / 1024),
      node: process.version,
      environment: isProd ? 'production' : 'development',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/visitors/count', (_req, res) => {
    res.json({ count: visitors.size });
  });

  const songParser = express.raw({
    type: req => Boolean(SONG_MIME_EXT[String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()]),
    limit: MAX_SONG_BYTES,
  });
  app.get('/api/music', async (_req, res) => {
    try { res.setHeader('Cache-Control', 'no-store'); res.json({ songs: await listSongs(), builtins: await listBuiltinSongs() }); }
    catch { res.status(500).json({ error: 'Could not read the song library.' }); }
  });
  app.get('/api/music/:id/audio', async (req, res) => {
    try {
      const file = await songFile(req.params.id);
      if (!file) { res.status(404).end(); return; }
      res.type(file.mime);
      res.sendFile(file.path, err => { if (err && !res.headersSent) res.status(404).end(); });
    } catch { res.status(500).end(); }
  });
  app.post('/api/music', requireAdminAuth, songParser, async (req, res) => {
    try {
      const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (!Buffer.isBuffer(req.body)) { res.status(400).json({ error: 'Choose a supported audio file.' }); return; }
      const { song, duplicate } = await addSong(req.body, mime, {
        title: String(req.query.title || ''), artist: String(req.query.artist || ''),
        genre: String(req.query.genre || 'Other'), bpm: Number(req.query.bpm || 124),
      });
      if (!duplicate) broadcastJson({ type: 'music:updated' });
      res.status(duplicate ? 200 : 201).json({ song, duplicate });
    } catch (e) { res.status(400).json({ error: e instanceof Error ? e.message : 'Upload failed.' }); }
  });
  app.delete('/api/music', requireAdminAuth, async (_req, res) => {
    try {
      await deleteAllSongs();
      Object.assign(djState, { currentTrackId: '', isPlaying: false, playbackStartedAt: null, playbackOffset: 0, queue: [] });
      broadcastJson({ type: 'dj:state', dj: djState });
      broadcastJson({ type: 'music:updated' });
      res.json({ ok: true });
    } catch { res.status(500).json({ error: 'Could not clear the song library.' }); }
  });
  app.delete('/api/music/:id', requireAdminAuth, async (req, res) => {
    try {
      if (!await deleteSong(req.params.id)) { res.status(404).json({ error: 'Song not found.' }); return; }
      if (djState.currentTrackId === req.params.id) {
        djState.currentTrackId = '';
        djState.isPlaying = false;
        djState.playbackStartedAt = null;
        djState.playbackOffset = 0;
      }
      djState.queue = djState.queue.filter(item => item.trackId !== req.params.id);
      broadcastJson({ type: 'dj:state', dj: djState });
      broadcastJson({ type: 'music:updated' });
      res.json({ ok: true });
    } catch { res.status(500).json({ error: 'Could not delete the song.' }); }
  });

  app.get('/api/admin/status', (req, res) => {
    const envSet = getEnvAdminPin().length > 0;
    const token = extractBearerToken(req);
    const source: 'env' | 'claimed' | 'none' = envSet ? 'env' : claimedAdminCred ? 'claimed' : 'none';
    res.json({
      configured: envSet || claimedAdminCred !== null,
      source,
      unlocked: token !== null,
    });
  });

  app.get('/api/admin/overview', requireAdminAuth, async (_req, res) => {
    try {
      const [songs, builtins] = await Promise.all([listSongs(), listBuiltinSongs()]);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        uptimeSeconds: Math.round(process.uptime()),
        visitors: visitors.size,
        memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
        music: { uploaded: songs.length, builtins: builtins.length },
        wheel: wheelStatePayload(),
        node: process.version,
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Could not read server overview.' });
    }
  });

  app.post('/api/admin/setup', jsonParser, (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (isRateLimited(ip)) {
      res.status(429).json({ ok: false, error: 'Too many attempts. Please wait a minute.' });
      return;
    }
    if (getEnvAdminPin().length > 0 || claimedAdminCred !== null) {
      res.status(409).json({ ok: false, error: 'Admin PIN is already configured.' });
      return;
    }
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (pin.length < 4 || pin.length > 64) {
      res.status(400).json({ ok: false, error: 'PIN must be between 4 and 64 characters.' });
      return;
    }
    const saltHex = crypto.randomBytes(16).toString('hex');
    const hashHex = hashPinScrypt(pin, saltHex);
    claimedAdminCred = { saltHex, hashHex };
    const token = issueAdminSession();
    res.json({ ok: true, token, source: 'claimed' });
  });

  app.post('/api/admin/verify', jsonParser, (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (isRateLimited(ip)) {
      res.status(429).json({ ok: false, error: 'Too many attempts. Please wait a minute.' });
      return;
    }
    if (getEnvAdminPin().length === 0 && claimedAdminCred === null) {
      res.status(400).json({ ok: false, error: 'Admin PIN is not configured yet.' });
      return;
    }
    const pin = typeof req.body?.pin === 'string' ? req.body.pin : '';
    if (!verifyPinAgainstServer(pin)) {
      res.status(401).json({ ok: false, error: 'Incorrect Master Admin PIN.' });
      return;
    }
    const token = issueAdminSession();
    res.json({ ok: true, token });
  });

  app.post('/api/admin/change', jsonParser, (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (isRateLimited(ip)) {
      res.status(429).json({ ok: false, error: 'Too many attempts. Please wait a minute.' });
      return;
    }
    if (getEnvAdminPin().length > 0) {
      res.status(403).json({
        ok: false,
        error: 'PIN is managed via server secret MASTER_ADMIN_PIN. Update it in Settings -> Secrets.',
      });
      return;
    }
    const currentPin = typeof req.body?.currentPin === 'string' ? req.body.currentPin : '';
    const nextPin = typeof req.body?.nextPin === 'string' ? req.body.nextPin.trim() : '';
    if (nextPin.length < 4 || nextPin.length > 64) {
      res.status(400).json({ ok: false, error: 'New PIN must be between 4 and 64 characters.' });
      return;
    }
    if (!verifyPinAgainstServer(currentPin)) {
      res.status(401).json({ ok: false, error: 'Current PIN is incorrect.' });
      return;
    }
    const saltHex = crypto.randomBytes(16).toString('hex');
    claimedAdminCred = { saltHex, hashHex: hashPinScrypt(nextPin, saltHex) };
    adminSessions.clear();
    const token = issueAdminSession();
    res.json({ ok: true, token });
  });

  app.post('/api/admin/logout', (req, res) => {
    const auth = req.headers.authorization;
    if (auth && auth.startsWith('Bearer ')) {
      adminSessions.delete(auth.slice(7).trim());
      persistAdminAuthState();
    }
    res.json({ ok: true });
  });

  // --- Centralized Gallery & Permanent Image Routes ---
  app.get('/api/gallery', async (_req, res) => {
    try {
      const gallery = await getPublicGalleryPayload();
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, gallery });
    } catch (error) {
      console.error('Failed to read centralized gallery:', error);
      res.status(500).json({ ok: false, error: 'Could not load gallery.' });
    }
  });

  app.get('/api/artworks', async (_req, res) => {
    try {
      const gallery = await getPublicGalleryPayload();
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, artworks: gallery.artworks });
    } catch (error) {
      console.error('Failed to read artworks:', error);
      res.status(500).json({ ok: false, error: 'Could not load artworks.' });
    }
  });

  app.get('/api/artworks/:id/image', async (req, res) => {
    const id = req.params.id;
    if (!/^art-[a-zA-Z0-9-]+$/.test(id)) {
      res.status(400).json({ ok: false, error: 'Invalid artwork ID.' });
      return;
    }
    try {
      const descriptor = await getStoredImageDescriptor(id);
      if (!descriptor || !fs.existsSync(descriptor.filePath)) {
        res.status(404).json({ ok: false, error: 'Image not found.' });
        return;
      }

      const etag = `"${descriptor.sha256}"`;
      if (req.headers['if-none-match'] === etag) {
        res.status(304).end();
        return;
      }

      res.setHeader('Content-Type', descriptor.mimeType);
      res.setHeader('ETag', etag);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (req.query.v === descriptor.version) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        res.setHeader('Cache-Control', 'no-cache');
      }
      res.sendFile(descriptor.filePath);
    } catch (error) {
      console.error('Failed to serve stored artwork image:', error);
      res.status(500).json({ ok: false, error: 'Could not load image.' });
    }
  });

  app.post('/api/artworks/upload', requireAdminAuth, rawImageParser, async (req, res) => {
    try {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({
          ok: false,
          error: 'Upload a valid JPG, JPEG, PNG, or WebP image file (max 15 MB).',
        });
        return;
      }
      const meta = parseArtworkMetadataHeader(req.headers['x-artwork-metadata']);
      const { created } = await createPublishedArtwork(req.body, meta);
      const gallery = await getPublicGalleryPayload();
      broadcastGallerySync('artwork:created', gallery, created.id);
      res.status(201).json({ ok: true, artwork: created, gallery });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to upload artwork.';
      res.status(400).json({ ok: false, error: message });
    }
  });

  app.put('/api/artworks/:id/replace', requireAdminAuth, rawImageParser, async (req, res) => {
    const id = req.params.id;
    if (!/^art-[a-zA-Z0-9-]+$/.test(id)) {
      res.status(400).json({ ok: false, error: 'Invalid artwork ID.' });
      return;
    }
    try {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({
          ok: false,
          error: 'Upload a valid JPG, JPEG, PNG, or WebP image file (max 15 MB).',
        });
        return;
      }
      const meta = parseArtworkMetadataHeader(req.headers['x-artwork-metadata']);
      const updated = await replaceArtworkImage(id, req.body, meta);
      if (!updated) {
        res.status(404).json({ ok: false, error: 'Artwork not found.' });
        return;
      }
      const gallery = await getPublicGalleryPayload();
      broadcastGallerySync('artwork:replaced', gallery, updated.id);
      res.json({ ok: true, artwork: updated, gallery });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to replace artwork image.';
      res.status(400).json({ ok: false, error: message });
    }
  });

  app.patch('/api/artworks/:id', requireAdminAuth, jsonParser, async (req, res) => {
    const id = req.params.id;
    if (!/^art-[a-zA-Z0-9-]+$/.test(id)) {
      res.status(400).json({ ok: false, error: 'Invalid artwork ID.' });
      return;
    }
    if (typeof req.body !== 'object' || req.body === null) {
      res.status(400).json({ ok: false, error: 'Invalid update payload.' });
      return;
    }
    try {
      const updated = await updateArtworkMetadata(id, req.body as Record<string, unknown>);
      if (!updated) {
        res.status(404).json({ ok: false, error: 'Artwork not found.' });
        return;
      }
      const gallery = await getPublicGalleryPayload();
      broadcastGallerySync('artwork:updated', gallery, updated.id);
      res.json({ ok: true, artwork: updated, gallery });
    } catch (error) {
      console.error('Failed to update artwork:', error);
      res.status(500).json({ ok: false, error: 'Could not update artwork.' });
    }
  });

  app.post('/api/artworks/bulk-scale', requireAdminAuth, jsonParser, async (req, res) => {
    try {
      await bulkScaleArtworks(req.body?.scale);
      const gallery = await getPublicGalleryPayload();
      broadcastGallerySync('gallery:bulk_scaled', gallery);
      res.json({ ok: true, gallery });
    } catch (error) {
      console.error('Failed to bulk update artwork scale:', error);
      res.status(500).json({ ok: false, error: 'Could not update wall sizes.' });
    }
  });

  app.delete('/api/artworks/:id', requireAdminAuth, async (req, res) => {
    const id = req.params.id;
    if (!/^art-[a-zA-Z0-9-]+$/.test(id)) {
      res.status(400).json({ ok: false, error: 'Invalid artwork ID.' });
      return;
    }
    try {
      const deleted = await deleteArtworkRecord(id);
      if (!deleted) {
        res.status(404).json({ ok: false, error: 'Artwork not found.' });
        return;
      }
      const gallery = await getPublicGalleryPayload();
      broadcastGallerySync('artwork:deleted', gallery, id);
      res.json({ ok: true, gallery });
    } catch (error) {
      console.error('Failed to delete artwork:', error);
      res.status(500).json({ ok: false, error: 'Could not delete artwork.' });
    }
  });

  // Handle oversized upload payload cleanly
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.too.large') {
      res.status(413).json({ ok: false, error: 'Image exceeds maximum allowed size of 15 MB.' });
      return;
    }
    next(err);
  });

  const wss = new WebSocketServer({
    server,
    path: '/ws/visitors',
    maxPayload: 4096,
    verifyClient: ({ origin, req }: { origin?: string; req: http.IncomingMessage }) => {
      if (!origin) return true;
      try {
        const originHost = new URL(origin).hostname.toLowerCase();
        const forwardedRaw = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
        const hostRaw = String(req.headers.host || '').trim();
        const hostnameOnly = (raw: string) => {
          if (!raw) return '';
          try {
            return new URL(`http://${raw}`).hostname.toLowerCase();
          } catch {
            return raw.toLowerCase().replace(/^\[/, '').replace(/\]$/, '').split(':')[0];
          }
        };
        // Compare hostnames rather than ports: Apache may serve the page on
        // port 80/8089 while forwarding WebSockets to Node on port 3191.
        if (originHost && originHost === hostnameOnly(forwardedRaw)) return true;
        if (originHost && originHost === hostnameOnly(hostRaw)) return true;
        // Allow localhost / 127.0.0.1 in local dev
        if (/^(localhost|127\.0\.0\.1)$/.test(originHost)) return true;
        return false;
      } catch {
        return false;
      }
    },
  });

  wss.on('connection', (rawSocket) => {
    const ws = rawSocket as ClientSocket;
    ws.isAlive = true;
    ws.msgCount = 0;
    ws.msgWindowStart = Date.now();
    allConnectedSockets.add(ws);

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', (data) => {
      // Per-socket simple rate limiting (max 45 msgs / second)
      const now = Date.now();
      if (!ws.msgWindowStart || now - ws.msgWindowStart > 1000) {
        ws.msgWindowStart = now;
        ws.msgCount = 0;
      }
      ws.msgCount = (ws.msgCount || 0) + 1;
      if (ws.msgCount > 45) return;

      let msg: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(data.toString('utf8'));
        if (typeof parsed !== 'object' || parsed === null) return;
        msg = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;
      if (typeof type !== 'string') return;

      if (type === 'gallery:subscribe') {
        void getPublicGalleryPayload()
          .then((gallery) => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'gallery:sync', reason: 'initial', gallery, ts: Date.now() }));
            }
          })
          .catch(() => {});
        return;
      }

      if (type === 'join') {
        const visitorId = sanitizeVisitorId(msg.id);
        if (!visitorId) return;

        // If the same session ID reconnects, close the stale socket cleanly
        const prevSock = socketsByVisitor.get(visitorId);
        if (prevSock && prevSock !== ws && prevSock.readyState === WebSocket.OPEN) {
          prevSock.terminate();
        }

        const displayName = sanitizeName(msg.displayName);
        const appearance = sanitizeAppearance(msg.appearance);
        const socialPrefs = sanitizeSocialPrefs(msg.socialPrefs ?? DEFAULT_SOCIAL_PREFERENCES);
        const x = clampNum(msg.x, -120, 120, -2.5);
        const y = clampNum(msg.y, -2, 18, 0);
        const z = clampNum(msg.z, -80, 140, 96);
        const yaw = clampNum(msg.yaw, -Math.PI * 8, Math.PI * 8, 0);
        const animState = sanitizeAnim(msg.animState);

        const visitor: ConnectedVisitor = {
          id: visitorId,
          displayName,
          appearance,
          x,
          y,
          z,
          yaw,
          speed: 0,
          animState,
          waveNonce: 0,
          vehicleRole: 'none',
          vehicleKind: 'none',
          socialPrefs,
          lucky:
            msg.lucky && typeof msg.lucky === 'object'
              ? sanitizeLuckyState(msg.lucky, {
                  id: visitorId,
                  displayName,
                  appearance,
                  x,
                  y,
                  z,
                  yaw,
                  speed: 0,
                  animState,
                  waveNonce: 0,
                  vehicleRole: 'none',
                  vehicleKind: 'none',
                  socialPrefs,
                  updatedAt: now,
                }, now)
              : undefined,
          updatedAt: now,
        };

        ws.visitorId = visitorId;
        visitors.set(visitorId, visitor);
        socketsByVisitor.set(visitorId, ws);
        if (!luckyControllerId) luckyControllerId = visitorId;

        // Send full snapshot to the newly joined visitor
        ws.send(
          JSON.stringify({
            type: 'init',
            selfId: visitorId,
            serverNow: now,
            visitors: Array.from(visitors.values()).filter((v) => v.id !== visitorId),
            vehicle: vehicleState,
            bike: bikeState,
            socialSessions: Array.from(activeSocialSessions.values()),
            occupiedSeats: Array.from(occupiedSeats.entries()),
            dj: djState,
            luckyShared: { controllerId: luckyControllerId, state: sharedLucky },
            wheel: wheelStatePayload(),
            skyMode: sharedDayNightMode,
          })
        );

        // Announce to everyone else
        broadcastJson({ type: 'visitor:joined', visitor }, visitorId);
        broadcastJson({ type: 'lucky:shared', controllerId: luckyControllerId, state: sharedLucky });
        return;
      }

      const visitorId = ws.visitorId;
      if (!visitorId) return;
      const self = visitors.get(visitorId);
      if (!self) return;

      if (type === 'profile:update') {
        self.displayName = sanitizeName(msg.displayName);
        self.appearance = sanitizeAppearance(msg.appearance);
        self.updatedAt = now;
        if (vehicleState.driverId === visitorId) vehicleState.driverName = self.displayName;
        if (vehicleState.passengerId === visitorId) vehicleState.passengerName = self.displayName;
        if (bikeState.driverId === visitorId) bikeState.driverName = self.displayName;
        if (bikeState.passengerId === visitorId) bikeState.passengerName = self.displayName;
        broadcastJson({ type: 'visitor:joined', visitor: self }, visitorId);
        return;
      }

      if (type === 'move') {
        self.x = clampNum(msg.x, -120, 120, self.x);
        self.y = clampNum(msg.y, -2, 18, self.y);
        self.z = clampNum(msg.z, -80, 140, self.z);
        self.yaw = clampNum(msg.yaw, -Math.PI * 8, Math.PI * 8, self.yaw);
        self.speed = clampNum(msg.speed, 0, 25, 0);
        self.animState = sanitizeAnim(msg.animState);
        self.vehicleRole = sanitizeRole(msg.vehicleRole);
        self.updatedAt = now;

        broadcastJson(
          {
            type: 'visitor:moved',
            id: visitorId,
            x: self.x,
            y: self.y,
            z: self.z,
            yaw: self.yaw,
            speed: self.speed,
            animState: self.animState,
            vehicleRole: self.vehicleRole,
          },
          visitorId
        );
        return;
      }

      if (type === 'wave') {
        const targetId = sanitizeVisitorId(msg.targetId);
        self.waveNonce += 1;
        self.animState = 'wave';
        self.updatedAt = now;
        broadcastJson(
          {
            type: 'visitor:wave',
            id: visitorId,
            waveNonce: self.waveNonce,
            targetId: targetId ?? null,
            fromName: self.displayName,
          },
          visitorId
        );
        return;
      }

      if (type === 'lucky:command') {
        const action = msg.action;
        if (action !== 'follow' && action !== 'sit' && action !== 'come' && action !== 'pet') return;
        luckyControllerId = visitorId;
        sharedLucky = sanitizeLuckyState({ ...(sharedLucky ?? {}), mode: action === 'sit' ? 'sit' : action === 'pet' ? sharedLucky?.mode ?? 'follow' : 'follow' }, { ...self, lucky: sharedLucky ?? undefined }, now);
        broadcastJson({ type: 'lucky:shared', controllerId: visitorId, state: sharedLucky, action });
        return;
      }

      if (type === 'lucky:update') {
        if (visitorId !== luckyControllerId) return;
        sharedLucky = sanitizeLuckyState(msg.lucky ?? msg, { ...self, lucky: sharedLucky ?? undefined }, now);
        self.updatedAt = now;
        broadcastJson(
          {
            type: 'lucky:updated',
            id: visitorId,
            lucky: sharedLucky,
          },
          visitorId
        );
        return;
      }

      if (type === 'lucky:action') {
        if (visitorId !== luckyControllerId) return;
        const action = msg.action === 'pet' || msg.action === 'bark' || msg.action === 'jump' ? msg.action : null;
        if (!action) return;
        if (!sharedLucky) {
          sharedLucky = sanitizeLuckyState({}, self, now);
        }
        if (action === 'pet') sharedLucky.petNonce += 1;
        if (action === 'bark') sharedLucky.barkNonce += 1;
        sharedLucky.updatedAt = now;
        broadcastJson(
          {
            type: 'lucky:action',
            id: visitorId,
            action,
            petNonce: sharedLucky.petNonce,
            barkNonce: sharedLucky.barkNonce,
          },
          visitorId
        );
        return;
      }

      if (type === 'social:prefs') {
        self.socialPrefs = sanitizeSocialPrefs(msg.prefs);
        self.updatedAt = now;
        broadcastJson({ type: 'social:prefs_updated', id: visitorId, socialPrefs: self.socialPrefs }, visitorId);
        return;
      }

      if (type === 'world:sky') {
        sharedDayNightMode = sanitizeDayNightMode(msg.mode);
        // Broadcast to the sender as well as other visitors so the server's
        // authoritative world state is applied consistently everywhere.
        broadcastJson({ type: 'world:sky', mode: sharedDayNightMode, changedBy: visitorId });
        return;
      }

      if (type === 'social:request') {
        const toId = sanitizeVisitorId(msg.toId);
        const kind = sanitizeSocialType(msg.interactionType);
        if (!toId || !kind) return;
        const partner = visitors.get(toId);
        if (!partner) {
          ws.send(JSON.stringify({ type: 'social:notice', message: 'Visitor is no longer nearby.' }));
          return;
        }
        const pairKey = getPairKey(visitorId, toId);
        const cooldownUntil = socialPairCooldowns.get(pairKey) ?? 0;
        if (now < cooldownUntil) {
          const waitSec = Math.ceil((cooldownUntil - now) / 1000);
          ws.send(JSON.stringify({ type: 'social:notice', message: `Please wait ${waitSec}s before sending another request.` }));
          return;
        }

        // Prevent duplicate pending requests from same initiator
        for (const req of pendingSocialRequests.values()) {
          if (req.fromId === visitorId && req.expiresAt > now) {
            ws.send(JSON.stringify({ type: 'social:notice', message: 'Wait for your current invitation to complete or expire.' }));
            return;
          }
          if (req.toId === toId && req.fromId === visitorId && req.expiresAt > now) {
            return;
          }
        }

        const check = validatePairAvailability(self, partner, kind);
        if (!check.ok) {
          ws.send(JSON.stringify({ type: 'social:notice', message: check.reason }));
          return;
        }

        const requestId = `sr_${crypto.randomBytes(6).toString('hex')}`;
        const pending: PendingSocialRequest = {
          requestId,
          type: kind,
          fromId: visitorId,
          fromName: self.displayName,
          toId,
          toName: partner.displayName,
          createdAt: now,
          expiresAt: now + SOCIAL_REQUEST_TTL_MS,
        };
        pendingSocialRequests.set(requestId, pending);
        socialPairCooldowns.set(pairKey, now + SOCIAL_PAIR_COOLDOWN_MS);

        ws.send(JSON.stringify({ type: 'social:outgoing', request: pending, serverNow: now }));
        const targetSock = socketsByVisitor.get(toId);
        if (targetSock && targetSock.readyState === WebSocket.OPEN) {
          targetSock.send(JSON.stringify({ type: 'social:incoming', request: pending, serverNow: now }));
        }
        return;
      }

      if (type === 'social:respond') {
        const requestId = typeof msg.requestId === 'string' ? msg.requestId : '';
        const decision = msg.decision === 'accept' || msg.decision === 'decline' || msg.decision === 'cancel' ? msg.decision : null;
        if (!requestId || !decision) return;
        const pending = pendingSocialRequests.get(requestId);
        if (!pending) return;

        if (decision === 'cancel') {
          if (pending.fromId !== visitorId && pending.toId !== visitorId) return;
          pendingSocialRequests.delete(requestId);
          const otherId = pending.fromId === visitorId ? pending.toId : pending.fromId;
          const otherSock = socketsByVisitor.get(otherId);
          if (otherSock && otherSock.readyState === WebSocket.OPEN) {
            otherSock.send(JSON.stringify({ type: 'social:request_closed', requestId, reason: 'Invitation cancelled.' }));
          }
          ws.send(JSON.stringify({ type: 'social:request_closed', requestId, reason: 'Invitation cancelled.' }));
          return;
        }

        if (pending.toId !== visitorId) return;
        pendingSocialRequests.delete(requestId);
        const initiator = visitors.get(pending.fromId);
        const initiatorSock = socketsByVisitor.get(pending.fromId);

        if (now > pending.expiresAt) {
          ws.send(JSON.stringify({ type: 'social:request_closed', requestId, reason: 'Invitation expired.' }));
          return;
        }

        if (decision === 'decline') {
          socialPairCooldowns.set(getPairKey(pending.fromId, pending.toId), now + SOCIAL_DECLINE_LOCKOUT_MS);
          if (initiatorSock && initiatorSock.readyState === WebSocket.OPEN) {
            initiatorSock.send(
              JSON.stringify({
                type: 'social:request_closed',
                requestId,
                reason: `${self.displayName} declined the ${pending.type}.`,
              })
            );
          }
          ws.send(JSON.stringify({ type: 'social:request_closed', requestId, reason: 'Declined.' }));
          return;
        }

        if (!initiator) {
          ws.send(JSON.stringify({ type: 'social:request_closed', requestId, reason: 'Visitor disconnected.' }));
          return;
        }

        const check = validatePairAvailability(initiator, self, pending.type);
        if (!check.ok) {
          const msgText = check.reason;
          ws.send(JSON.stringify({ type: 'social:request_closed', requestId, reason: msgText }));
          if (initiatorSock && initiatorSock.readyState === WebSocket.OPEN) {
            initiatorSock.send(JSON.stringify({ type: 'social:request_closed', requestId, reason: msgText }));
          }
          return;
        }

        // Compute authoritative obstacle-safe facing anchor slots
        const timeline = SOCIAL_TIMELINES[pending.type];
        const dx = self.x - initiator.x;
        const dz = self.z - initiator.z;
        const dist = Math.hypot(dx, dz);
        let nx: number;
        let nz: number;
        if (dist > 0.05) {
          nx = dx / dist;
          nz = dz / dist;
        } else {
          nx = -Math.sin(initiator.yaw);
          nz = -Math.cos(initiator.yaw);
        }

        const rawMidX = (initiator.x + self.x) * 0.5;
        const rawMidZ = (initiator.z + self.z) * 0.5;
        const safeMid = clampMidpointAwayFromWalls(rawMidX, rawMidZ);
        const halfDist = timeline.stanceDistance * 0.5;
        const baseY = (initiator.y + self.y) * 0.5;

        const initiatorYaw = Math.atan2(-nx, -nz);
        const partnerYaw = Math.atan2(nx, nz);

        const initiatorSlot: SocialParticipantSlot = {
          visitorId: initiator.id,
          displayName: initiator.displayName,
          role: 'initiator',
          startX: initiator.x,
          startY: initiator.y,
          startZ: initiator.z,
          startYaw: initiator.yaw,
          targetX: safeMid.x - nx * halfDist,
          targetY: baseY,
          targetZ: safeMid.z - nz * halfDist,
          targetYaw: initiatorYaw,
          appearance: initiator.appearance,
        };
        const partnerSlot: SocialParticipantSlot = {
          visitorId: self.id,
          displayName: self.displayName,
          role: 'partner',
          startX: self.x,
          startY: self.y,
          startZ: self.z,
          startYaw: self.yaw,
          targetX: safeMid.x + nx * halfDist,
          targetY: baseY,
          targetZ: safeMid.z + nz * halfDist,
          targetYaw: partnerYaw,
          appearance: self.appearance,
        };

        const sessionId = `ss_${crypto.randomBytes(6).toString('hex')}`;
        const totalDurationMs =
          timeline.approachDurationMs +
          timeline.prepareDurationMs +
          timeline.activeDurationMs +
          timeline.releaseDurationMs;

        const session: SocialSessionState = {
          sessionId,
          type: pending.type,
          initiatorId: initiator.id,
          partnerId: self.id,
          startedAt: now,
          approachDurationMs: timeline.approachDurationMs,
          prepareDurationMs: timeline.prepareDurationMs,
          activeDurationMs: timeline.activeDurationMs,
          releaseDurationMs: timeline.releaseDurationMs,
          totalDurationMs,
          initiatorSlot,
          partnerSlot,
        };

        activeSocialSessions.set(sessionId, session);
        visitorActiveSession.set(initiator.id, sessionId);
        visitorActiveSession.set(self.id, sessionId);
        clearPendingRequestsForVisitor(initiator.id, 'Started another interaction.');
        clearPendingRequestsForVisitor(self.id, 'Started another interaction.');

        const timer = setTimeout(() => {
          endSocialSession(sessionId, 'completed');
        }, totalDurationMs + 90);
        socialSessionTimers.set(sessionId, timer);

        broadcastJson({
          type: 'social:started',
          requestId,
          session,
          serverNow: now,
        });
        return;
      }

      if (type === 'social:cancel') {
        clearPendingRequestsForVisitor(visitorId, 'Cancelled.');
        const sessionId = visitorActiveSession.get(visitorId);
        if (sessionId) {
          endSocialSession(sessionId, 'cancelled', visitorId);
        }
        return;
      }

      if (type === 'vehicle:enter') {
        if (self.vehicleKind === 'bike') {
          releaseBikeSeat(visitorId);
          broadcastJson({ type: 'bike:state', vehicle: bikeState });
        }
        const requested = msg.role === 'passenger' ? 'passenger' : 'driver';
        if (requested === 'driver') {
          if (!vehicleState.driverId || vehicleState.driverId === visitorId) {
            if (vehicleState.passengerId === visitorId) {
              vehicleState.passengerId = null;
              vehicleState.passengerName = null;
            }
            vehicleState.driverId = visitorId;
            vehicleState.driverName = self.displayName;
            self.vehicleRole = 'driver';
            self.vehicleKind = 'car';
            self.animState = 'driving';
            ws.send(JSON.stringify({ type: 'vehicle:entered', role: 'driver', vehicle: vehicleState }));
            broadcastJson({ type: 'vehicle:state', vehicle: vehicleState });
          } else if (!vehicleState.passengerId) {
            // Driver seat taken -> offer passenger seat seamlessly
            vehicleState.passengerId = visitorId;
            vehicleState.passengerName = self.displayName;
            self.vehicleRole = 'passenger';
            self.vehicleKind = 'car';
            self.animState = 'passenger';
            ws.send(JSON.stringify({ type: 'vehicle:entered', role: 'passenger', vehicle: vehicleState }));
            broadcastJson({ type: 'vehicle:state', vehicle: vehicleState });
          } else {
            ws.send(JSON.stringify({ type: 'vehicle:denied', reason: 'Car seats are currently occupied.' }));
          }
        } else {
          if (!vehicleState.passengerId || vehicleState.passengerId === visitorId) {
            if (vehicleState.driverId === visitorId) {
              vehicleState.driverId = null;
              vehicleState.driverName = null;
            }
            vehicleState.passengerId = visitorId;
            vehicleState.passengerName = self.displayName;
            self.vehicleRole = 'passenger';
            self.vehicleKind = 'car';
            self.animState = 'passenger';
            ws.send(JSON.stringify({ type: 'vehicle:entered', role: 'passenger', vehicle: vehicleState }));
            broadcastJson({ type: 'vehicle:state', vehicle: vehicleState });
          } else {
            ws.send(JSON.stringify({ type: 'vehicle:denied', reason: 'Passenger seat is currently occupied.' }));
          }
        }
        return;
      }

      if (type === 'vehicle:exit') {
        if (releaseVehicleSeat(visitorId)) {
          self.animState = 'idle';
          broadcastJson({ type: 'vehicle:state', vehicle: vehicleState });
        }
        return;
      }

      if (type === 'bike:enter') {
        if (self.vehicleKind === 'car') {
          releaseVehicleSeat(visitorId);
          broadcastJson({ type: 'vehicle:state', vehicle: vehicleState });
        }
        const requested = msg.role === 'passenger' ? 'passenger' : 'driver';
        if (requested === 'driver') {
          if (!bikeState.driverId || bikeState.driverId === visitorId) {
            if (bikeState.passengerId === visitorId) {
              bikeState.passengerId = null;
              bikeState.passengerName = null;
            }
            bikeState.driverId = visitorId;
            bikeState.driverName = self.displayName;
            self.vehicleRole = 'driver';
            self.vehicleKind = 'bike';
            self.animState = 'driving';
            ws.send(JSON.stringify({ type: 'bike:entered', role: 'driver', vehicle: bikeState }));
            broadcastJson({ type: 'bike:state', vehicle: bikeState });
          } else if (!bikeState.passengerId) {
            bikeState.passengerId = visitorId;
            bikeState.passengerName = self.displayName;
            self.vehicleRole = 'passenger';
            self.vehicleKind = 'bike';
            self.animState = 'passenger';
            ws.send(JSON.stringify({ type: 'bike:entered', role: 'passenger', vehicle: bikeState }));
            broadcastJson({ type: 'bike:state', vehicle: bikeState });
          } else {
            ws.send(JSON.stringify({ type: 'bike:denied', reason: 'Superbike seats are currently occupied.' }));
          }
        } else if (!bikeState.passengerId || bikeState.passengerId === visitorId) {
          if (bikeState.driverId === visitorId) {
            bikeState.driverId = null;
            bikeState.driverName = null;
          }
          bikeState.passengerId = visitorId;
          bikeState.passengerName = self.displayName;
          self.vehicleRole = 'passenger';
          self.vehicleKind = 'bike';
          self.animState = 'passenger';
          ws.send(JSON.stringify({ type: 'bike:entered', role: 'passenger', vehicle: bikeState }));
          broadcastJson({ type: 'bike:state', vehicle: bikeState });
        } else {
          ws.send(JSON.stringify({ type: 'bike:denied', reason: 'Passenger seat is currently occupied.' }));
        }
        return;
      }

      if (type === 'bike:exit') {
        if (bikeState.driverId === visitorId) {
          bikeState.x = clampNum(msg.x, -120, 120, bikeState.x);
          bikeState.z = clampNum(msg.z, -80, 140, bikeState.z);
          bikeState.yaw = clampNum(msg.yaw, -Math.PI * 8, Math.PI * 8, bikeState.yaw);
        }
        if (releaseBikeSeat(visitorId)) {
          self.animState = 'idle';
          broadcastJson({ type: 'bike:state', vehicle: bikeState });
        }
        return;
      }

      if (type === 'bike:sync') {
        if (bikeState.driverId !== visitorId) return;
        bikeState.x = clampNum(msg.x, -120, 120, bikeState.x);
        bikeState.z = clampNum(msg.z, -80, 140, bikeState.z);
        bikeState.yaw = clampNum(msg.yaw, -Math.PI * 8, Math.PI * 8, bikeState.yaw);
        bikeState.speed = clampNum(msg.speed, -10, 24, 0);
        bikeState.steer = clampNum(msg.steer, -0.7, 0.7, 0);
        bikeState.headlightsOn = Boolean(msg.headlightsOn);
        broadcastJson({ type: 'bike:state', vehicle: bikeState }, visitorId);
        return;
      }

      if (type === 'bike:reset') {
        if (bikeState.driverId && bikeState.driverId !== visitorId) return;
        bikeState.x = 12.5;
        bikeState.z = 98.5;
        bikeState.yaw = 0;
        bikeState.speed = 0;
        bikeState.steer = 0;
        bikeState.driverId = null;
        bikeState.driverName = null;
        bikeState.passengerId = null;
        bikeState.passengerName = null;
        broadcastJson({ type: 'bike:state', vehicle: bikeState });
        return;
      }

      if (type === 'vehicle:sync') {
        // Only the authoritative current driver may update vehicle physics state
        if (vehicleState.driverId !== visitorId) return;
        vehicleState.x = clampNum(msg.x, -120, 120, vehicleState.x);
        vehicleState.z = clampNum(msg.z, -80, 140, vehicleState.z);
        vehicleState.yaw = clampNum(msg.yaw, -Math.PI * 8, Math.PI * 8, vehicleState.yaw);
        vehicleState.speed = clampNum(msg.speed, -10, 24, 0);
        vehicleState.steer = clampNum(msg.steer, -0.7, 0.7, 0);
        vehicleState.headlightsOn = Boolean(msg.headlightsOn);
        broadcastJson({ type: 'vehicle:state', vehicle: vehicleState }, visitorId);
        return;
      }

      if (type === 'vehicle:reset') {
        if (vehicleState.driverId && vehicleState.driverId !== visitorId) return;
        vehicleState.x = 9.2;
        vehicleState.z = 86.2;
        vehicleState.yaw = 0;
        vehicleState.speed = 0;
        vehicleState.steer = 0;
        vehicleState.driverId = null;
        vehicleState.driverName = null;
        vehicleState.passengerId = null;
        vehicleState.passengerName = null;
        broadcastJson({ type: 'vehicle:state', vehicle: vehicleState });
        return;
      }

      if (type === 'wheel:enter') {
        const requestedCabin = typeof msg.cabin === 'number' ? Math.floor(msg.cabin) : -1;
        const npcCabins = WHEEL_NPC_CABINS as readonly number[];
        const isCabinAvailable = (cabin: number) => {
          if (cabin < 0 || cabin >= FERRIS_WHEEL.cabins || npcCabins.includes(cabin)) return false;
          // Reserve from the queue at any point in the rotation. The cabin
          // keeps moving in sync, and exit still waits for the platform.
          return (occupiedWheelSeats.has(wheelSeatKey(cabin, 0)) ? 1 : 0) +
            (occupiedWheelSeats.has(wheelSeatKey(cabin, 1)) ? 1 : 0) < WHEEL_SEAT_COUNT;
        };

        // Prefer the cabin the visitor is standing beside, then fall back to
        // another platform cabin so a full couple seat never strands the queue.
        const candidates = [requestedCabin, ...Array.from({ length: FERRIS_WHEEL.cabins }, (_, i) => i)]
          .filter((cabin, index, list) => cabin >= 0 && list.indexOf(cabin) === index);
        const cabin = candidates.find(isCabinAvailable);
        if (cabin === undefined) {
          ws.send(JSON.stringify({ type: 'wheel:denied', reason: 'Both seats are occupied. Wait for the next cabin.' }));
          return;
        }
        const seat = ([0, 1] as WheelSeatIndex[]).find((slot) => !occupiedWheelSeats.has(wheelSeatKey(cabin, slot)));
        if (seat === undefined) {
          ws.send(JSON.stringify({ type: 'wheel:denied', reason: 'Both seats are occupied. Wait for the next cabin.' }));
          return;
        }
        releaseSeatReservation(visitorId);
        releaseWheelReservation(visitorId);
        occupiedWheelSeats.set(wheelSeatKey(cabin, seat), visitorId);
        self.wheelRide = { cabin, seat };
        self.animState = 'sit';
        self.updatedAt = now;
        ws.send(JSON.stringify({ type: 'wheel:entered', cabin, seat }));
        broadcastJson(wheelStatePayload());
        return;
      }

      if (type === 'wheel:exit') {
        const released = releaseWheelReservation(visitorId);
        if (released) {
          self.animState = 'idle';
          self.updatedAt = now;
          ws.send(JSON.stringify({ type: 'wheel:exited' }));
          broadcastJson(wheelStatePayload());
        }
        return;
      }

      if (type === 'seat:enter') {
        const seatId = typeof msg.seatId === 'string' ? msg.seatId : '';
        if (!seatId) return;
        const currentOccupant = occupiedSeats.get(seatId);
        if (currentOccupant && currentOccupant !== visitorId) {
          ws.send(JSON.stringify({ type: 'seat:denied', seatId, reason: 'This seat is already occupied.' }));
          return;
        }
        releaseSeatReservation(visitorId);
        occupiedSeats.set(seatId, visitorId);
        self.seatedSeatId = seatId;
        self.animState = 'sit';
        self.updatedAt = now;
        ws.send(JSON.stringify({ type: 'seat:entered', seatId }));
        broadcastJson({ type: 'seat:occupied', seatId, visitorId, displayName: self.displayName }, visitorId);
        return;
      }

      if (type === 'seat:exit') {
        const released = releaseSeatReservation(visitorId);
        if (released) {
          self.animState = 'idle';
          self.updatedAt = now;
          ws.send(JSON.stringify({ type: 'seat:exited' }));
          broadcastJson({ type: 'seat:released', visitorId }, visitorId);
        }
        return;
      }

      if (type === 'dj:claim') {
        if (!djState.controllerId || djState.controllerId === visitorId) {
          djState.controllerId = visitorId;
          djState.controllerName = self.displayName;
          broadcastJson({ type: 'dj:state', dj: djState });
        } else {
          ws.send(JSON.stringify({ type: 'dj:denied', reason: `${djState.controllerName} is currently controlling the booth.` }));
        }
        return;
      }

      if (type === 'dj:release') {
        if (djState.controllerId === visitorId) {
          djState.controllerId = null;
          djState.controllerName = null;
          broadcastJson({ type: 'dj:state', dj: djState });
        }
        return;
      }

      if (type === 'dj:track') {
        const trackId = typeof msg.trackId === 'string' ? msg.trackId : '';
        if (trackId) {
          djState.currentTrackId = trackId;
          djState.playbackOffset = 0;
          djState.playbackStartedAt = Date.now();
          djState.isPlaying = true;
          broadcastJson({ type: 'dj:state', dj: djState });
        }
        return;
      }

      if (type === 'dj:play') {
        const playing = typeof msg.isPlaying === 'boolean' ? msg.isPlaying : !djState.isPlaying;
        if (playing !== djState.isPlaying) {
          if (!playing && djState.playbackStartedAt !== null) djState.playbackOffset += (Date.now() - djState.playbackStartedAt) / 1000;
          djState.playbackStartedAt = playing ? Date.now() : null;
          djState.isPlaying = playing;
        }
        broadcastJson({ type: 'dj:state', dj: djState });
        return;
      }

      if (type === 'dj:seek') {
        const seconds = Number(msg.seconds);
        if (djState.currentTrackId && Number.isFinite(seconds) && seconds >= 0) {
          djState.playbackOffset = Math.min(seconds, 86400);
          djState.playbackStartedAt = djState.isPlaying ? Date.now() : null;
          broadcastJson({ type: 'dj:state', dj: djState });
        }
        return;
      }

      if (type === 'dj:request') {
        const trackId = typeof msg.trackId === 'string' ? msg.trackId : '';
        const title = typeof msg.title === 'string' ? msg.title : 'Festival Track';
        const artist = typeof msg.artist === 'string' ? msg.artist : 'Resident DJ';
        if (trackId) {
          const item = {
            requestId: `req_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            trackId,
            title,
            artist,
            requestedBy: self.displayName,
            timestamp: Date.now(),
          };
          djState.queue.push(item);
          if (djState.queue.length > 20) djState.queue.shift();
          broadcastJson({ type: 'dj:state', dj: djState });
        }
        return;
      }

      if (type === 'dj:fx') {
        const fx = msg.fx === 'airhorn' || msg.fx === 'laser' || msg.fx === 'drop' || msg.fx === 'wash'
          ? msg.fx
          : null;
        if (fx) broadcastJson({ type: 'dj:fx', fx, triggeredBy: visitorId });
        return;
      }
    });

    ws.on('close', () => {
      allConnectedSockets.delete(ws);
      if (ws.visitorId && socketsByVisitor.get(ws.visitorId) === ws) {
        removeVisitor(ws.visitorId);
      }
    });

    ws.on('error', () => {
      allConnectedSockets.delete(ws);
      if (ws.visitorId && socketsByVisitor.get(ws.visitorId) === ws) {
        removeVisitor(ws.visitorId);
      }
    });
  });

  // Heartbeat sweep to clean up stale/disconnected visitor sockets automatically
  const heartbeatInterval = setInterval(() => {
    for (const sock of allConnectedSockets) {
      if (sock.isAlive === false) {
        allConnectedSockets.delete(sock);
        sock.terminate();
        if (sock.visitorId) removeVisitor(sock.visitorId);
        continue;
      }
      sock.isAlive = false;
      try {
        sock.ping();
      } catch {
        allConnectedSockets.delete(sock);
        sock.terminate();
        if (sock.visitorId) removeVisitor(sock.visitorId);
      }
    }
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Galerie server shutting down (${signal})`);
    clearInterval(heartbeatInterval);
    for (const socket of allConnectedSockets) {
      try {
        socket.close(1001, 'Server shutting down');
      } catch {
        socket.terminate();
      }
    }
    wss.close(() => {
      server.close(() => process.exit(0));
    });
    // Never hold a deployment restart indefinitely on a half-open socket.
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        host: '127.0.0.1',
        ws: process.env.DISABLE_HMR === 'true' ? false : { host: '127.0.0.1' },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(compression());
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          setHeaders(res, filePath) {
            if (filePath.includes(`${path.sep}assets${path.sep}`) && /\.(js|css|woff2?)$/i.test(filePath)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else if (/\.(jpe?g|png|webp|ico|svg)$/i.test(filePath)) {
              res.setHeader('Cache-Control', 'public, max-age=604800');
            } else if (filePath.endsWith('index.html')) {
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        })
      );
      app.get('*', (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  server.listen(port, host, () => {
    console.log(`Galerie server listening on http://localhost:${port}`);
  });
}

void startServer();
