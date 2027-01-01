import type {
  LuckyState,
  RemoteVisitorState,
  SharedVehicleState,
  SharedVehicleKind,
  VehicleSeatRole,
  VisitorAnimState,
  VisitorAppearance,
  VisitorProfile,
} from '../types/visitor';
import type {
  PairedSocialInteractionType,
  SocialIncomingRequest,
  SocialOutgoingRequest,
  SocialPreferences,
  SocialSessionState,
} from '../types/social';
import { DEFAULT_SOCIAL_PREFERENCES } from '../types/social';
import type { MuseumState } from '../types/museum';
import type { WheelRideSeat, WheelSeatIndex } from '../museum3d/ferrisWheelLayout';
import type { DayNightMode } from '../museum3d/DayNightSystem';

const SOCIAL_PREFS_STORAGE_KEY = 'galerie_social_prefs_v1';

function loadSavedSocialPrefs(): SocialPreferences {
  try {
    const raw = localStorage.getItem(SOCIAL_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SOCIAL_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<SocialPreferences>;
    return {
      dnd: Boolean(parsed.dnd),
      allowRomantic: parsed.allowRomantic !== false,
    };
  } catch {
    return { ...DEFAULT_SOCIAL_PREFERENCES };
  }
}

export type VisitorSyncEvent =
  | { type: 'lucky:shared'; controllerId: string | null; state: LuckyState | null; action?: 'follow' | 'sit' | 'come' | 'pet' }
  | { type: 'connected'; selfId: string }
  | { type: 'disconnected' }
  | { type: 'count'; count: number }
  | { type: 'vehicle:state'; vehicle: SharedVehicleState }
  | { type: 'vehicle:entered'; role: 'driver' | 'passenger'; vehicle: SharedVehicleState }
  | { type: 'vehicle:denied'; reason: string }
  | { type: 'bike:state'; vehicle: SharedVehicleState }
  | { type: 'bike:entered'; role: 'driver' | 'passenger'; vehicle: SharedVehicleState }
  | { type: 'bike:denied'; reason: string }
  | { type: 'wheel:entered'; ride: WheelRideSeat }
  | { type: 'wheel:denied'; reason: string }
  | { type: 'wheel:exited' }
  | { type: 'wheel:state'; occupied: number; available: number; total: number; cabins: number }
  | { type: 'world:sky'; mode: DayNightMode; changedBy?: string }
  | { type: 'visitor:wave'; id: string; waveNonce: number; targetId?: string | null; fromName?: string }
  | { type: 'lucky:action'; id: string; action: 'pet' | 'bark' | 'jump'; petNonce: number; barkNonce: number }
  | { type: 'gallery:sync'; reason: string; artworkId?: string; gallery: MuseumState }
  | { type: 'social:incoming'; request: SocialIncomingRequest }
  | { type: 'social:outgoing'; request: SocialOutgoingRequest }
  | { type: 'social:request_closed'; requestId: string; reason: string }
  | { type: 'social:started'; session: SocialSessionState }
  | { type: 'social:ended'; sessionId: string; reason: string; byId?: string | null }
  | { type: 'social:notice'; message: string }
  | { type: 'social:prefs'; prefs: SocialPreferences }
  | { type: 'dj:state'; dj: { playbackStartedAt?: number | null; playbackOffset?: number; currentTrackId: string; isPlaying: boolean; controllerId: string | null; controllerName: string | null; queue: import('../types/festival').DJQueueItem[] } }
  | { type: 'dj:fx'; fx: 'airhorn' | 'laser' | 'drop' | 'wash'; triggeredBy?: string }
  | { type: 'dj:denied'; reason: string };

type Listener = (ev: VisitorSyncEvent) => void;

const DEFAULT_VEHICLE_STATE: SharedVehicleState = {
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

const DEFAULT_BIKE_STATE: SharedVehicleState = {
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

/**
 * Real-time WebSocket client synchronizing connected visitors, character
 * appearances, animations, wave gestures, paired social interactions,
 * and shared vehicle occupancy.
 * Remote visitor poses and active social sessions live in mutable Maps
 * for 60fps Three.js evaluation without triggering per-frame React renders.
 */
class VisitorSyncClient {
  private ws: WebSocket | null = null;
  private profile: VisitorProfile | null = null;
  private initialPos = { x: -2.5, y: 0, z: 96, yaw: 0 };
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private intentionallyClosed = false;
  private lastMoveSent = 0;
  private lastLuckySent = 0;
  private lastVehicleSent = 0;
  private pendingLucky: LuckyState | null = null;
  private listeners = new Set<Listener>();

  public readonly remoteVisitors = new Map<string, RemoteVisitorState>();
  public readonly activeSocialSessions = new Map<string, SocialSessionState>();
  public readonly occupiedSeats = new Map<string, string>(); // seatId -> visitorId
  public socialPrefs: SocialPreferences = loadSavedSocialPrefs();
  public incomingRequest: SocialIncomingRequest | null = null;
  public outgoingRequest: SocialOutgoingRequest | null = null;
  public serverClockOffsetMs = 0;
  public vehicleState: SharedVehicleState = { ...DEFAULT_VEHICLE_STATE };
  public bikeState: SharedVehicleState = { ...DEFAULT_BIKE_STATE };
  public djState: {
    playbackStartedAt?: number | null;
    playbackOffset?: number;
    currentTrackId: string;
    isPlaying: boolean;
    controllerId: string | null;
    controllerName: string | null;
    queue: import('../types/festival').DJQueueItem[];
  } = {
    currentTrackId: 'track-1',
    isPlaying: true,
    controllerId: null,
    controllerName: null,
    queue: [],
  };
  public isConnected = false;
  public luckyControllerId: string | null = null;
  public sharedLucky: LuckyState | null = null;
  public wheelRide: WheelRideSeat | null = null;
  public wheelAvailability = { occupied: 0, available: 20, total: 20, cabins: 10 };
  public skyMode: DayNightMode = 'auto';

  private applySharedLucky(controllerId: string | null, state: LuckyState | null, action?: 'follow' | 'sit' | 'come' | 'pet') {
    this.luckyControllerId = controllerId;
    this.sharedLucky = state;
    this.emit({ type: 'lucky:shared', controllerId, state, action });
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(ev: VisitorSyncEvent) {
    for (const fn of this.listeners) {
      fn(ev);
    }
  }

  public getOnlineCount(): number {
    return this.remoteVisitors.size + (this.profile ? 1 : 0);
  }

  public getSelfId(): string | null {
    return this.profile?.id ?? null;
  }

  public getServerNowMs(): number {
    return Date.now() + this.serverClockOffsetMs;
  }

  public getSessionForVisitor(visitorId: string): SocialSessionState | null {
    for (const session of this.activeSocialSessions.values()) {
      if (session.initiatorId === visitorId || session.partnerId === visitorId) {
        return session;
      }
    }
    return null;
  }

  private clearTransientConnectionState() {
    this.remoteVisitors.clear();
    this.activeSocialSessions.clear();
    this.occupiedSeats.clear();
    this.incomingRequest = null;
    this.outgoingRequest = null;
    this.wheelRide = null;
    this.luckyControllerId = null;
    this.sharedLucky = null;
    this.vehicleState = { ...DEFAULT_VEHICLE_STATE };
    this.bikeState = { ...DEFAULT_BIKE_STATE };
  }

  private updateClockOffset(serverNow: unknown) {
    if (typeof serverNow !== 'number' || !Number.isFinite(serverNow)) return;
    const sample = serverNow - Date.now();
    if (this.serverClockOffsetMs === 0) {
      this.serverClockOffsetMs = sample;
    } else {
      this.serverClockOffsetMs = this.serverClockOffsetMs * 0.65 + sample * 0.35;
    }
  }

  public ensureGalleryConnected() {
    this.intentionallyClosed = false;
    this.openSocket();
  }

  public connect(profile: VisitorProfile, initialPos?: { x: number; y: number; z: number; yaw: number }) {
    this.profile = profile;
    if (initialPos) this.initialPos = initialPos;
    this.intentionallyClosed = false;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendJoin();
      this.emit({ type: 'connected', selfId: profile.id });
      return;
    }
    this.openSocket();
  }

  private sendJoin() {
    if (!this.profile) return;
    this.sendJson({
      type: 'join',
      id: this.profile.id,
      displayName: this.profile.displayName,
      appearance: this.profile.appearance,
      socialPrefs: this.socialPrefs,
      x: this.initialPos.x,
      y: this.initialPos.y,
      z: this.initialPos.z,
      yaw: this.initialPos.yaw,
      animState: 'idle',
      lucky: this.pendingLucky ?? undefined,
    });
  }

  public updateProfile(displayName: string, appearance: VisitorAppearance) {
    if (!this.profile) return;
    this.profile = { ...this.profile, displayName, appearance };
    this.sendJson({ type: 'profile:update', displayName, appearance });
  }

  public setSocialPrefs(next: SocialPreferences) {
    this.socialPrefs = {
      dnd: Boolean(next.dnd),
      allowRomantic: next.allowRomantic !== false,
    };
    try {
      localStorage.setItem(SOCIAL_PREFS_STORAGE_KEY, JSON.stringify(this.socialPrefs));
    } catch {
      // ignore storage quota errors
    }
    this.sendJson({ type: 'social:prefs', prefs: this.socialPrefs });
    this.emit({ type: 'social:prefs', prefs: this.socialPrefs });
  }

  public disconnect() {
    this.intentionallyClosed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore close error
      }
      this.ws = null;
    }
    this.isConnected = false;
    this.clearTransientConnectionState();
  }

  private openSocket() {
    if (this.intentionallyClosed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    // Always use the same-origin WebSocket. Apache forwards /ws/ to the
    // internal Node listener, so visitors keep the clean http://localhost URL.
    const url = `${protocol}//${window.location.host}/ws/visitors`;

    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket) return;
      this.isConnected = true;
      this.reconnectAttempt = 0;
      this.sendJson({ type: 'gallery:subscribe' });
      if (this.profile) {
        this.sendJoin();
        this.emit({ type: 'connected', selfId: this.profile.id });
      }
    };

    socket.onmessage = (event) => {
      let msg: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(String(event.data));
        if (typeof parsed !== 'object' || parsed === null) return;
        msg = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.serverNow) {
        this.updateClockOffset(msg.serverNow);
      }

      const type = msg.type;
      if (type === 'music:updated') { window.dispatchEvent(new Event('music-library-updated')); return; }
      if (type === 'init') {
        const shared = msg.luckyShared as { controllerId?: string | null; state?: LuckyState | null } | undefined;
        this.applySharedLucky(shared?.controllerId ?? null, shared?.state ?? null);
        this.remoteVisitors.clear();
        this.activeSocialSessions.clear();
        this.occupiedSeats.clear();
        this.incomingRequest = null;
        this.outgoingRequest = null;
        if (msg.skyMode === 'day' || msg.skyMode === 'night' || msg.skyMode === 'auto') {
          this.skyMode = msg.skyMode;
          this.emit({ type: 'world:sky', mode: this.skyMode });
        }
        if (msg.wheel && typeof msg.wheel === 'object') {
          const wheel = msg.wheel as Record<string, unknown>;
          this.wheelAvailability = {
            occupied: typeof wheel.occupied === 'number' ? wheel.occupied : 0,
            available: typeof wheel.available === 'number' ? wheel.available : 20,
            total: typeof wheel.total === 'number' ? wheel.total : 20,
            cabins: typeof wheel.cabins === 'number' ? wheel.cabins : 10,
          };
          this.emit({ type: 'wheel:state', ...this.wheelAvailability });
        }
        const list = Array.isArray(msg.visitors) ? (msg.visitors as RemoteVisitorState[]) : [];
        for (const v of list) {
          if (v && v.id && v.id !== this.profile?.id) {
            this.remoteVisitors.set(v.id, { ...v, updatedAt: Date.now() });
          }
        }
        const sessions = Array.isArray(msg.socialSessions) ? (msg.socialSessions as SocialSessionState[]) : [];
        for (const s of sessions) {
          if (s && s.sessionId) {
            this.activeSocialSessions.set(s.sessionId, s);
          }
        }
        const occ = Array.isArray(msg.occupiedSeats) ? (msg.occupiedSeats as [string, string][]) : [];
        for (const [sId, vId] of occ) {
          if (sId && vId) this.occupiedSeats.set(sId, vId);
        }
        if (msg.dj && typeof msg.dj === 'object') {
          this.djState = msg.dj as any;
          this.emit({ type: 'dj:state', dj: this.djState });
        }
        if (msg.vehicle && typeof msg.vehicle === 'object') {
          this.vehicleState = { ...(msg.vehicle as SharedVehicleState) };
          this.emit({ type: 'vehicle:state', vehicle: this.vehicleState });
        }
        if (msg.bike && typeof msg.bike === 'object') {
          this.bikeState = { ...(msg.bike as SharedVehicleState) };
          this.emit({ type: 'bike:state', vehicle: this.bikeState });
        }
        this.emit({ type: 'count', count: this.getOnlineCount() });
        return;
      }

      if (type === 'visitor:joined') {
        const v = msg.visitor as RemoteVisitorState | undefined;
        if (!v || !v.id || v.id === this.profile?.id) return;
        this.remoteVisitors.set(v.id, { ...v, updatedAt: Date.now() });
        this.emit({ type: 'count', count: this.getOnlineCount() });
        return;
      }

      if (type === 'visitor:moved') {
        const id = msg.id;
        if (typeof id !== 'string' || id === this.profile?.id) return;
        const existing = this.remoteVisitors.get(id);
        if (!existing) return;
        existing.x = typeof msg.x === 'number' ? msg.x : existing.x;
        existing.y = typeof msg.y === 'number' ? msg.y : existing.y;
        existing.z = typeof msg.z === 'number' ? msg.z : existing.z;
        existing.yaw = typeof msg.yaw === 'number' ? msg.yaw : existing.yaw;
        existing.speed = typeof msg.speed === 'number' ? msg.speed : existing.speed;
        existing.animState = (msg.animState as VisitorAnimState) ?? existing.animState;
        existing.vehicleRole = (msg.vehicleRole as VehicleSeatRole) ?? existing.vehicleRole;
        existing.updatedAt = Date.now();
        return;
      }

      if (type === 'visitor:wave') {
        const id = msg.id;
        if (typeof id !== 'string') return;
        const existing = this.remoteVisitors.get(id);
        if (existing) {
          existing.waveNonce = typeof msg.waveNonce === 'number' ? msg.waveNonce : existing.waveNonce + 1;
          existing.animState = 'wave';
          existing.updatedAt = Date.now();
        }
        this.emit({
          type: 'visitor:wave',
          id,
          waveNonce: typeof msg.waveNonce === 'number' ? msg.waveNonce : 1,
          targetId: typeof msg.targetId === 'string' ? msg.targetId : null,
          fromName: typeof msg.fromName === 'string' ? msg.fromName : undefined,
        });
        return;
      }

      if (type === 'lucky:updated') {
        const id = msg.id;
        if (id === this.luckyControllerId && msg.lucky && typeof msg.lucky === 'object') {
          this.sharedLucky = msg.lucky as LuckyState;
        }
        if (typeof id !== 'string' || id === this.profile?.id) return;
        const existing = this.remoteVisitors.get(id);
        if (!existing || !msg.lucky || typeof msg.lucky !== 'object') return;
        existing.lucky = { ...(msg.lucky as LuckyState), updatedAt: Date.now() };
        return;
      }

      if (type === 'lucky:shared') {
        const action = msg.action === 'follow' || msg.action === 'sit' || msg.action === 'come' || msg.action === 'pet' ? msg.action : undefined;
        this.applySharedLucky(typeof msg.controllerId === 'string' ? msg.controllerId : null, (msg.state as LuckyState | null) ?? null, action);
        return;
      }

      if (type === 'lucky:action') {
        const id = msg.id;
        const action = msg.action === 'pet' || msg.action === 'bark' || msg.action === 'jump' ? msg.action : null;
        if (typeof id !== 'string' || !action || id === this.profile?.id) return;
        const petNonce = typeof msg.petNonce === 'number' ? msg.petNonce : 0;
        const barkNonce = typeof msg.barkNonce === 'number' ? msg.barkNonce : 0;
        const existing = this.remoteVisitors.get(id);
        if (existing?.lucky) {
          existing.lucky.petNonce = petNonce;
          existing.lucky.barkNonce = barkNonce;
          existing.lucky.updatedAt = Date.now();
        }
        this.emit({ type: 'lucky:action', id, action, petNonce, barkNonce });
        return;
      }

      if (type === 'seat:occupied') {
        const sId = typeof msg.seatId === 'string' ? msg.seatId : '';
        const vId = typeof msg.visitorId === 'string' ? msg.visitorId : '';
        if (sId && vId) this.occupiedSeats.set(sId, vId);
        return;
      }

      if (type === 'seat:released') {
        const vId = typeof msg.visitorId === 'string' ? msg.visitorId : '';
        if (vId) {
          for (const [sId, occupantId] of this.occupiedSeats.entries()) {
            if (occupantId === vId) {
              this.occupiedSeats.delete(sId);
            }
          }
        }
        return;
      }

      if (type === 'wheel:entered') {
        const cabin = typeof msg.cabin === 'number' ? Math.floor(msg.cabin) : -1;
        const seat = msg.seat === 0 || msg.seat === 1 ? msg.seat as WheelSeatIndex : null;
        if (cabin >= 0 && seat !== null) {
          this.wheelRide = { cabin, seat };
          this.emit({ type: 'wheel:entered', ride: this.wheelRide });
        }
        return;
      }

      if (type === 'wheel:state') {
        this.wheelAvailability = {
          occupied: typeof msg.occupied === 'number' ? msg.occupied : this.wheelAvailability.occupied,
          available: typeof msg.available === 'number' ? msg.available : this.wheelAvailability.available,
          total: typeof msg.total === 'number' ? msg.total : this.wheelAvailability.total,
          cabins: typeof msg.cabins === 'number' ? msg.cabins : this.wheelAvailability.cabins,
        };
        this.emit({ type: 'wheel:state', ...this.wheelAvailability });
        return;
      }

      if (type === 'world:sky') {
        if (msg.mode === 'day' || msg.mode === 'night' || msg.mode === 'auto') {
          this.skyMode = msg.mode;
          this.emit({
            type: 'world:sky',
            mode: this.skyMode,
            changedBy: typeof msg.changedBy === 'string' ? msg.changedBy : undefined,
          });
        }
        return;
      }

      if (type === 'wheel:denied') {
        this.emit({ type: 'wheel:denied', reason: typeof msg.reason === 'string' ? msg.reason : 'No two-person cabin seat is available.' });
        return;
      }

      if (type === 'wheel:exited') {
        this.wheelRide = null;
        this.emit({ type: 'wheel:exited' });
        return;
      }

      if (type === 'visitor:left') {
        const id = msg.id;
        if (typeof id !== 'string') return;
        for (const [sId, occupantId] of this.occupiedSeats.entries()) {
          if (occupantId === id) {
            this.occupiedSeats.delete(sId);
          }
        }
        if (this.remoteVisitors.delete(id)) {
          this.emit({ type: 'count', count: this.getOnlineCount() });
        }
        return;
      }

      if (type === 'social:prefs_updated') {
        const id = msg.id;
        if (typeof id !== 'string') return;
        const existing = this.remoteVisitors.get(id);
        if (existing && msg.socialPrefs && typeof msg.socialPrefs === 'object') {
          existing.socialPrefs = msg.socialPrefs as SocialPreferences;
        }
        return;
      }

      if (type === 'social:incoming' && msg.request && typeof msg.request === 'object') {
        const req = msg.request as SocialIncomingRequest;
        this.incomingRequest = req;
        this.emit({ type: 'social:incoming', request: req });
        return;
      }

      if (type === 'social:outgoing' && msg.request && typeof msg.request === 'object') {
        const req = msg.request as SocialOutgoingRequest;
        this.outgoingRequest = req;
        this.emit({ type: 'social:outgoing', request: req });
        return;
      }

      if (type === 'social:request_closed') {
        const requestId = typeof msg.requestId === 'string' ? msg.requestId : '';
        const reason = typeof msg.reason === 'string' ? msg.reason : 'Invitation closed.';
        if (this.incomingRequest?.requestId === requestId) this.incomingRequest = null;
        if (this.outgoingRequest?.requestId === requestId) this.outgoingRequest = null;
        this.emit({ type: 'social:request_closed', requestId, reason });
        return;
      }

      if (type === 'social:started' && msg.session && typeof msg.session === 'object') {
        const session = msg.session as SocialSessionState;
        this.incomingRequest = null;
        this.outgoingRequest = null;
        this.activeSocialSessions.set(session.sessionId, session);
        this.emit({ type: 'social:started', session });
        return;
      }

      if (type === 'social:ended') {
        const sessionId = typeof msg.sessionId === 'string' ? msg.sessionId : '';
        const reason = typeof msg.reason === 'string' ? msg.reason : 'completed';
        const byId = typeof msg.byId === 'string' ? msg.byId : null;
        this.activeSocialSessions.delete(sessionId);
        this.emit({ type: 'social:ended', sessionId, reason, byId });
        return;
      }

      if (type === 'social:notice') {
        const message = typeof msg.message === 'string' ? msg.message : '';
        if (message) this.emit({ type: 'social:notice', message });
        return;
      }

      if (type === 'vehicle:state') {
        if (msg.vehicle && typeof msg.vehicle === 'object') {
          this.vehicleState = { ...(msg.vehicle as SharedVehicleState) };
          this.emit({ type: 'vehicle:state', vehicle: this.vehicleState });
        }
        return;
      }

      if (type === 'vehicle:entered') {
        const role = msg.role === 'passenger' ? 'passenger' : 'driver';
        if (msg.vehicle && typeof msg.vehicle === 'object') {
          this.vehicleState = { ...(msg.vehicle as SharedVehicleState) };
        }
        this.emit({ type: 'vehicle:entered', role, vehicle: this.vehicleState });
        return;
      }

      if (type === 'vehicle:denied') {
        this.emit({
          type: 'vehicle:denied',
          reason: typeof msg.reason === 'string' ? msg.reason : 'Car seats are occupied.',
        });
        return;
      }

      if (type === 'bike:state') {
        if (msg.vehicle && typeof msg.vehicle === 'object') {
          this.bikeState = { ...(msg.vehicle as SharedVehicleState) };
          this.emit({ type: 'bike:state', vehicle: this.bikeState });
        }
        return;
      }

      if (type === 'bike:entered') {
        const role = msg.role === 'passenger' ? 'passenger' : 'driver';
        if (msg.vehicle && typeof msg.vehicle === 'object') this.bikeState = { ...(msg.vehicle as SharedVehicleState) };
        this.emit({ type: 'bike:entered', role, vehicle: this.bikeState });
        return;
      }

      if (type === 'bike:denied') {
        this.emit({ type: 'bike:denied', reason: typeof msg.reason === 'string' ? msg.reason : 'Superbike seats are occupied.' });
        return;
      }

      if (type === 'gallery:sync' && msg.gallery && typeof msg.gallery === 'object') {
        this.emit({
          type: 'gallery:sync',
          reason: typeof msg.reason === 'string' ? msg.reason : 'sync',
          artworkId: typeof msg.artworkId === 'string' ? msg.artworkId : undefined,
          gallery: msg.gallery as MuseumState,
        });
        return;
      }

      if (type === 'dj:state' && msg.dj && typeof msg.dj === 'object') {
        this.djState = msg.dj as any;
        this.emit({ type: 'dj:state', dj: this.djState });
        return;
      }

      if (type === 'dj:fx') {
        if (msg.fx === 'airhorn' || msg.fx === 'laser' || msg.fx === 'drop' || msg.fx === 'wash') {
          this.emit({
            type: 'dj:fx',
            fx: msg.fx,
            triggeredBy: typeof msg.triggeredBy === 'string' ? msg.triggeredBy : undefined,
          });
        }
        return;
      }

      if (type === 'dj:denied') {
        this.emit({ type: 'dj:denied', reason: typeof msg.reason === 'string' ? msg.reason : 'DJ control denied.' });
        return;
      }
    };

    socket.onclose = () => {
      // Ignore a late close from an obsolete socket. A reconnect may already
      // have installed a newer connection by the time this callback fires.
      if (this.ws !== socket) return;
      this.ws = null;
      this.isConnected = false;
      this.clearTransientConnectionState();
      this.emit({ type: 'vehicle:state', vehicle: this.vehicleState });
      this.emit({ type: 'count', count: this.getOnlineCount() });
      this.emit({ type: 'disconnected' });
      if (!this.intentionallyClosed) {
        this.scheduleReconnect();
      }
    };

    socket.onerror = () => {
      // onclose handles reconnect cleanly
    };
  }

  private scheduleReconnect() {
    if (this.reconnectTimer !== null || this.intentionallyClosed) return;
    const delay = Math.min(8000, 900 * Math.pow(1.6, this.reconnectAttempt));
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delay);
  }

  private sendJson(payload: unknown) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public sendMove(params: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    speed: number;
    animState: VisitorAnimState;
    vehicleRole: VehicleSeatRole;
  }) {
    const now = performance.now();
    if (now - this.lastMoveSent < 75) return; // ~13Hz smooth sync
    this.lastMoveSent = now;
    this.sendJson({ type: 'move', ...params });
  }

  public sendWave(targetId?: string) {
    this.sendJson({ type: 'wave', targetId });
  }

  public sendLuckyUpdate(params: Omit<LuckyState, 'updatedAt'>, force = false) {
    if (this.luckyControllerId !== this.profile?.id) return;
    const next: LuckyState = { ...params, updatedAt: Date.now() };
    this.pendingLucky = next;
    const now = performance.now();
    if (!force && now - this.lastLuckySent < 100) return; // ~10Hz smooth sync
    this.lastLuckySent = now;
    this.sendJson({ type: 'lucky:update', lucky: next });
  }

  public sendLuckyAction(action: 'pet' | 'bark' | 'jump') {
    this.sendJson({ type: 'lucky:action', action });
  }

  public sendLuckyCommand(action: 'follow' | 'sit' | 'come' | 'pet') {
    this.sendJson({ type: 'lucky:command', action });
  }

  public setSkyMode(mode: DayNightMode) {
    this.sendJson({ type: 'world:sky', mode });
  }

  public sendSocialRequest(toId: string, interactionType: PairedSocialInteractionType) {
    this.sendJson({ type: 'social:request', toId, interactionType });
  }

  public respondSocialRequest(requestId: string, decision: 'accept' | 'decline' | 'cancel') {
    if (this.incomingRequest?.requestId === requestId) this.incomingRequest = null;
    if (this.outgoingRequest?.requestId === requestId) this.outgoingRequest = null;
    this.sendJson({ type: 'social:respond', requestId, decision });
  }

  public cancelActiveSocial() {
    this.incomingRequest = null;
    this.outgoingRequest = null;
    this.sendJson({ type: 'social:cancel' });
  }

  public requestVehicleEnter(role: 'driver' | 'passenger') {
    this.sendJson({ type: 'vehicle:enter', role });
  }

  public requestBikeEnter(role: 'driver' | 'passenger') {
    this.sendJson({ type: 'bike:enter', role });
  }

  public sendVehicleExit() {
    this.sendJson({ type: 'vehicle:exit' });
  }

  public sendBikeExit(transform: { x: number; z: number; yaw: number }) {
    this.sendJson({ type: 'bike:exit', ...transform });
  }

  public sendVehicleSync(params: {
    x: number;
    z: number;
    yaw: number;
    speed: number;
    steer: number;
    headlightsOn: boolean;
  }) {
    const now = performance.now();
    if (now - this.lastVehicleSent < 65) return; // ~15Hz smooth drive sync
    this.lastVehicleSent = now;
    this.sendJson({ type: 'vehicle:sync', ...params });
  }

  public sendBikeSync(params: {
    x: number;
    z: number;
    yaw: number;
    speed: number;
    steer: number;
    headlightsOn: boolean;
  }) {
    const now = performance.now();
    if (now - this.lastVehicleSent < 65) return;
    this.lastVehicleSent = now;
    this.sendJson({ type: 'bike:sync', ...params });
  }

  public sendVehicleReset() {
    this.sendJson({ type: 'vehicle:reset' });
  }

  public isSeatOccupied(seatId: string): boolean {
    const occupant = this.occupiedSeats.get(seatId);
    if (!occupant) return false;
    if (occupant === this.getSelfId()) return false;
    if (occupant !== this.getSelfId() && !this.remoteVisitors.has(occupant)) {
      this.occupiedSeats.delete(seatId);
      return false;
    }
    return true;
  }

  public sendSeatEnter(seatId: string) {
    const selfId = this.getSelfId();
    if (selfId) this.occupiedSeats.set(seatId, selfId);
    this.sendJson({ type: 'seat:enter', seatId });
  }

  public sendSeatExit() {
    const selfId = this.getSelfId();
    if (selfId) {
      for (const [sId, occupantId] of this.occupiedSeats.entries()) {
        if (occupantId === selfId) {
          this.occupiedSeats.delete(sId);
        }
      }
    }
    this.sendJson({ type: 'seat:exit' });
  }

  public requestWheelBoard(cabin: number) {
    this.sendJson({ type: 'wheel:enter', cabin });
  }

  public requestWheelExit() {
    this.sendJson({ type: 'wheel:exit' });
  }

  public sendDJClaim() {
    this.sendJson({ type: 'dj:claim' });
  }

  public sendDJRelease() {
    this.sendJson({ type: 'dj:release' });
  }

  public sendDJTrack(trackId: string) {
    this.sendJson({ type: 'dj:track', trackId });
  }

  public sendDJPlay(isPlaying: boolean) {
    this.sendJson({ type: 'dj:play', isPlaying });
  }
  public sendDJSeek(seconds: number) {
    this.sendJson({ type: 'dj:seek', seconds });
  }

  public sendDJRequest(trackId: string, title: string, artist: string) {
    this.sendJson({ type: 'dj:request', trackId, title, artist });
  }

  public sendDJFx(fx: 'airhorn' | 'laser' | 'drop' | 'wash') {
    this.sendJson({ type: 'dj:fx', fx });
  }
}

export const visitorSync = new VisitorSyncClient();

