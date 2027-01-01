/**
 * Zero-allocation mutable live wildlife telemetry shared between CampusWildlife
 * and LuckyCompanion so Lucky can chase real 3D butterflies and watch real Koi fish
 * in the reflecting pools without triggering any React re-renders or GC churn.
 */

export interface LiveButterflyPoint {
  id: number;
  x: number;
  y: number;
  z: number;
  resting: boolean;
  scaredUntil: number;
}

export interface LiveFishPoint {
  id: number;
  pondId: string;
  x: number;
  y: number;
  z: number;
  jumping: boolean;
}

export const wildlifeRegistry = {
  butterflies: [] as LiveButterflyPoint[],
  fish: [] as LiveFishPoint[],
  poolPlayRequest: {
    active: false,
    poolId: '',
    centerX: -4.2,
    centerZ: 71.5,
    // Open collider-free foreground play zone right in front of the seated visitor's bench
    playX: 0.8,
    playZ: 71.8,
  },
};

export function triggerButterflyFlutter(butterflyId: number, currentClockTime: number): void {
  for (let i = 0; i < wildlifeRegistry.butterflies.length; i++) {
    if (wildlifeRegistry.butterflies[i].id === butterflyId) {
      wildlifeRegistry.butterflies[i].scaredUntil = currentClockTime + 0.5;
      break;
    }
  }
}
