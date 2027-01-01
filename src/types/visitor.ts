import type { SocialPreferences } from './social';

export type VisitorGender = 'male' | 'female';

export type VisitorAnimState = 'idle' | 'walk' | 'run' | 'jump' | 'sit' | 'wave' | 'driving' | 'passenger' | 'dance';

export type LuckyAnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sit'
  | 'sniff'
  | 'sleep'
  | 'jump'
  | 'pet'
  | 'look'
  | 'bench_sit'
  | 'dance'
  | 'play_bow'
  | 'butterfly_catch'
  | 'pool_watch'
  | 'drink';

export interface LuckyState {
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

export type VehicleSeatRole = 'none' | 'driver' | 'passenger';

export interface VisitorPreset {
  id: string;
  gender: VisitorGender;
  name: string;
  description: string;
  heightScale: number;
  shoulderScale: number;
  waistScale: number;
  hipScale: number;
  defaultHairId: string;
  defaultOutfitId: string;
  defaultSkinId: string;
}

export interface HairStyleOption {
  id: string;
  gender: VisitorGender;
  label: string;
  color: string;
}

export interface SkinToneOption {
  id: string;
  label: string;
  skin: string;
  ear: string;
  nose: string;
  lip: string;
}

export interface OutfitOption {
  id: string;
  gender: VisitorGender;
  label: string;
  coat: string;
  coatSheen: string;
  lapel: string;
  innerTop: string;
  scarf: string | null;
  scarfSheen?: string;
  trousers: string;
  trousersSheen: string;
  shoe: string;
  belt: string;
  hasSatchel: boolean;
  satchelColor: string;
  isLongCoat: boolean;
  hasEarrings: boolean;
}

export interface VisitorAppearance {
  gender: VisitorGender;
  presetId: string;
  hairId: string;
  hairColor: string;
  skinId: string;
  outfitId: string;
}

export interface VisitorProfile {
  id: string;
  displayName: string;
  appearance: VisitorAppearance;
}

export interface RemoteVisitorState {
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
  seatedSeatId?: string | null;
  socialPrefs?: SocialPreferences;
  lucky?: LuckyState;
  updatedAt: number;
}

export interface SharedVehicleState {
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

/** The two independently synchronized campus vehicles. */
export type SharedVehicleKind = 'car' | 'bike';

export const SKIN_TONES: SkinToneOption[] = [
  { id: 'porcelain', label: 'Porcelain', skin: '#E9CBB8', ear: '#DFBEA9', nose: '#DDAFA0', lip: '#B57B72' },
  { id: 'fair_warm', label: 'Fair Warm', skin: '#DFB99B', ear: '#D4AC8E', nose: '#D2A586', lip: '#AE7266' },
  { id: 'olive', label: 'Olive', skin: '#CBA07C', ear: '#BF9370', nose: '#BC8E6B', lip: '#9B6358' },
  { id: 'golden_tan', label: 'Golden Tan', skin: '#B5835E', ear: '#A97752', nose: '#A6724D', lip: '#8C5649' },
  { id: 'chestnut', label: 'Chestnut', skin: '#8A5B3E', ear: '#7E5035', nose: '#7A4D32', lip: '#6C3F34' },
  { id: 'espresso', label: 'Deep Espresso', skin: '#5C3B28', ear: '#513322', nose: '#4E3120', lip: '#4C2B22' },
];

export const MALE_HAIR_STYLES: HairStyleOption[] = [
  { id: 'm_swept', gender: 'male', label: 'Swept Back', color: '#1B1613' },
  { id: 'm_sidepart', gender: 'male', label: 'Side Part', color: '#2E221A' },
  { id: 'm_textured', gender: 'male', label: 'Short Textured', color: '#161311' },
  { id: 'm_curls', gender: 'male', label: 'Relaxed Curls', color: '#38281D' },
];

export const FEMALE_HAIR_STYLES: HairStyleOption[] = [
  { id: 'f_layered', gender: 'female', label: 'Long Layered', color: '#241A14' },
  { id: 'f_bun', gender: 'female', label: 'Sleek Low Bun', color: '#181412' },
  { id: 'f_bob', gender: 'female', label: 'Shoulder Bob', color: '#452E20' },
  { id: 'f_waves', gender: 'female', label: 'Soft Waves', color: '#61422C' },
];

export const HAIR_COLORS: { id: string; label: string; color: string }[] = [
  { id: 'obsidian', label: 'Espresso', color: '#191512' },
  { id: 'walnut', label: 'Dark Walnut', color: '#332319' },
  { id: 'chestnut', label: 'Chestnut', color: '#583A26' },
  { id: 'auburn', label: 'Warm Auburn', color: '#6D3725' },
  { id: 'sand_blonde', label: 'Dark Blonde', color: '#9C7B52' },
  { id: 'silver', label: 'Silver Slate', color: '#7D7B78' },
];

export const MALE_OUTFITS: OutfitOption[] = [
  {
    id: 'm_charcoal_coat',
    gender: 'male',
    label: 'Charcoal Overcoat',
    coat: '#292725',
    coatSheen: '#524C44',
    lapel: '#201E1C',
    innerTop: '#EAE3D7',
    scarf: '#9C7147',
    scarfSheen: '#C89E72',
    trousers: '#3A3530',
    trousersSheen: '#5B544C',
    shoe: '#211610',
    belt: '#2D1D12',
    hasSatchel: true,
    satchelColor: '#54331C',
    isLongCoat: true,
    hasEarrings: false,
  },
  {
    id: 'm_camel_trench',
    gender: 'male',
    label: 'Camel Trench',
    coat: '#8F6C49',
    coatSheen: '#BC9972',
    lapel: '#7A5A3A',
    innerTop: '#1F1D1B',
    scarf: null,
    trousers: '#232428',
    trousersSheen: '#454850',
    shoe: '#3B2314',
    belt: '#2C1B10',
    hasSatchel: false,
    satchelColor: '#3B2314',
    isLongCoat: true,
    hasEarrings: false,
  },
  {
    id: 'm_navy_suit',
    gender: 'male',
    label: 'Midnight Suit',
    coat: '#1E2736',
    coatSheen: '#42526B',
    lapel: '#161D29',
    innerTop: '#EDE9E1',
    scarf: '#5E2429',
    scarfSheen: '#8F3F47',
    trousers: '#1B2230',
    trousersSheen: '#3B485E',
    shoe: '#171412',
    belt: '#171412',
    hasSatchel: false,
    satchelColor: '#171412',
    isLongCoat: false,
    hasEarrings: false,
  },
  {
    id: 'm_slate_knit',
    gender: 'male',
    label: 'Slate Curator',
    coat: '#3B4046',
    coatSheen: '#67707A',
    lapel: '#2E3338',
    innerTop: '#CFC6B8',
    scarf: null,
    trousers: '#232220',
    trousersSheen: '#44413C',
    shoe: '#2B1B12',
    belt: '#241810',
    hasSatchel: true,
    satchelColor: '#3C2819',
    isLongCoat: false,
    hasEarrings: false,
  },
];

export const FEMALE_OUTFITS: OutfitOption[] = [
  {
    id: 'f_ivory_coat',
    gender: 'female',
    label: 'Ivory Cashmere',
    coat: '#DFD6C7',
    coatSheen: '#FFFBF2',
    lapel: '#CEC3B0',
    innerTop: '#24201C',
    scarf: '#8E6B47',
    scarfSheen: '#BA946C',
    trousers: '#262320',
    trousersSheen: '#49433D',
    shoe: '#281B14',
    belt: '#3A2619',
    hasSatchel: true,
    satchelColor: '#5B3720',
    isLongCoat: true,
    hasEarrings: true,
  },
  {
    id: 'f_burgundy_suit',
    gender: 'female',
    label: 'Burgundy Tailored',
    coat: '#562128',
    coatSheen: '#863D47',
    lapel: '#45181E',
    innerTop: '#EDE6DA',
    scarf: null,
    trousers: '#4A1B21',
    trousersSheen: '#723139',
    shoe: '#1B1614',
    belt: '#1B1614',
    hasSatchel: false,
    satchelColor: '#2B1B14',
    isLongCoat: false,
    hasEarrings: true,
  },
  {
    id: 'f_charcoal_blazer',
    gender: 'female',
    label: 'Noir Gallery Blazer',
    coat: '#222120',
    coatSheen: '#4A4642',
    lapel: '#181716',
    innerTop: '#C9B89D',
    scarf: '#6C5D4F',
    scarfSheen: '#9E8B78',
    trousers: '#282624',
    trousersSheen: '#4E4A45',
    shoe: '#1A1310',
    belt: '#241812',
    hasSatchel: true,
    satchelColor: '#3B281B',
    isLongCoat: false,
    hasEarrings: true,
  },
  {
    id: 'f_sand_trench',
    gender: 'female',
    label: 'Sand Linen Trench',
    coat: '#B39C80',
    coatSheen: '#D6C4AB',
    lapel: '#9E876B',
    innerTop: '#F0ECE4',
    scarf: null,
    trousers: '#3A352E',
    trousersSheen: '#615A4F',
    shoe: '#4D3220',
    belt: '#472E1E',
    hasSatchel: true,
    satchelColor: '#694329',
    isLongCoat: true,
    hasEarrings: true,
  },
];

export const VISITOR_PRESETS: VisitorPreset[] = [
  {
    id: 'm_marcus',
    gender: 'male',
    name: 'Marcus',
    description: 'Classic tailored silhouette',
    heightScale: 1.0,
    shoulderScale: 1.02,
    waistScale: 1.0,
    hipScale: 1.0,
    defaultHairId: 'm_swept',
    defaultOutfitId: 'm_charcoal_coat',
    defaultSkinId: 'fair_warm',
  },
  {
    id: 'm_julian',
    gender: 'male',
    name: 'Julian',
    description: 'Athletic contemporary build',
    heightScale: 1.02,
    shoulderScale: 1.08,
    waistScale: 0.96,
    hipScale: 0.98,
    defaultHairId: 'm_textured',
    defaultOutfitId: 'm_navy_suit',
    defaultSkinId: 'golden_tan',
  },
  {
    id: 'm_soren',
    gender: 'male',
    name: 'Soren',
    description: 'Tall minimalist proportion',
    heightScale: 1.04,
    shoulderScale: 0.97,
    waistScale: 0.93,
    hipScale: 0.95,
    defaultHairId: 'm_sidepart',
    defaultOutfitId: 'm_camel_trench',
    defaultSkinId: 'olive',
  },
  {
    id: 'f_elena',
    gender: 'female',
    name: 'Elena',
    description: 'Poised gallery editorial build',
    heightScale: 0.96,
    shoulderScale: 0.88,
    waistScale: 0.82,
    hipScale: 1.03,
    defaultHairId: 'f_layered',
    defaultOutfitId: 'f_ivory_coat',
    defaultSkinId: 'fair_warm',
  },
  {
    id: 'f_nadia',
    gender: 'female',
    name: 'Nadia',
    description: 'Sculpted modern proportion',
    heightScale: 0.98,
    shoulderScale: 0.9,
    waistScale: 0.8,
    hipScale: 1.06,
    defaultHairId: 'f_bun',
    defaultOutfitId: 'f_burgundy_suit',
    defaultSkinId: 'golden_tan',
  },
  {
    id: 'f_claire',
    gender: 'female',
    name: 'Claire',
    description: 'Classic poised silhouette',
    heightScale: 0.95,
    shoulderScale: 0.86,
    waistScale: 0.83,
    hipScale: 1.01,
    defaultHairId: 'f_bob',
    defaultOutfitId: 'f_sand_trench',
    defaultSkinId: 'porcelain',
  },
];

export const ALL_HAIR_STYLES: HairStyleOption[] = [...MALE_HAIR_STYLES, ...FEMALE_HAIR_STYLES];
export const ALL_OUTFITS: OutfitOption[] = [...MALE_OUTFITS, ...FEMALE_OUTFITS];

export const DEFAULT_MALE_APPEARANCE: VisitorAppearance = {
  gender: 'male',
  presetId: 'm_marcus',
  hairId: 'm_swept',
  hairColor: '#1B1613',
  skinId: 'fair_warm',
  outfitId: 'm_charcoal_coat',
};

export const DEFAULT_FEMALE_APPEARANCE: VisitorAppearance = {
  gender: 'female',
  presetId: 'f_elena',
  hairId: 'f_layered',
  hairColor: '#241A14',
  skinId: 'fair_warm',
  outfitId: 'f_ivory_coat',
};

export function resolveAppearanceParts(appearance: VisitorAppearance) {
  const preset =
    VISITOR_PRESETS.find((p) => p.id === appearance.presetId && p.gender === appearance.gender) ??
    VISITOR_PRESETS.find((p) => p.gender === appearance.gender) ??
    VISITOR_PRESETS[0];
  const skin = SKIN_TONES.find((s) => s.id === appearance.skinId) ?? SKIN_TONES[1];
  const hairPool = appearance.gender === 'female' ? FEMALE_HAIR_STYLES : MALE_HAIR_STYLES;
  const hair = hairPool.find((h) => h.id === appearance.hairId) ?? hairPool[0];
  const outfitPool = appearance.gender === 'female' ? FEMALE_OUTFITS : MALE_OUTFITS;
  const outfit = outfitPool.find((o) => o.id === appearance.outfitId) ?? outfitPool[0];
  const hairColor = /^#[0-9a-fA-F]{6}$/.test(appearance.hairColor) ? appearance.hairColor : hair.color;

  return { preset, skin, hair, outfit, hairColor };
}

export function sanitizeDisplayName(raw: string): string {
  return raw
    .replace(/[<>]/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, 24);
}

const SAVED_PROFILE_KEY = 'galerie_visitor_profile_pref_v1';

// A tab can inherit a copy of another tab's sessionStorage. Keep the live
// visitor identity in this document instead, so each open world is distinct.
let documentVisitorId: string | null = null;

export function getOrCreateVisitorSessionId(): string {
  if (documentVisitorId) return documentVisitorId;
  try {
    const arr = new Uint8Array(9);
    crypto.getRandomValues(arr);
    documentVisitorId = 'v_' + Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    documentVisitorId = 'v_' + Math.random().toString(36).slice(2, 12);
  }
  return documentVisitorId;
}

export function loadSavedProfilePreference(): { displayName: string; appearance: VisitorAppearance } | null {
  try {
    const raw = localStorage.getItem(SAVED_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { displayName?: unknown; appearance?: Partial<VisitorAppearance> };
    if (!parsed || typeof parsed.displayName !== 'string' || !parsed.appearance) return null;
    const gender: VisitorGender = parsed.appearance.gender === 'female' ? 'female' : 'male';
    const fallback = gender === 'female' ? DEFAULT_FEMALE_APPEARANCE : DEFAULT_MALE_APPEARANCE;
    const appearance: VisitorAppearance = {
      gender,
      presetId: typeof parsed.appearance.presetId === 'string' ? parsed.appearance.presetId : fallback.presetId,
      hairId: typeof parsed.appearance.hairId === 'string' ? parsed.appearance.hairId : fallback.hairId,
      hairColor: typeof parsed.appearance.hairColor === 'string' ? parsed.appearance.hairColor : fallback.hairColor,
      skinId: typeof parsed.appearance.skinId === 'string' ? parsed.appearance.skinId : fallback.skinId,
      outfitId: typeof parsed.appearance.outfitId === 'string' ? parsed.appearance.outfitId : fallback.outfitId,
    };
    return {
      displayName: sanitizeDisplayName(parsed.displayName),
      appearance,
    };
  } catch {
    return null;
  }
}

export function saveProfilePreference(displayName: string, appearance: VisitorAppearance): void {
  try {
    localStorage.setItem(
      SAVED_PROFILE_KEY,
      JSON.stringify({ displayName: sanitizeDisplayName(displayName), appearance })
    );
  } catch {
    // ignore storage quota errors
  }
}
