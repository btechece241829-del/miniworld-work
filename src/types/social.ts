import type { VisitorAppearance } from './visitor.ts';

export type SocialInteractionType = 'wave' | 'handshake' | 'hug' | 'kiss';

export type PairedSocialInteractionType = Exclude<SocialInteractionType, 'wave'>;

export type SocialRole = 'initiator' | 'partner';

export type SocialSessionPhase = 'approaching' | 'preparing' | 'active' | 'releasing';

export interface SocialPreferences {
  dnd: boolean;
  allowRomantic: boolean;
}

export interface SocialIncomingRequest {
  requestId: string;
  type: PairedSocialInteractionType;
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  createdAt: number;
  expiresAt: number;
}

export interface SocialOutgoingRequest {
  requestId: string;
  type: PairedSocialInteractionType;
  toId: string;
  toName: string;
  createdAt: number;
  expiresAt: number;
}

export interface SocialParticipantSlot {
  visitorId: string;
  displayName: string;
  role: SocialRole;
  startX: number;
  startY: number;
  startZ: number;
  startYaw: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  appearance: VisitorAppearance;
}

export interface SocialSessionState {
  sessionId: string;
  type: PairedSocialInteractionType;
  initiatorId: string;
  partnerId: string;
  startedAt: number;
  approachDurationMs: number;
  prepareDurationMs: number;
  activeDurationMs: number;
  releaseDurationMs: number;
  totalDurationMs: number;
  initiatorSlot: SocialParticipantSlot;
  partnerSlot: SocialParticipantSlot;
}

export interface SocialTimelineSpec {
  approachDurationMs: number;
  prepareDurationMs: number;
  activeDurationMs: number;
  releaseDurationMs: number;
  stanceDistance: number;
}

export const SOCIAL_PROXIMITY_RADIUS = 2.05;
export const SOCIAL_MAX_SERVER_DISTANCE = 2.85;
export const SOCIAL_REQUEST_TTL_MS = 14000;
// Responses are allowed immediately after an interaction/request completes.
// Active-session validation still prevents overlapping interactions.
export const SOCIAL_PAIR_COOLDOWN_MS = 0;
export const SOCIAL_DECLINE_LOCKOUT_MS = 0;

export const SOCIAL_TIMELINES: Record<PairedSocialInteractionType, SocialTimelineSpec> = {
  handshake: {
    approachDurationMs: 850,
    prepareDurationMs: 420,
    activeDurationMs: 2150,
    releaseDurationMs: 580,
    stanceDistance: 0.94,
  },
  hug: {
    approachDurationMs: 1020,
    prepareDurationMs: 480,
    activeDurationMs: 2900,
    releaseDurationMs: 720,
    stanceDistance: 0.42,
  },
  kiss: {
    approachDurationMs: 1060,
    prepareDurationMs: 520,
    activeDurationMs: 2700,
    releaseDurationMs: 740,
    stanceDistance: 0.41,
  },
};

export const SOCIAL_LABELS: Record<SocialInteractionType, string> = {
  wave: 'Wave',
  handshake: 'Handshake',
  hug: 'Hug',
  kiss: 'Kiss',
};

export const DEFAULT_SOCIAL_PREFERENCES: SocialPreferences = {
  dnd: false,
  allowRomantic: true,
};
