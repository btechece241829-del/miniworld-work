import { useSyncExternalStore } from 'react';

export type LightMode = 'sync' | 'ambient' | 'off';
export type LightCue = 'sweep' | 'swell' | 'color';
type Lighting = { mode: LightMode; intensity: number; cue: LightCue | null; cueStarted: number };
let state: Lighting = { mode: 'sync', intensity: 1, cue: null, cueStarted: 0 };
const listeners = new Set<() => void>();
function update(next: Partial<Lighting>) { state = { ...state, ...next }; listeners.forEach(fn => fn()); }
export const festivalLighting = {
  get: () => state,
  subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
  setMode: (mode: LightMode) => update({ mode, cue: null }),
  setIntensity: (intensity: number) => update({ intensity: Math.max(0.2, Math.min(1.5, intensity)) }),
  cue: (cue: LightCue) => update({ cue, cueStarted: performance.now() }),
};
export function useFestivalLighting() {
  return useSyncExternalStore(festivalLighting.subscribe, festivalLighting.get, festivalLighting.get);
}
