export type TicketTierId = 'general' | 'curator' | 'evening';

export interface TicketTier {
  id: TicketTierId;
  name: string;
  price: number;
  maxDurationSeconds: number | null; // null = unlimited time inside museum
  summary: string;
  includes: string;
}

export const TICKET_TIERS: TicketTier[] = [
  {
    id: 'general',
    name: 'General Admission',
    price: 18,
    maxDurationSeconds: 180,
    summary: 'Full access to the Grand Atrium and all three exhibition wings.',
    includes: 'Single-entry pass · 3 min max inside · Courtyard & galleries',
  },
  {
    id: 'curator',
    name: 'Curator Audio Pass',
    price: 32,
    maxDurationSeconds: 300,
    summary: 'Complete exhibition access with guided curatorial notes and seating.',
    includes: 'Single-entry pass · 5 min max inside · Audio guide · Priority lounge',
  },
  {
    id: 'evening',
    name: 'Evening Vault Access',
    price: 48,
    maxDurationSeconds: null,
    summary: 'After-hours private gallery experience across the illuminated campus.',
    includes: 'Single-entry pass · Unlimited time · Private viewing · Valet lane',
  },
];

export type TicketStatus = 'valid' | 'used';

export interface MuseumTicket {
  id: string;
  tierId: TicketTierId;
  tierName: string;
  price: number;
  maxDurationSeconds?: number | null; // null = unlimited time inside museum
  museumName: string;
  visitorName: string;
  purchasedAt: string; // ISO date string
  validFor: string;    // human-readable validity window
  status: TicketStatus;
  singleEntry: true;
  usedAt?: string;
  enteredAt?: string;  // ISO timestamp when visitor first stepped inside museum
}

export function getTicketMaxDurationSeconds(ticket: Pick<MuseumTicket, 'tierId' | 'maxDurationSeconds'>): number | null {
  if (ticket.maxDurationSeconds !== undefined) {
    return ticket.maxDurationSeconds;
  }
  const tier = TICKET_TIERS.find((t) => t.id === ticket.tierId);
  return tier ? tier.maxDurationSeconds : null;
}

export function formatDurationLabel(seconds: number | null | undefined): string {
  if (seconds == null) return 'Unlimited';
  const mins = Math.round(seconds / 60);
  if (seconds % 60 === 0 && mins >= 1) {
    return `${mins} min`;
  }
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s}s`;
}

export function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export type CampusStage =
  | 'outdoor'
  | 'ticket_purchased'
  | 'driving'
  | 'arrived'
  | 'verified'
  | 'inside_museum';

export type ScanOutcome = 'approved' | 'missing' | 'already_used' | 'idle';

export type NearbyCampusTarget =
  | { kind: 'ticket_counter'; label: string }
  | { kind: 'vehicle'; label: string }
  | { kind: 'vehicle_passenger'; label: string }
  | { kind: 'bike'; label: string }
  | { kind: 'bike_passenger'; label: string }
  | { kind: 'scanner'; label: string }
  | { kind: 'dj_booth'; label: string }
  | { kind: 'ferris_wheel'; label: string }
  | { kind: 'wheel_ticket'; label: string }
  | null;

export interface VehicleTelemetry {
  speedKmh: number;
  gear: 'P' | 'D' | 'R';
  headlightsOn: boolean;
  drifting?: boolean;
  slipAngleDeg?: number;
}

export function generateTicketId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let rand = '';
  for (let i = 0; i < 6; i++) {
    rand += chars[Math.floor(Math.random() * chars.length)];
  }
  const yr = new Date().getFullYear();
  return `GAL-${yr}-${rand}`;
}
