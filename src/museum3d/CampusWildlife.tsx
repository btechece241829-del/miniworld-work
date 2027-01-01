import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  BENCH_PERCH_ANCHORS,
  BIRD_GROUND_SPOTS,
  BirdPerchPoint,
  POND_SWIM_ZONES,
  PondSwimZone,
} from './campusLayout';
import { getCampusTreePerches } from './CampusTrees';
import { GardenFlowerAnchor, getGardenFlowerAnchors } from './CampusGardens';
import {
  applyFishSwimShader,
  BIRD_SPECIES,
  BirdSpeciesId,
  ButterflySpeciesId,
  createBirdGeometrySet,
  createButterflyGeometrySet,
  createButterflyWingTexture,
  createFeatherTexture,
  createFishGeometrySet,
  createKoiTexture,
  KoiVarietyId,
} from './wildlifeAssets';
import { ResolvedGraphicsTier } from './graphicsQuality';
import { spatialAudio } from '../lib/spatialAudio';
import { wildlifeRegistry } from './wildlifeRegistry';

interface CampusWildlifeProps {
  listenerPosRef: React.MutableRefObject<{ x: number; z: number; yaw: number }>;
  qualityTier?: ResolvedGraphicsTier;
  anisotropy?: number;
}

// ============================================================================
// DETERMINISTIC RNG & PRE-ALLOCATED SCRATCH OBJECTS (ZERO PER-FRAME GC)
// ============================================================================

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const _frustum = new THREE.Frustum();
const _projScreenMatrix = new THREE.Matrix4();
const _sphere = new THREE.Sphere();
const _dummy = new THREE.Object3D();

// ============================================================================
// SIMULATION STATE TYPES
// ============================================================================

type BirdState = 'PERCHED' | 'WALKING' | 'TAKING_OFF' | 'FLYING' | 'LANDING' | 'RESTING';

interface BirdAgent {
  id: number;
  species: BirdSpeciesId;
  flockGroup: number; // -1 = independent, 0 = blue-tit garden flock
  state: BirdState;
  stateTimer: number;
  stateDuration: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  perchIdx: number; // -1 when on ground or flying
  targetPerchIdx: number;
  targetGroundIdx: number;
  targetPos: THREE.Vector3;
  flightStart: THREE.Vector3;
  flightControl: THREE.Vector3;
  flightEnd: THREE.Vector3;
  flightT: number;
  flightDuration: number;
  nextGroundAfterFlight: boolean;
  flapPhase: number;
  glideCooldown: number;
  glidingFor: number;
  walkPhase: number;
  peckTimer: number;
  headYaw: number;
  headTargetYaw: number;
  headPitch: number;
  headTargetPitch: number;
  headTurnTimer: number;
  blinkTimer: number;
  callTimer: number;
  // Scene refs
  rootRef: THREE.Group | null;
  torsoRef: THREE.Group | null;
  headRef: THREE.Group | null;
  rightWingRef: THREE.Group | null;
  rightOuterRef: THREE.Group | null;
  leftWingRef: THREE.Group | null;
  leftOuterRef: THREE.Group | null;
  tailRef: THREE.Group | null;
  leftLegRef: THREE.Mesh | null;
  rightLegRef: THREE.Mesh | null;
  eyeLeftRef: THREE.Mesh | null;
  eyeRightRef: THREE.Mesh | null;
}

type ButterflyState = 'FLIGHT' | 'APPROACH' | 'PETAL_REST' | 'ASCENDING';

interface ButterflyAgent {
  id: number;
  species: ButterflySpeciesId;
  scale: number;
  state: ButterflyState;
  stateTimer: number;
  stateDuration: number;
  pos: THREE.Vector3;
  yaw: number;
  pitch: number;
  homeAnchor: GardenFlowerAnchor;
  targetAnchor: GardenFlowerAnchor;
  wanderCenter: THREE.Vector3;
  flapPhase: number;
  flapHz: number;
  speed: number;
  phaseOffset: number;
  rootRef: THREE.Group | null;
  rightWingRef: THREE.Group | null;
  leftWingRef: THREE.Group | null;
}

type FishState =
  | 'CRUISE'
  | 'IDLE_HOVER'
  | 'JUMP_PREP'
  | 'ASCENDING_APPROACH'
  | 'AIRBORNE_JUMP'
  | 'REENTRY_SETTLE';

interface FishAgent {
  id: number;
  variety: KoiVarietyId;
  pondIndex: number;
  pond: PondSwimZone;
  scale: number;
  canJump: boolean;
  state: FishState;
  stateTimer: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  targetDepth: number;
  targetSpeed: number;
  curSpeed: number;
  turnTimer: number;
  turnBias: number;
  idleTimer: number;
  jumpCooldown: number;
  launchPos: THREE.Vector3;
  launchDirX: number;
  launchDirZ: number;
  airTime: number;
  jumpFlipSign: number;
  uniforms: {
    uSwimPhase: { value: number };
    uAmp: { value: number };
    uJumpCurl: { value: number };
  };
  bodyMat: THREE.MeshPhysicalMaterial;
  finMat: THREE.MeshStandardMaterial;
  rootRef: THREE.Group | null;
  leftPecRef: THREE.Mesh | null;
  rightPecRef: THREE.Mesh | null;
}

interface SplashDroplet {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  waterY: number;
  age: number;
  life: number;
  scale: number;
}

interface SurfaceRipple {
  active: boolean;
  x: number;
  y: number;
  z: number;
  age: number;
  life: number;
  maxScale: number;
  delay: number;
}

const SPLASH_POOL_SIZE = 96;
const RIPPLE_POOL_SIZE = 16;

function shortestAngleDiff(current: number, target: number): number {
  let d = (target - current) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function clampToPondInterior(
  pond: PondSwimZone,
  x: number,
  z: number,
  margin = 0.24
): { x: number; z: number } {
  if (pond.shape === 'circle') {
    const dx = x - pond.centerX;
    const dz = z - pond.centerZ;
    let r = Math.hypot(dx, dz);
    if (r < 1e-4) return { x: pond.centerX + pond.minRadius + margin, z: pond.centerZ };
    const rMin = pond.minRadius + margin * 0.45;
    const rMax = pond.maxRadius - margin;
    r = Math.max(rMin, Math.min(rMax, r));
    const ux = dx / Math.hypot(dx, dz);
    const uz = dz / Math.hypot(dx, dz);
    return { x: pond.centerX + ux * r, z: pond.centerZ + uz * r };
  }
  const hx = Math.max(0.25, pond.halfW - margin);
  const hz = Math.max(0.25, pond.halfD - margin);
  return {
    x: Math.max(pond.centerX - hx, Math.min(pond.centerX + hx, x)),
    z: Math.max(pond.centerZ - hz, Math.min(pond.centerZ + hz, z)),
  };
}

function isClearJumpSpot(pond: PondSwimZone, x: number, z: number): boolean {
  if (pond.shape === 'circle') {
    const r = Math.hypot(x - pond.centerX, z - pond.centerZ);
    if (r < pond.minRadius + 0.35 || r > pond.maxRadius - 0.52) return false;
  } else {
    if (Math.abs(x - pond.centerX) > pond.halfW - 0.65) return false;
    if (Math.abs(z - pond.centerZ) > pond.halfD - 0.62) return false;
  }
  for (let i = 0; i < pond.obstacles.length; i++) {
    const ob = pond.obstacles[i];
    if (Math.hypot(x - ob.x, z - ob.z) < ob.r + 0.42) return false;
  }
  return true;
}

/**
 * Full living campus wildlife ecosystem:
 *  - 14 anatomically articulated wild birds (Robin, Blue Tit, Blackbird, Collared Dove)
 *  - 20 sculpted botanical butterflies interacting with actual flower petals
 *  - 21 underwater Koi fish with GPU spine-undulation shader + parabolic jumping & splashes
 */
export function CampusWildlife({
  listenerPosRef,
  qualityTier = 'high',
  anisotropy = 8,
}: CampusWildlifeProps) {
  const initAnisotropyRef = useRef(anisotropy);
  const lockedAnisotropy = initAnisotropyRef.current;
  const { camera } = useThree();

  const allPerches = useMemo<BirdPerchPoint[]>(() => {
    const treePerches = getCampusTreePerches();
    // Mix curated bench & sculpture perches with tree limb perches near campus pathways/ponds
    return [...BENCH_PERCH_ANCHORS, ...treePerches];
  }, []);

  const flowerAnchors = useMemo(() => getGardenFlowerAnchors(), []);

  // Shared cached geometries & species textures
  const shared = useMemo(() => {
    const birdGeo = createBirdGeometrySet();
    const butterflyGeo = createButterflyGeometrySet();
    const fishGeo = createFishGeometrySet();

    const birdTextures: Record<BirdSpeciesId, { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture }> = {
      robin: createFeatherTexture(BIRD_SPECIES.robin, lockedAnisotropy),
      bluetit: createFeatherTexture(BIRD_SPECIES.bluetit, lockedAnisotropy),
      blackbird: createFeatherTexture(BIRD_SPECIES.blackbird, lockedAnisotropy),
      dove: createFeatherTexture(BIRD_SPECIES.dove, lockedAnisotropy),
    };

    const birdMaterials: Record<
      BirdSpeciesId,
      {
        plumageMat: THREE.MeshStandardMaterial;
        wingMat: THREE.MeshStandardMaterial;
        breastMat: THREE.MeshStandardMaterial;
        headMat: THREE.MeshStandardMaterial;
        beakMat: THREE.MeshStandardMaterial;
        legMat: THREE.MeshStandardMaterial;
        eyeMat: THREE.MeshStandardMaterial;
      }
    > = {
      robin: {} as never,
      bluetit: {} as never,
      blackbird: {} as never,
      dove: {} as never,
    };

    (['robin', 'bluetit', 'blackbird', 'dove'] as BirdSpeciesId[]).forEach((sp) => {
      const pal = BIRD_SPECIES[sp];
      const tex = birdTextures[sp];
      birdMaterials[sp] = {
        plumageMat: new THREE.MeshStandardMaterial({
          map: tex.map,
          bumpMap: tex.bumpMap,
          bumpScale: 0.008,
          roughness: 0.78,
          metalness: 0.02,
          vertexColors: true,
        }),
        wingMat: new THREE.MeshStandardMaterial({
          map: tex.map,
          bumpMap: tex.bumpMap,
          bumpScale: 0.009,
          color: pal.wingAccent,
          roughness: 0.72,
          metalness: 0.04,
          side: THREE.DoubleSide,
        }),
        breastMat: new THREE.MeshStandardMaterial({
          map: tex.map,
          color: pal.breastColor,
          roughness: 0.82,
          metalness: 0.01,
        }),
        headMat: new THREE.MeshStandardMaterial({
          map: tex.map,
          color: pal.headColor,
          roughness: 0.74,
          metalness: 0.03,
        }),
        beakMat: new THREE.MeshStandardMaterial({
          color: pal.beakColor,
          roughness: 0.36,
          metalness: 0.08,
        }),
        legMat: new THREE.MeshStandardMaterial({
          color: pal.legColor,
          roughness: 0.65,
          metalness: 0.05,
        }),
        eyeMat: new THREE.MeshStandardMaterial({
          color: '#0D0E11',
          roughness: 0.08,
          metalness: 0.25,
        }),
      };
    });

    const butterflyTextures: Record<ButterflySpeciesId, THREE.CanvasTexture> = {
      monarch: createButterflyWingTexture('monarch', lockedAnisotropy),
      swallowtail: createButterflyWingTexture('swallowtail', lockedAnisotropy),
      morpho: createButterflyWingTexture('morpho', lockedAnisotropy),
      admiral: createButterflyWingTexture('admiral', lockedAnisotropy),
    };

    const butterflyBodyMat = new THREE.MeshStandardMaterial({
      color: '#1C1917',
      roughness: 0.58,
      metalness: 0.08,
    });

    const butterflyWingMats: Record<ButterflySpeciesId, THREE.MeshStandardMaterial> = {
      monarch: new THREE.MeshStandardMaterial({
        map: butterflyTextures.monarch,
        alphaTest: 0.38,
        side: THREE.DoubleSide,
        roughness: 0.44,
        metalness: 0.06,
      }),
      swallowtail: new THREE.MeshStandardMaterial({
        map: butterflyTextures.swallowtail,
        alphaTest: 0.38,
        side: THREE.DoubleSide,
        roughness: 0.4,
        metalness: 0.08,
      }),
      morpho: new THREE.MeshStandardMaterial({
        map: butterflyTextures.morpho,
        alphaTest: 0.38,
        side: THREE.DoubleSide,
        roughness: 0.24,
        metalness: 0.42,
      }),
      admiral: new THREE.MeshStandardMaterial({
        map: butterflyTextures.admiral,
        alphaTest: 0.38,
        side: THREE.DoubleSide,
        roughness: 0.38,
        metalness: 0.1,
      }),
    };

    const koiTextures: Record<KoiVarietyId, { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture }> = {
      kohaku: createKoiTexture('kohaku', lockedAnisotropy),
      sanke: createKoiTexture('sanke', lockedAnisotropy),
      yamabuki: createKoiTexture('yamabuki', lockedAnisotropy),
      asagi: createKoiTexture('asagi', lockedAnisotropy),
    };

    const fishEyeMat = new THREE.MeshStandardMaterial({
      color: '#101216',
      roughness: 0.08,
      metalness: 0.3,
    });

    return {
      birdGeo,
      butterflyGeo,
      fishGeo,
      birdTextures,
      birdMaterials,
      butterflyTextures,
      butterflyBodyMat,
      butterflyWingMats,
      koiTextures,
      fishEyeMat,
    };
  }, [lockedAnisotropy]);

  // Pre-build deterministic agents
  const sim = useMemo(() => {
    const rng = mulberry32(20261231);

    // 1. Initialize Birds (4 Blue Tit flock + 4 Robins + 3 Blackbirds + 3 Doves = 14)
    const birdSpecs: { species: BirdSpeciesId; flockGroup: number }[] = [
      { species: 'bluetit', flockGroup: 0 },
      { species: 'bluetit', flockGroup: 0 },
      { species: 'bluetit', flockGroup: 0 },
      { species: 'bluetit', flockGroup: 0 },
      { species: 'robin', flockGroup: -1 },
      { species: 'robin', flockGroup: -1 },
      { species: 'robin', flockGroup: -1 },
      { species: 'robin', flockGroup: -1 },
      { species: 'blackbird', flockGroup: -1 },
      { species: 'blackbird', flockGroup: -1 },
      { species: 'blackbird', flockGroup: -1 },
      { species: 'dove', flockGroup: -1 },
      { species: 'dove', flockGroup: -1 },
      { species: 'dove', flockGroup: -1 },
    ];

    const usedPerches = new Set<number>();
    const birds: BirdAgent[] = birdSpecs.map((sp, id) => {
      const pal = BIRD_SPECIES[sp.species];
      const footOffset = 0.072 * pal.scale;
      let perchIdx = -1;
      if (allPerches.length > 0 && (sp.species === 'bluetit' || id % 2 === 0)) {
        for (let attempt = 0; attempt < 25; attempt++) {
          const candidate = Math.floor(rng() * allPerches.length);
          if (!usedPerches.has(candidate)) {
            perchIdx = candidate;
            usedPerches.add(candidate);
            break;
          }
        }
      }

      const startGroundIdx = Math.floor(rng() * Math.max(1, BIRD_GROUND_SPOTS.length));
      const initialPos =
        perchIdx >= 0
          ? new THREE.Vector3(allPerches[perchIdx].x, allPerches[perchIdx].y + footOffset, allPerches[perchIdx].z)
          : new THREE.Vector3(
              BIRD_GROUND_SPOTS[startGroundIdx]?.x ?? 0,
              footOffset,
              BIRD_GROUND_SPOTS[startGroundIdx]?.z ?? 64
            );
      const initialYaw = perchIdx >= 0 ? allPerches[perchIdx].yaw : rng() * Math.PI * 2;
      const startState: BirdState = perchIdx >= 0 ? 'PERCHED' : pal.canForageGround ? 'WALKING' : 'PERCHED';

      return {
        id,
        species: sp.species,
        flockGroup: sp.flockGroup,
        state: startState,
        stateTimer: rng() * 3.5,
        stateDuration: 5.5 + rng() * 9.5,
        pos: initialPos.clone(),
        vel: new THREE.Vector3(),
        yaw: initialYaw,
        pitch: 0,
        roll: 0,
        perchIdx,
        targetPerchIdx: perchIdx,
        targetGroundIdx: startGroundIdx,
        targetPos: initialPos.clone(),
        flightStart: initialPos.clone(),
        flightControl: initialPos.clone(),
        flightEnd: initialPos.clone(),
        flightT: 0,
        flightDuration: 2.8,
        nextGroundAfterFlight: false,
        flapPhase: rng() * Math.PI * 2,
        glideCooldown: 0.9 + rng() * 1.4,
        glidingFor: 0,
        walkPhase: rng() * Math.PI * 2,
        peckTimer: 1.5 + rng() * 2.5,
        headYaw: 0,
        headTargetYaw: 0,
        headPitch: 0,
        headTargetPitch: 0,
        headTurnTimer: 0.6 + rng() * 1.8,
        blinkTimer: 1.5 + rng() * 3.5,
        callTimer: 3.5 + rng() * 9.0,
        rootRef: null,
        torsoRef: null,
        headRef: null,
        rightWingRef: null,
        rightOuterRef: null,
        leftWingRef: null,
        leftOuterRef: null,
        tailRef: null,
        leftLegRef: null,
        rightLegRef: null,
        eyeLeftRef: null,
        eyeRightRef: null,
      };
    });

    // 2. Initialize Butterflies (36 total: 14 dedicated Reflecting Pool residents + 22 garden flowerbeds)
    const butterflySpeciesCycle: ButterflySpeciesId[] = ['monarch', 'swallowtail', 'morpho', 'admiral'];
    const poolResidentSpots: { x: number; y: number; z: number; bedId: string }[] = [
      // 8 resident butterflies right around South Botanical Reflecting Pool & its benches
      { x: 0.7, y: 0.62, z: 71.7, bedId: 'south-east-bed' },
      { x: -0.3, y: 0.72, z: 70.1, bedId: 'south-east-bed' },
      { x: -2.2, y: 0.58, z: 73.9, bedId: 'south-east-bed' },
      { x: -5.9, y: 0.68, z: 71.1, bedId: 'cascade-bed' },
      { x: -8.6, y: 0.64, z: 72.6, bedId: 'cascade-bed' },
      { x: -10.3, y: 0.62, z: 72.9, bedId: 'cascade-bed' },
      { x: -4.2, y: 0.74, z: 68.7, bedId: 'south-east-bed' },
      { x: -6.8, y: 0.66, z: 74.1, bedId: 'cascade-bed' },
      // 3 resident butterflies around West Garden Circular Pool & Bench
      { x: -11.1, y: 0.64, z: 58.3, bedId: 'west-pool-bed' },
      { x: -14.8, y: 0.68, z: 57.6, bedId: 'west-pool-bed' },
      { x: -12.6, y: 0.62, z: 55.2, bedId: 'west-pool-bed' },
      // 3 resident butterflies around East Courtyard Trough & Plaza Reflecting Pools
      { x: 27.1, y: 0.64, z: 16.9, bedId: 'east-court-bed' },
      { x: -14.3, y: 0.66, z: 17.5, bedId: 'plaza-west-bed' },
      { x: 14.3, y: 0.66, z: 17.5, bedId: 'plaza-east-bed' },
    ];

    const totalButterflies = 36;
    const butterflies: ButterflyAgent[] = Array.from({ length: totalButterflies }, (_, id) => {
      const species = butterflySpeciesCycle[id % butterflySpeciesCycle.length];
      const poolSpot = id < poolResidentSpots.length ? poolResidentSpots[id] : null;
      const anchorIdx =
        flowerAnchors.length > 0
          ? Math.floor((id / totalButterflies) * flowerAnchors.length + rng() * 6) % flowerAnchors.length
          : 0;
      const baseAnchor: GardenFlowerAnchor = flowerAnchors[anchorIdx] ?? {
        x: -3.5,
        y: 0.36,
        z: 67.5,
        species: 'lavender',
        bedId: 'south-east-bed',
      };
      const anchor: GardenFlowerAnchor = poolSpot
        ? {
            x: poolSpot.x,
            y: poolSpot.y - 0.16,
            z: poolSpot.z,
            species: baseAnchor.species,
            bedId: poolSpot.bedId,
          }
        : baseAnchor;
      const startPos = new THREE.Vector3(
        anchor.x + (rng() - 0.5) * (poolSpot ? 0.9 : 1.1),
        (poolSpot ? poolSpot.y : anchor.y + 0.35) + rng() * 0.42,
        anchor.z + (rng() - 0.5) * (poolSpot ? 0.9 : 1.1)
      );
      const restAtStart = poolSpot ? false : id % 4 === 0;
      return {
        id,
        species,
        scale:
          (species === 'swallowtail' || species === 'morpho' ? 1.56 : 1.42) *
          (0.92 + rng() * 0.24),
        state: restAtStart ? 'PETAL_REST' : 'FLIGHT',
        stateTimer: rng() * 2.5,
        stateDuration: restAtStart ? 2.5 + rng() * 3.5 : 4.2 + rng() * 5.0,
        pos: restAtStart ? new THREE.Vector3(anchor.x, anchor.y + 0.014, anchor.z) : startPos,
        yaw: rng() * Math.PI * 2,
        pitch: 0,
        homeAnchor: anchor,
        targetAnchor: anchor,
        wanderCenter: new THREE.Vector3(
          anchor.x,
          poolSpot ? poolSpot.y : anchor.y + 0.52,
          anchor.z
        ),
        flapPhase: rng() * Math.PI * 2,
        flapHz: species === 'morpho' ? 7.2 + rng() * 1.6 : 8.5 + rng() * 2.4,
        speed: 0.78 + rng() * 0.46,
        phaseOffset: rng() * 100,
        rootRef: null,
        rightWingRef: null,
        leftWingRef: null,
      };
    });

    // 3. Initialize Underwater Koi Fish across the 5 ponds
    const varieties: KoiVarietyId[] = ['kohaku', 'sanke', 'yamabuki', 'asagi'];
    const fish: FishAgent[] = [];
    let fishId = 0;

    POND_SWIM_ZONES.forEach((pond, pondIndex) => {
      for (let k = 0; k < pond.fishCount; k++) {
        const variety = varieties[(fishId + pondIndex) % varieties.length];
        const tex = shared.koiTextures[variety];
        const uniforms = {
          uSwimPhase: { value: rng() * Math.PI * 2 },
          uAmp: { value: 0.85 },
          uJumpCurl: { value: 0 },
        };

        const bodyMat = new THREE.MeshPhysicalMaterial({
          map: tex.map,
          bumpMap: tex.bumpMap,
          bumpScale: 0.005,
          roughness: 0.22,
          metalness: 0.08,
          clearcoat: 0.85,
          clearcoatRoughness: 0.14,
        });
        applyFishSwimShader(bodyMat, uniforms, 'galerie-koi-body-v1');

        const finColor =
          variety === 'yamabuki'
            ? '#F0CC64'
            : variety === 'asagi'
              ? '#DE7436'
              : '#F2EDE4';
        const finMat = new THREE.MeshStandardMaterial({
          color: finColor,
          roughness: 0.32,
          metalness: 0.04,
          transparent: true,
          opacity: 0.84,
          side: THREE.DoubleSide,
        });
        applyFishSwimShader(finMat, uniforms, 'galerie-koi-fin-v1');

        // Spawn cleanly inside pond bounds away from lily pads & central bubblers
        let sx = pond.centerX;
        let sz = pond.centerZ;
        if (pond.shape === 'circle') {
          const ang = (k / pond.fishCount) * Math.PI * 2 + rng() * 0.5;
          const rad = pond.minRadius + 0.35 + rng() * (pond.maxRadius - pond.minRadius - 0.65);
          sx += Math.cos(ang) * rad;
          sz += Math.sin(ang) * rad;
        } else {
          sx += (rng() - 0.5) * (pond.halfW * 1.45);
          sz += (rng() - 0.5) * (pond.halfD * 1.45);
        }
        const clamped = clampToPondInterior(pond, sx, sz, 0.32);
        const depth = THREE.MathUtils.lerp(pond.floorY + 0.06, pond.waterY - 0.06, 0.3 + rng() * 0.5);
        const yaw = rng() * Math.PI * 2;
        const speed = 0.36 + rng() * 0.24;

        // Roughly 60% of fish in jump-allowed ponds periodically perform natural leaps
        const canJump = pond.jumpAllowed && k % 5 !== 4 && k % 5 !== 2;

        fish.push({
          id: fishId++,
          variety,
          pondIndex,
          pond,
          scale: 0.72 + rng() * 0.36,
          canJump,
          state: 'CRUISE',
          stateTimer: 0,
          pos: new THREE.Vector3(clamped.x, depth, clamped.z),
          vel: new THREE.Vector3(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed),
          yaw,
          pitch: 0,
          roll: 0,
          targetDepth: depth,
          targetSpeed: speed,
          curSpeed: speed,
          turnTimer: 1.5 + rng() * 3.5,
          turnBias: (rng() - 0.5) * 0.9,
          idleTimer: 6 + rng() * 10,
          jumpCooldown: 4.5 + fishId * 2.1 + rng() * 14.0,
          launchPos: new THREE.Vector3(),
          launchDirX: 0,
          launchDirZ: 1,
          airTime: 0,
          jumpFlipSign: rng() > 0.5 ? 1 : -1,
          uniforms,
          bodyMat,
          finMat,
          rootRef: null,
          leftPecRef: null,
          rightPecRef: null,
        });
      }
    });

    // 4. Pooled splash droplets & expanding ripple rings
    const droplets: SplashDroplet[] = Array.from({ length: SPLASH_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: -10,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      waterY: 0.35,
      age: 0,
      life: 0.6,
      scale: 1,
    }));

    const ripples: SurfaceRipple[] = Array.from({ length: RIPPLE_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: -10,
      z: 0,
      age: 0,
      life: 1.4,
      maxScale: 1,
      delay: 0,
    }));

    return {
      birds,
      butterflies,
      fish,
      droplets,
      ripples,
      usedPerches,
      dropletCursor: 0,
      rippleCursor: 0,
    };
  }, [allPerches, flowerAnchors, shared.koiTextures]);

  const splashMeshRef = useRef<THREE.InstancedMesh>(null);
  const rippleGroupRef = useRef<THREE.Group>(null);
  const frameSkipRef = useRef(0);
  const rippleRingGeo = useMemo(() => new THREE.RingGeometry(0.38, 0.45, 28), []);
  useEffect(() => () => rippleRingGeo.dispose(), [rippleRingGeo]);

  // Keep shared zero-GC wildlife registry synchronized with current butterflies & fish
  useEffect(() => {
    wildlifeRegistry.butterflies = sim.butterflies.map((bf) => ({
      id: bf.id,
      x: bf.pos.x,
      y: bf.pos.y,
      z: bf.pos.z,
      resting: bf.state === 'PETAL_REST',
      scaredUntil: 0,
    }));
    wildlifeRegistry.fish = sim.fish.map((f) => ({
      id: f.id,
      pondId: f.pond.id,
      x: f.pos.x,
      y: f.pos.y,
      z: f.pos.z,
      jumping: f.state === 'AIRBORNE_JUMP',
    }));
    return () => {
      wildlifeRegistry.butterflies = [];
      wildlifeRegistry.fish = [];
      wildlifeRegistry.poolPlayRequest.active = false;
    };
  }, [sim]);

  // Dispose textures, geometries, and materials on unmount
  useEffect(() => {
    return () => {
      Object.values(shared.birdGeo).forEach((g) => g.dispose());
      Object.values(shared.butterflyGeo).forEach((g) => g.dispose());
      Object.values(shared.fishGeo).forEach((g) => g.dispose());
      Object.values(shared.birdTextures).forEach((t) => {
        t.map.dispose();
        t.bumpMap.dispose();
      });
      Object.values(shared.birdMaterials).forEach((set) => {
        Object.values(set).forEach((m) => m.dispose());
      });
      Object.values(shared.butterflyTextures).forEach((t) => t.dispose());
      shared.butterflyBodyMat.dispose();
      Object.values(shared.butterflyWingMats).forEach((m) => m.dispose());
      Object.values(shared.koiTextures).forEach((t) => {
        t.map.dispose();
        t.bumpMap.dispose();
      });
      shared.fishEyeMat.dispose();
      sim.fish.forEach((f) => {
        f.bodyMat.dispose();
        f.finMat.dispose();
      });
    };
  }, [shared, sim.fish]);

  // Spawn helpers for splash particles & concentric ripple rings (zero allocations)
  const spawnSplashBurst = (x: number, waterY: number, z: number, count: number, strength: number) => {
    for (let i = 0; i < count; i++) {
      const slot = sim.droplets[sim.dropletCursor];
      sim.dropletCursor = (sim.dropletCursor + 1) % SPLASH_POOL_SIZE;
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.45;
      const outSpeed = (0.35 + Math.random() * 0.72) * strength;
      slot.active = true;
      slot.x = x + Math.cos(a) * 0.05;
      slot.y = waterY + 0.015;
      slot.z = z + Math.sin(a) * 0.05;
      slot.vx = Math.cos(a) * outSpeed;
      slot.vy = (1.35 + Math.random() * 1.45) * strength;
      slot.vz = Math.sin(a) * outSpeed;
      slot.waterY = waterY;
      slot.age = 0;
      slot.life = 0.42 + Math.random() * 0.34;
      slot.scale = (0.65 + Math.random() * 0.75) * strength;
    }

    // Two staggered concentric surface ripple rings
    for (let r = 0; r < 2; r++) {
      const rSlot = sim.ripples[sim.rippleCursor];
      sim.rippleCursor = (sim.rippleCursor + 1) % RIPPLE_POOL_SIZE;
      rSlot.active = true;
      rSlot.x = x;
      rSlot.y = waterY + 0.008;
      rSlot.z = z;
      rSlot.age = 0;
      rSlot.delay = r * 0.16;
      rSlot.life = 1.25 + r * 0.35;
      rSlot.maxScale = (0.85 + r * 0.42) * strength;
    }
  };

  // Quality tier active caps (all 6 tiers)
  const maxBirds =
    qualityTier === 'compatibility'
      ? 5
      : qualityTier === 'legacy'
        ? 6
        : qualityTier === 'performance'
          ? 8
          : qualityTier === 'balanced'
            ? 12
            : sim.birds.length;
  const maxButterflies =
    qualityTier === 'compatibility'
      ? 12
      : qualityTier === 'legacy'
        ? 15
        : qualityTier === 'performance'
          ? 20
          : qualityTier === 'balanced'
            ? 28
            : sim.butterflies.length;
  const activeFishCap =
    qualityTier === 'compatibility'
      ? 8
      : qualityTier === 'legacy'
        ? 10
        : qualityTier === 'performance'
          ? 12
          : qualityTier === 'balanced'
            ? 17
            : sim.fish.length;
  const splashWasActiveRef = useRef(true);

  useFrame((state, rawDt) => {
    const dt = Math.min(0.05, rawDt);
    const t = state.clock.elapsedTime;
    const listener = listenerPosRef.current;

    // Update camera frustum once per frame for fast offscreen animation skip
    _projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_projScreenMatrix);
    frameSkipRef.current = (frameSkipRef.current + 1) % 3;

    // Skip heavy wing articulation when player is deep indoors with no view outdoors
    const deeplyIndoors = listener.z < 5.0 && listener.x > -24 && listener.x < 24;

    // =========================================================================
    // 1. BIRDS SIMULATION
    // =========================================================================
    for (let i = 0; i < sim.birds.length; i++) {
      const b = sim.birds[i];
      if (i >= maxBirds) {
        if (b.rootRef) b.rootRef.visible = false;
        continue;
      }

      const pal = BIRD_SPECIES[b.species];
      const footOffset = 0.072 * pal.scale;
      const distCam = Math.hypot(b.pos.x - camera.position.x, b.pos.z - camera.position.z);

      if (deeplyIndoors || distCam > 92) {
        if (b.rootRef) b.rootRef.visible = false;
        continue;
      }

      _sphere.center.copy(b.pos);
      _sphere.radius = 0.9;
      const inView = _frustum.intersectsSphere(_sphere);
      if (b.rootRef) b.rootRef.visible = inView;

      // Throttle visual animation math slightly if far away or out of frustum
      const farFade = !inView || distCam > 54;
      b.stateTimer += dt;

      // Proximity startle check (visitors or moving cars startle perched-low or ground birds)
      const distVisitor = Math.hypot(b.pos.x - listener.x, b.pos.z - listener.z);
      if (
        (b.state === 'WALKING' || b.state === 'PERCHED' || b.state === 'RESTING') &&
        b.pos.y < 2.2 &&
        distVisitor < 3.4
      ) {
        // Pick an elevated tree perch away from the visitor
        let bestIdx = -1;
        let bestScore = -Infinity;
        for (let p = 0; p < allPerches.length; p++) {
          if (sim.usedPerches.has(p)) continue;
          const pt = allPerches[p];
          if (pt.y < 2.6) continue;
          const dPerchToBird = Math.hypot(pt.x - b.pos.x, pt.z - b.pos.z);
          if (dPerchToBird < 5 || dPerchToBird > 26) continue;
          const dVisitor = Math.hypot(pt.x - listener.x, pt.z - listener.z);
          const score = dVisitor - dPerchToBird * 0.35;
          if (score > bestScore) {
            bestScore = score;
            bestIdx = p;
          }
        }
        if (b.perchIdx >= 0) sim.usedPerches.delete(b.perchIdx);
        b.perchIdx = -1;
        if (bestIdx >= 0) {
          sim.usedPerches.add(bestIdx);
          b.targetPerchIdx = bestIdx;
          const tp = allPerches[bestIdx];
          b.targetPos.set(tp.x, tp.y + footOffset, tp.z);
        } else {
          b.targetPerchIdx = -1;
          b.targetPos.set(b.pos.x + (b.pos.x - listener.x) * 2.5, 5.2, b.pos.z + (b.pos.z - listener.z) * 2.5);
        }
        b.nextGroundAfterFlight = false;
        b.state = 'TAKING_OFF';
        b.stateTimer = 0;
        b.stateDuration = 0.38;
      }

      // State Machine Transitions & Kinematics
      if (b.state === 'PERCHED' || b.state === 'RESTING') {
        b.pitch = THREE.MathUtils.damp(b.pitch, b.state === 'RESTING' ? 0.08 : 0, 8, dt);
        b.roll = THREE.MathUtils.damp(b.roll, 0, 8, dt);

        // Realistic quick head saccades & curious tilts
        b.headTurnTimer -= dt;
        if (b.headTurnTimer <= 0) {
          b.headTurnTimer = b.state === 'RESTING' ? 1.8 + Math.random() * 2.8 : 0.7 + Math.random() * 2.1;
          b.headTargetYaw = (Math.random() - 0.5) * 1.35;
          b.headTargetPitch = (Math.random() - 0.45) * 0.42;
        }
        b.headYaw = THREE.MathUtils.damp(b.headYaw, b.headTargetYaw, 15, dt);
        b.headPitch = THREE.MathUtils.damp(b.headPitch, b.headTargetPitch, 14, dt);

        // Occasional natural species bird song outdoors
        b.callTimer -= dt;
        if (b.callTimer <= 0) {
          b.callTimer = 5.5 + Math.random() * 11.0;
          if (!deeplyIndoors && listener.z >= 9.0) {
            spatialAudio.playBirdCall(
              b.species,
              b.pos.x - listener.x,
              b.pos.y - 1.5,
              b.pos.z - listener.z,
              listener.yaw
            );
          }
        }

        if (b.stateTimer >= b.stateDuration) {
          // Decide next behavior: rest briefly OR take off to another perch/lawn
          if (b.state === 'PERCHED' && Math.random() < 0.28) {
            b.state = 'RESTING';
            b.stateTimer = 0;
            b.stateDuration = 4.0 + Math.random() * 6.0;
          } else {
            // Pick destination (flock birds prefer flying near flockmates or nearby tree perches)
            const chooseGround =
              pal.canForageGround && BIRD_GROUND_SPOTS.length > 0 && b.perchIdx >= 0 && Math.random() < 0.36;

            if (b.perchIdx >= 0) sim.usedPerches.delete(b.perchIdx);
            b.perchIdx = -1;

            if (chooseGround) {
              const gIdx = Math.floor(Math.random() * BIRD_GROUND_SPOTS.length);
              const gp = BIRD_GROUND_SPOTS[gIdx];
              b.targetGroundIdx = gIdx;
              b.targetPerchIdx = -1;
              b.targetPos.set(gp.x, footOffset, gp.z);
              b.nextGroundAfterFlight = true;
            } else {
              // Select another nearby perch (flock prefers trees near flock 0 birds)
              let chosen = -1;
              for (let att = 0; att < 24; att++) {
                const candidate = Math.floor(Math.random() * allPerches.length);
                if (sim.usedPerches.has(candidate)) continue;
                const d = Math.hypot(allPerches[candidate].x - b.pos.x, allPerches[candidate].z - b.pos.z);
                if (d >= 4 && d <= 28) {
                  chosen = candidate;
                  break;
                }
              }
              if (chosen < 0 && allPerches.length > 0) {
                chosen = Math.floor(Math.random() * allPerches.length);
              }
              if (chosen >= 0) {
                sim.usedPerches.add(chosen);
                b.targetPerchIdx = chosen;
                const tp = allPerches[chosen];
                b.targetPos.set(tp.x, tp.y + footOffset, tp.z);
              }
              b.nextGroundAfterFlight = false;
            }

            b.state = 'TAKING_OFF';
            b.stateTimer = 0;
            b.stateDuration = 0.38;
          }
        }
      } else if (b.state === 'WALKING') {
        // Ground foraging: brisk little avian hops alternating with pecking pauses
        b.peckTimer -= dt;
        const isPecking = b.peckTimer > 0 && b.peckTimer < 0.72;
        if (b.peckTimer <= 0) {
          b.peckTimer = 1.4 + Math.random() * 2.4;
          // Slight forage stroll direction adjustment toward current turf patch
          const home = BIRD_GROUND_SPOTS[b.targetGroundIdx] ?? BIRD_GROUND_SPOTS[0];
          const toHomeYaw = home
            ? Math.atan2(home.x - b.pos.x, home.z - b.pos.z)
            : b.yaw;
          const distHome = home ? Math.hypot(home.x - b.pos.x, home.z - b.pos.z) : 0;
          b.targetPos.y = footOffset;
          if (distHome > 2.2) {
            b.yaw += shortestAngleDiff(b.yaw, toHomeYaw) * 0.6;
          } else {
            b.yaw += (Math.random() - 0.5) * 1.4;
          }
        }

        if (isPecking) {
          const peckWave = Math.sin(((0.72 - b.peckTimer) / 0.72) * Math.PI * 3);
          b.pitch = THREE.MathUtils.damp(b.pitch, 0.42 + Math.max(0, peckWave) * 0.25, 18, dt);
          b.pos.y = THREE.MathUtils.damp(b.pos.y, footOffset, 18, dt);
        } else {
          const hopSpeed = b.species === 'dove' ? 0.34 : 0.46;
          b.walkPhase += dt * (b.species === 'dove' ? 9.0 : 14.0);
          const hop = Math.abs(Math.sin(b.walkPhase)) * 0.022 * pal.scale;
          b.pos.x += Math.sin(b.yaw) * hopSpeed * dt;
          b.pos.z += Math.cos(b.yaw) * hopSpeed * dt;
          b.pos.y = footOffset + hop;
          b.pitch = THREE.MathUtils.damp(b.pitch, -0.05, 12, dt);
        }
        b.headYaw = THREE.MathUtils.damp(b.headYaw, Math.sin(t * 2.2 + b.id) * 0.28, 10, dt);
        b.headPitch = THREE.MathUtils.damp(b.headPitch, 0, 10, dt);

        if (b.stateTimer >= b.stateDuration) {
          // Fly back up to a perch
          let chosen = -1;
          for (let att = 0; att < 20; att++) {
            const cIdx = Math.floor(Math.random() * allPerches.length);
            if (!sim.usedPerches.has(cIdx)) {
              chosen = cIdx;
              break;
            }
          }
          if (chosen >= 0) {
            sim.usedPerches.add(chosen);
            b.targetPerchIdx = chosen;
            const tp = allPerches[chosen];
            b.targetPos.set(tp.x, tp.y + footOffset, tp.z);
            b.nextGroundAfterFlight = false;
            b.state = 'TAKING_OFF';
            b.stateTimer = 0;
            b.stateDuration = 0.38;
          } else {
            b.stateTimer = 0;
          }
        }
      } else if (b.state === 'TAKING_OFF') {
        const u = Math.min(1, b.stateTimer / b.stateDuration);
        const dirX = b.targetPos.x - b.pos.x;
        const dirZ = b.targetPos.z - b.pos.z;
        const desiredYaw = Math.atan2(dirX, dirZ);
        b.yaw += shortestAngleDiff(b.yaw, desiredYaw) * Math.min(1, dt * 10);
        b.flapPhase += dt * pal.flapRateHz * 1.25 * Math.PI * 2;
        if (u > 0.28) {
          b.pos.y += dt * 1.55;
          b.pos.x += Math.sin(b.yaw) * 1.65 * dt;
          b.pos.z += Math.cos(b.yaw) * 1.65 * dt;
          b.pitch = THREE.MathUtils.damp(b.pitch, -0.45, 10, dt);
        } else {
          // Brief crouch before spring
          b.pitch = THREE.MathUtils.damp(b.pitch, 0.22, 16, dt);
        }

        if (b.stateTimer >= b.stateDuration) {
          b.flightStart.copy(b.pos);
          b.flightEnd.copy(b.targetPos);
          // Elevated curved mid-air control arc (clear of low obstacles)
          const midX = (b.flightStart.x + b.flightEnd.x) * 0.5 + (Math.random() - 0.5) * 3.4;
          const midZ = (b.flightStart.z + b.flightEnd.z) * 0.5 + (Math.random() - 0.5) * 3.4;
          const peakY = Math.max(b.flightStart.y, b.flightEnd.y) + 2.4 + Math.random() * 2.6;
          b.flightControl.set(midX, Math.min(14.5, peakY), midZ);

          const chordDist = b.flightStart.distanceTo(b.flightEnd);
          const cruiseSpeed = b.species === 'dove' ? 5.6 : b.species === 'blackbird' ? 5.0 : 4.4;
          b.flightDuration = Math.max(1.25, chordDist / cruiseSpeed);
          b.flightT = 0;
          b.glidingFor = 0;
          b.glideCooldown = 0.7 + Math.random() * 1.1;
          b.state = 'FLYING';
          b.stateTimer = 0;
        }
      } else if (b.state === 'FLYING') {
        b.flightT = Math.min(1, b.flightT + dt / b.flightDuration);
        const u = b.flightT;
        const inv = 1 - u;

        // Quadratic Bezier curve P(u)
        const nextX = inv * inv * b.flightStart.x + 2 * inv * u * b.flightControl.x + u * u * b.flightEnd.x;
        const nextY = inv * inv * b.flightStart.y + 2 * inv * u * b.flightControl.y + u * u * b.flightEnd.y;
        const nextZ = inv * inv * b.flightStart.z + 2 * inv * u * b.flightControl.z + u * u * b.flightEnd.z;

        // Loose flock separation & gentle cohesion for flockGroup >= 0
        let flockOffsetX = 0;
        let flockOffsetZ = 0;
        if (b.flockGroup >= 0) {
          for (let j = 0; j < maxBirds; j++) {
            if (j === i) continue;
            const mate = sim.birds[j];
            if (mate.flockGroup !== b.flockGroup || mate.state !== 'FLYING') continue;
            const dx = b.pos.x - mate.pos.x;
            const dz = b.pos.z - mate.pos.z;
            const d = Math.hypot(dx, dz);
            if (d > 0.01 && d < 0.75) {
              flockOffsetX += (dx / d) * (0.75 - d) * 1.8 * dt;
              flockOffsetZ += (dz / d) * (0.75 - d) * 1.8 * dt;
            }
          }
        }

        const vx = (nextX - b.pos.x) / Math.max(0.001, dt);
        const vy = (nextY - b.pos.y) / Math.max(0.001, dt);
        const vz = (nextZ - b.pos.z) / Math.max(0.001, dt);
        b.pos.set(nextX + flockOffsetX, nextY, nextZ + flockOffsetZ);

        const horiz = Math.hypot(vx, vz);
        const targetYaw = horiz > 0.05 ? Math.atan2(vx, vz) : b.yaw;
        const yawDelta = shortestAngleDiff(b.yaw, targetYaw);
        b.yaw += yawDelta * Math.min(1, dt * 8.5);
        b.roll = THREE.MathUtils.damp(b.roll, THREE.MathUtils.clamp(-yawDelta * 1.2, -0.52, 0.52), 7, dt);
        b.pitch = THREE.MathUtils.damp(b.pitch, -Math.atan2(vy, Math.max(0.25, horiz)), 9, dt);

        // Occasional short mid-flight wing-spread glide
        b.glideCooldown -= dt;
        if (b.glideCooldown <= 0 && b.glidingFor <= 0 && u > 0.25 && u < 0.75) {
          b.glidingFor = 0.28 + Math.random() * 0.28;
          b.glideCooldown = 1.0 + Math.random() * 1.4;
        }
        if (b.glidingFor > 0) {
          b.glidingFor -= dt;
        } else {
          b.flapPhase += dt * pal.flapRateHz * Math.PI * 2;
        }

        b.headYaw = THREE.MathUtils.damp(b.headYaw, 0, 10, dt);
        b.headPitch = THREE.MathUtils.damp(b.headPitch, 0, 10, dt);

        if (u >= 0.84) {
          b.state = 'LANDING';
          b.stateTimer = 0;
          b.stateDuration = Math.max(0.25, (1 - u) * b.flightDuration);
        }
      } else if (b.state === 'LANDING') {
        const u = Math.min(1, b.stateTimer / Math.max(0.15, b.stateDuration));
        const remT = THREE.MathUtils.lerp(0.84, 1.0, u);
        const inv = 1 - remT;
        const lx = inv * inv * b.flightStart.x + 2 * inv * remT * b.flightControl.x + remT * remT * b.flightEnd.x;
        const ly = inv * inv * b.flightStart.y + 2 * inv * remT * b.flightControl.y + remT * remT * b.flightEnd.y;
        const lz = inv * inv * b.flightStart.z + 2 * inv * remT * b.flightControl.z + remT * remT * b.flightEnd.z;

        b.pos.set(lx, ly, lz);
        // Flare pitch up to brake before touching down
        b.pitch = THREE.MathUtils.damp(b.pitch, -0.32 * (1 - u), 10, dt);
        b.roll = THREE.MathUtils.damp(b.roll, 0, 10, dt);
        b.flapPhase += dt * pal.flapRateHz * 1.15 * Math.PI * 2;

        if (u >= 1) {
          b.pos.copy(b.flightEnd);
          b.pitch = 0;
          b.roll = 0;
          if (b.nextGroundAfterFlight) {
            b.perchIdx = -1;
            b.state = 'WALKING';
            b.stateTimer = 0;
            b.stateDuration = 6.0 + Math.random() * 8.0;
          } else {
            b.perchIdx = b.targetPerchIdx;
            if (b.perchIdx >= 0 && allPerches[b.perchIdx]) {
              b.yaw = allPerches[b.perchIdx].yaw + (Math.random() - 0.5) * 0.5;
            }
            b.state = 'PERCHED';
            b.stateTimer = 0;
            b.stateDuration = 6.0 + Math.random() * 11.0;
          }
        }
      }

      // Skip matrix/bone updates when culled or very far
      if (!inView || (farFade && frameSkipRef.current !== i % 3)) continue;

      // Apply transforms to articulated Three.js nodes
      if (b.rootRef) {
        b.rootRef.position.copy(b.pos);
        b.rootRef.rotation.set(b.pitch, b.yaw, b.roll, 'YXZ');
      }
      if (b.headRef) {
        b.headRef.rotation.set(b.headPitch, b.headYaw, 0, 'YXZ');
      }

      // Eye blinks (subtle brief vertical squash)
      b.blinkTimer -= dt;
      if (b.blinkTimer < -0.1) b.blinkTimer = 2.6 + Math.random() * 3.8;
      const eyeOpenY = b.blinkTimer < 0 ? 0.14 : 1.0;
      if (b.eyeLeftRef) b.eyeLeftRef.scale.y = eyeOpenY;
      if (b.eyeRightRef) b.eyeRightRef.scale.y = eyeOpenY;

      // Articulated 2-joint wings: folded cleanly when perched/walking vs expressive beat in flight
      const inAir = b.state === 'FLYING' || b.state === 'TAKING_OFF' || b.state === 'LANDING';
      if (b.rightWingRef && b.leftWingRef && b.rightOuterRef && b.leftOuterRef && b.tailRef) {
        if (!inAir) {
          // Neatly tucked folded wings resting along back flanks
          b.rightWingRef.rotation.set(0.18, 0.92, -1.16);
          b.leftWingRef.rotation.set(0.18, -0.92, 1.16);
          b.rightOuterRef.rotation.set(0, 0.45, 0.48);
          b.leftOuterRef.rotation.set(0, 0.45, 0.48);
          b.tailRef.rotation.set(0.18 + Math.sin(t * 2.1 + b.id) * 0.04, 0, 0);
          b.tailRef.scale.set(1.0, 1, 1);
        } else if (b.glidingFor > 0 && b.state === 'FLYING') {
          // Dihedral soaring wings
          b.rightWingRef.rotation.set(0.04, 0.08, 0.14);
          b.leftWingRef.rotation.set(0.04, -0.08, -0.14);
          b.rightOuterRef.rotation.set(0, 0.06, 0.08);
          b.leftOuterRef.rotation.set(0, 0.06, 0.08);
          b.tailRef.rotation.set(-0.08, 0, 0);
          b.tailRef.scale.set(1.18, 1, 1);
        } else {
          const stroke = Math.sin(b.flapPhase);
          const outerFlex = Math.sin(b.flapPhase - 0.55) * 0.48;
          const innerRz = stroke * 0.72 + 0.08;
          const innerRy = Math.cos(b.flapPhase) * 0.16;
          b.rightWingRef.rotation.set(0.06, innerRy, innerRz);
          b.leftWingRef.rotation.set(0.06, -innerRy, -innerRz);
          b.rightOuterRef.rotation.set(0, 0.08, outerFlex);
          b.leftOuterRef.rotation.set(0, 0.08, outerFlex);

          const flare = b.state === 'LANDING' ? 1.32 : 1.08;
          b.tailRef.rotation.set(b.state === 'LANDING' ? -0.35 : -0.04, 0, 0);
          b.tailRef.scale.set(flare, 1, 1);
        }
      }

      // Legs tuck back gracefully during cruising flight, extend down on ground/perch/landing
      if (b.leftLegRef && b.rightLegRef) {
        if (b.state === 'FLYING') {
          b.leftLegRef.rotation.x = -1.05;
          b.rightLegRef.rotation.x = -1.05;
        } else if (b.state === 'WALKING') {
          const stride = Math.sin(b.walkPhase) * 0.32;
          b.leftLegRef.rotation.x = stride;
          b.rightLegRef.rotation.x = -stride;
        } else if (b.state === 'LANDING') {
          b.leftLegRef.rotation.x = 0.45;
          b.rightLegRef.rotation.x = 0.45;
        } else {
          b.leftLegRef.rotation.x = 0.05;
          b.rightLegRef.rotation.x = 0.05;
        }
      }
    }

    // =========================================================================
    // 2. BUTTERFLIES SIMULATION
    // =========================================================================
    for (let i = 0; i < sim.butterflies.length; i++) {
      const bf = sim.butterflies[i];
      if (i >= maxButterflies) {
        if (bf.rootRef) bf.rootRef.visible = false;
        continue;
      }

      const distCam = Math.hypot(bf.pos.x - camera.position.x, bf.pos.z - camera.position.z);
      if (deeplyIndoors || distCam > 48) {
        if (bf.rootRef) bf.rootRef.visible = false;
        continue;
      }

      _sphere.center.copy(bf.pos);
      _sphere.radius = 0.35;
      const inView = _frustum.intersectsSphere(_sphere);
      if (bf.rootRef) bf.rootRef.visible = inView;

      bf.stateTimer += dt;
      const regEntry = wildlifeRegistry.butterflies[i];
      const poolReq = wildlifeRegistry.poolPlayRequest;
      const isPlayButterfly = poolReq.active && i < 7;
      const playfulScare = Boolean(regEntry && regEntry.scaredUntil > t);
      const visitorDist = Math.hypot(bf.pos.x - listener.x, bf.pos.z - listener.z);
      if (
        (bf.state === 'PETAL_REST' && visitorDist < 1.85) ||
        (playfulScare && bf.state !== 'ASCENDING')
      ) {
        if (regEntry) regEntry.scaredUntil = 0;
        bf.state = 'ASCENDING';
        bf.stateTimer = 0;
        bf.stateDuration = isPlayButterfly ? 1.15 : 2.0;
        bf.yaw += (Math.random() - 0.5) * 1.4;
      }

      // Gently bring 7 vibrant butterflies to swirl right in front of the bench & reflecting pool rim
      if (isPlayButterfly) {
        const isRimHover = i >= 4;
        const baseCX = isRimHover ? THREE.MathUtils.lerp(poolReq.playX, poolReq.centerX, 0.42) : poolReq.playX;
        const baseCZ = isRimHover ? THREE.MathUtils.lerp(poolReq.playZ, poolReq.centerZ, 0.42) : poolReq.playZ;
        const angle = i * 0.92 + Math.sin(t * 0.42 + i * 1.3) * 0.35;
        const ringR = isRimHover ? 1.15 + (i % 3) * 0.35 : 0.72 + (i % 3) * 0.38;
        const desiredX = baseCX + Math.cos(angle) * ringR;
        const desiredZ = baseCZ + Math.sin(angle) * ringR;
        bf.wanderCenter.set(desiredX, 0.54 + (i % 3) * 0.14, desiredZ);

        const distFromPlay = Math.hypot(bf.pos.x - baseCX, bf.pos.z - baseCZ);
        if (distFromPlay > 6.5) {
          if (bf.state === 'PETAL_REST' || bf.state === 'APPROACH') {
            bf.state = 'FLIGHT';
            bf.stateTimer = 0;
            bf.stateDuration = 6.5;
          }
          // Glide briskly over from across the garden so Lucky has a full flock of butterflies
          const glideYaw = Math.atan2(desiredX - bf.pos.x, desiredZ - bf.pos.z);
          bf.yaw += shortestAngleDiff(bf.yaw, glideYaw) * Math.min(1, dt * 7);
          const approachSpeed = Math.min(5.5, Math.max(2.8, distFromPlay * 0.8));
          bf.pos.x += Math.sin(bf.yaw) * approachSpeed * dt;
          bf.pos.z += Math.cos(bf.yaw) * approachSpeed * dt;
          bf.pos.y = THREE.MathUtils.damp(bf.pos.y, 0.72, 4, dt);
        } else if (bf.state === 'PETAL_REST' && i < 6) {
          // Keep plenty of butterflies actively fluttering while visitor & Lucky are at the pool
          bf.state = 'FLIGHT';
          bf.stateTimer = 0;
          bf.stateDuration = 6.0;
        }
      }

      if (bf.state === 'PETAL_REST') {
        // Rest atop flower petal (subtly sways with petal wind)
        const windX = Math.sin(t * 1.55 + bf.targetAnchor.x * 0.45 + bf.targetAnchor.z * 0.38) * 0.016;
        bf.pos.set(bf.targetAnchor.x + windX, bf.targetAnchor.y + 0.016, bf.targetAnchor.z);
        bf.pitch = THREE.MathUtils.damp(bf.pitch, -0.18, 6, dt);
        bf.flapPhase += dt * 1.6;
        if (bf.stateTimer >= bf.stateDuration) {
          bf.state = Math.random() < 0.2 ? 'ASCENDING' : 'FLIGHT';
          bf.stateTimer = 0;
          bf.stateDuration = 3.5 + Math.random() * 5.0;
          if (!isPlayButterfly && flowerAnchors.length > 0) {
            const next = flowerAnchors[Math.floor(Math.random() * flowerAnchors.length)];
            bf.targetAnchor = next;
            bf.wanderCenter.set(next.x, next.y + 0.52, next.z);
          }
        }
      } else if (bf.state === 'ASCENDING') {
        bf.flapPhase += dt * bf.flapHz * 1.15 * Math.PI * 2;
        const turnWobble = Math.sin(t * 3.1 + bf.phaseOffset) * 1.4;
        bf.yaw += turnWobble * dt;
        bf.pos.x += Math.sin(bf.yaw) * bf.speed * 0.85 * dt;
        bf.pos.z += Math.cos(bf.yaw) * bf.speed * 0.85 * dt;
        bf.pos.y = Math.min(isPlayButterfly ? 2.15 : 4.8, bf.pos.y + dt * 0.78);
        bf.pitch = THREE.MathUtils.damp(bf.pitch, -0.38, 6, dt);

        if (bf.stateTimer >= bf.stateDuration) {
          bf.state = 'FLIGHT';
          bf.stateTimer = 0;
          bf.stateDuration = isPlayButterfly ? 6.5 : 4.0 + Math.random() * 4.5;
          if (!isPlayButterfly && flowerAnchors.length > 0) {
            const next = flowerAnchors[Math.floor(Math.random() * flowerAnchors.length)];
            bf.targetAnchor = next;
            bf.wanderCenter.set(next.x, next.y + 0.55, next.z);
          }
        }
      } else if (bf.state === 'APPROACH') {
        bf.flapPhase += dt * bf.flapHz * 0.9 * Math.PI * 2;
        const tx = bf.targetAnchor.x;
        const ty = bf.targetAnchor.y + 0.016;
        const tz = bf.targetAnchor.z;
        const dx = tx - bf.pos.x;
        const dy = ty - bf.pos.y;
        const dz = tz - bf.pos.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 0.045 || bf.stateTimer > 4.2) {
          bf.pos.set(tx, ty, tz);
          bf.state = 'PETAL_REST';
          bf.stateTimer = 0;
          bf.stateDuration = 2.6 + Math.random() * 4.2;
        } else {
          const desiredYaw = Math.atan2(dx, dz);
          bf.yaw += shortestAngleDiff(bf.yaw, desiredYaw) * Math.min(1, dt * 6);
          const step = Math.min(dist, bf.speed * 0.75 * dt);
          bf.pos.x += (dx / dist) * step;
          bf.pos.y += (dy / dist) * step;
          bf.pos.z += (dz / dist) * step;
          bf.pitch = THREE.MathUtils.damp(bf.pitch, -0.15, 6, dt);
        }
      } else {
        // FLIGHT: irregular delicate erratic flowerbed cruise
        bf.flapPhase += dt * bf.flapHz * Math.PI * 2;
        const wobble =
          Math.sin(t * 2.4 + bf.phaseOffset) * 1.45 +
          Math.cos(t * 4.3 + bf.phaseOffset * 1.3) * 0.95;

        const toHomeX = bf.wanderCenter.x - bf.pos.x;
        const toHomeZ = bf.wanderCenter.z - bf.pos.z;
        const distHome = Math.hypot(toHomeX, toHomeZ);
        if (distHome > (isPlayButterfly ? 1.55 : 3.2)) {
          const homeYaw = Math.atan2(toHomeX, toHomeZ);
          bf.yaw += shortestAngleDiff(bf.yaw, homeYaw) * dt * (isPlayButterfly ? 4.8 : 2.8);
        } else {
          bf.yaw += wobble * dt;
        }

        const vertBob = Math.sin(bf.flapPhase) * 0.095 + Math.sin(t * 1.6 + bf.phaseOffset) * 0.22;
        const targetY = THREE.MathUtils.clamp(
          bf.wanderCenter.y + vertBob,
          isPlayButterfly ? 0.42 : 0.34,
          isPlayButterfly ? 1.12 : 1.55
        );
        bf.pos.x += Math.sin(bf.yaw) * bf.speed * dt;
        bf.pos.z += Math.cos(bf.yaw) * bf.speed * dt;
        bf.pos.y = THREE.MathUtils.damp(bf.pos.y, targetY, 4.5, dt);
        bf.pitch = THREE.MathUtils.damp(bf.pitch, -0.18 + Math.sin(bf.flapPhase) * 0.1, 8, dt);

        if (bf.stateTimer >= bf.stateDuration) {
          if (isPlayButterfly) {
            bf.state = 'FLIGHT';
            bf.stateTimer = 0;
            bf.stateDuration = 5.0;
          } else {
            bf.state = Math.random() < 0.72 ? 'APPROACH' : 'ASCENDING';
            bf.stateTimer = 0;
            bf.stateDuration = bf.state === 'ASCENDING' ? 2.5 : 3.5;
          }
        }
      }

      if (regEntry) {
        regEntry.x = bf.pos.x;
        regEntry.y = bf.pos.y;
        regEntry.z = bf.pos.z;
        regEntry.resting = bf.state === 'PETAL_REST';
      }

      if (!inView) continue;

      if (bf.rootRef) {
        bf.rootRef.position.copy(bf.pos);
        bf.rootRef.rotation.set(bf.pitch, bf.yaw, 0, 'YXZ');
      }
      if (bf.rightWingRef && bf.leftWingRef) {
        const wingAngle =
          bf.state === 'PETAL_REST'
            ? 0.42 + Math.sin(bf.flapPhase) * 0.34
            : 0.35 + Math.sin(bf.flapPhase) * 0.85;
        bf.rightWingRef.rotation.z = wingAngle;
        bf.leftWingRef.rotation.z = -wingAngle;
      }
    }

    // =========================================================================
    // 3. UNDERWATER KOI FISH & DYNAMIC JUMPING PHYSICS
    // =========================================================================
    for (let i = 0; i < sim.fish.length; i++) {
      const f = sim.fish[i];
      if (i >= activeFishCap) {
        if (f.rootRef) f.rootRef.visible = false;
        continue;
      }

      const pond = f.pond;
      const distCam = Math.hypot(f.pos.x - camera.position.x, f.pos.z - camera.position.z);
      if (deeplyIndoors || distCam > 72) {
        if (f.rootRef) f.rootRef.visible = false;
        continue;
      }

      _sphere.center.copy(f.pos);
      _sphere.radius = 0.75;
      const inView = _frustum.intersectsSphere(_sphere);
      if (f.rootRef) f.rootRef.visible = inView;

      f.stateTimer += dt;
      if (f.canJump && f.state === 'CRUISE') {
        f.jumpCooldown -= dt;
      }

      const minY = pond.floorY + 0.052 * f.scale;
      const maxY = pond.waterY - 0.048 * f.scale;

      if (f.state === 'CRUISE' || f.state === 'IDLE_HOVER') {
        // Occasionally trigger a dynamic fish jump from eligible open pond space
        if (f.canJump && f.jumpCooldown <= 0 && isClearJumpSpot(pond, f.pos.x, f.pos.z)) {
          // Aim launch direction slightly toward pond center so fish always re-enters safely inside water!
          const toCenterX = pond.centerX - f.pos.x;
          const toCenterZ = pond.centerZ - f.pos.z;
          const cLen = Math.hypot(toCenterX, toCenterZ);
          const dirX = cLen > 0.25 ? toCenterX / cLen : Math.sin(f.yaw);
          const dirZ = cLen > 0.25 ? toCenterZ / cLen : Math.cos(f.yaw);
          f.launchDirX = dirX;
          f.launchDirZ = dirZ;
          f.state = 'JUMP_PREP';
          f.stateTimer = 0;
        } else {
          // Calm cruising / hovering cycle
          f.idleTimer -= dt;
          if (f.state === 'CRUISE' && f.idleTimer <= 0) {
            f.state = 'IDLE_HOVER';
            f.stateTimer = 0;
            f.targetSpeed = 0.1;
            f.idleTimer = 2.0 + Math.random() * 2.5;
          } else if (f.state === 'IDLE_HOVER' && f.idleTimer <= 0) {
            f.state = 'CRUISE';
            f.stateTimer = 0;
            f.targetSpeed = 0.36 + Math.random() * 0.28;
            f.idleTimer = 7.0 + Math.random() * 9.0;
          }

          f.turnTimer -= dt;
          if (f.turnTimer <= 0) {
            f.turnTimer = 1.6 + Math.random() * 3.2;
            f.turnBias = (Math.random() - 0.5) * 1.15;
            f.targetDepth = THREE.MathUtils.lerp(minY, maxY, 0.2 + Math.random() * 0.65);
          }

          // Smooth wall, obstacle, and inter-fish separation steering
          let steer = f.turnBias;
          const fwdX = Math.sin(f.yaw);
          const fwdZ = Math.cos(f.yaw);
          const lookX = f.pos.x + fwdX * 0.58;
          const lookZ = f.pos.z + fwdZ * 0.58;

          if (pond.shape === 'circle') {
            const dx = lookX - pond.centerX;
            const dz = lookZ - pond.centerZ;
            const r = Math.hypot(dx, dz);
            if (r > pond.maxRadius - 0.35 || r < pond.minRadius + 0.25) {
              const desiredX = r < pond.minRadius + 0.25 ? dx : -dx;
              const desiredZ = r < pond.minRadius + 0.25 ? dz : -dz;
              steer += shortestAngleDiff(f.yaw, Math.atan2(desiredX, desiredZ)) * 3.8;
            }
          } else {
            if (
              Math.abs(lookX - pond.centerX) > pond.halfW - 0.38 ||
              Math.abs(lookZ - pond.centerZ) > pond.halfD - 0.38
            ) {
              const toCenterYaw = Math.atan2(pond.centerX - f.pos.x, pond.centerZ - f.pos.z);
              steer += shortestAngleDiff(f.yaw, toCenterYaw) * 3.6;
            }
          }

          // Lily pad & bubbler avoidance
          for (let o = 0; o < pond.obstacles.length; o++) {
            const ob = pond.obstacles[o];
            const odx = f.pos.x - ob.x;
            const odz = f.pos.z - ob.z;
            const od = Math.hypot(odx, odz);
            if (od > 0.01 && od < ob.r + 0.28) {
              steer += shortestAngleDiff(f.yaw, Math.atan2(odx, odz)) * 3.2;
            }
          }

          // Gentle separation from pond-mates
          for (let j = 0; j < activeFishCap; j++) {
            if (j === i) continue;
            const other = sim.fish[j];
            if (other.pondIndex !== f.pondIndex || other.state === 'AIRBORNE_JUMP') continue;
            const mdx = f.pos.x - other.pos.x;
            const mdz = f.pos.z - other.pos.z;
            const md = Math.hypot(mdx, mdz);
            if (md > 0.01 && md < 0.48) {
              steer += shortestAngleDiff(f.yaw, Math.atan2(mdx, mdz)) * 2.1;
            }
          }

          f.yaw += steer * dt;
          f.curSpeed = THREE.MathUtils.damp(f.curSpeed, f.targetSpeed, 3.2, dt);
          f.pos.x += Math.sin(f.yaw) * f.curSpeed * dt;
          f.pos.z += Math.cos(f.yaw) * f.curSpeed * dt;

          const bounded = clampToPondInterior(pond, f.pos.x, f.pos.z, 0.24);
          if (bounded.x !== f.pos.x || bounded.z !== f.pos.z) {
            f.pos.x = bounded.x;
            f.pos.z = bounded.z;
            f.yaw += Math.PI * 0.45 * dt * 8;
          }

          const prevY = f.pos.y;
          f.pos.y = THREE.MathUtils.damp(f.pos.y, f.targetDepth, 2.2, dt);
          f.pos.y = THREE.MathUtils.clamp(f.pos.y, minY, maxY);
          const vy = (f.pos.y - prevY) / Math.max(0.001, dt);
          f.pitch = THREE.MathUtils.damp(f.pitch, -Math.atan2(vy, Math.max(0.18, f.curSpeed)), 6, dt);
          f.roll = THREE.MathUtils.damp(f.roll, THREE.MathUtils.clamp(-steer * 0.14, -0.25, 0.25), 5, dt);

          const swimHz = f.state === 'IDLE_HOVER' ? 2.8 : 4.2 + f.curSpeed * 11.5;
          f.uniforms.uSwimPhase.value += dt * swimHz;
          f.uniforms.uAmp.value = THREE.MathUtils.damp(
            f.uniforms.uAmp.value,
            f.state === 'IDLE_HOVER' ? 0.42 : 0.72 + f.curSpeed * 0.75,
            5,
            dt
          );
          f.uniforms.uJumpCurl.value = THREE.MathUtils.damp(f.uniforms.uJumpCurl.value, 0, 8, dt);
        }
      } else if (f.state === 'JUMP_PREP') {
        // Align heading toward open runway and dip deep slightly before upward sprint
        const targetYaw = Math.atan2(f.launchDirX, f.launchDirZ);
        f.yaw += shortestAngleDiff(f.yaw, targetYaw) * Math.min(1, dt * 8);
        f.pos.y = THREE.MathUtils.damp(f.pos.y, pond.floorY + 0.065, 6, dt);
        f.curSpeed = THREE.MathUtils.damp(f.curSpeed, 0.72, 4, dt);
        f.pos.x += Math.sin(f.yaw) * f.curSpeed * dt;
        f.pos.z += Math.cos(f.yaw) * f.curSpeed * dt;
        const bounded = clampToPondInterior(pond, f.pos.x, f.pos.z, 0.42);
        f.pos.x = bounded.x;
        f.pos.z = bounded.z;
        f.pitch = THREE.MathUtils.damp(f.pitch, 0.12, 8, dt);
        f.uniforms.uSwimPhase.value += dt * 13.0;
        f.uniforms.uAmp.value = THREE.MathUtils.damp(f.uniforms.uAmp.value, 1.15, 7, dt);

        if (f.stateTimer >= 0.48) {
          f.state = 'ASCENDING_APPROACH';
          f.stateTimer = 0;
        }
      } else if (f.state === 'ASCENDING_APPROACH') {
        // Rapid burst upward toward water surface
        f.curSpeed = THREE.MathUtils.damp(f.curSpeed, 1.75, 10, dt);
        const climbAngle = 0.96; // ~55 deg upward burst
        const vx = Math.sin(f.yaw) * Math.cos(climbAngle) * f.curSpeed;
        const vy = Math.sin(climbAngle) * f.curSpeed * 1.18;
        const vz = Math.cos(f.yaw) * Math.cos(climbAngle) * f.curSpeed;

        f.pos.x += vx * dt;
        f.pos.y += vy * dt;
        f.pos.z += vz * dt;
        f.pitch = THREE.MathUtils.damp(f.pitch, -climbAngle, 14, dt);
        f.uniforms.uSwimPhase.value += dt * 22.0;
        f.uniforms.uAmp.value = 1.38;

        if (f.pos.y >= pond.waterY - 0.01 || f.stateTimer > 0.75) {
          // Compute safe jump arc inside pond water boundaries
          const launchVSpeed = Math.sqrt(2 * 9.81 * (0.32 + Math.random() * (pond.maxJumpHeight - 0.34)));
          const totalFlightTime = (2 * launchVSpeed) / 9.81;
          const horizRange = 0.65 + Math.random() * 0.45;
          const safeHorizSpeed = Math.min(1.55, horizRange / totalFlightTime);

          f.launchPos.set(f.pos.x, pond.waterY, f.pos.z);
          f.vel.set(
            Math.sin(f.yaw) * safeHorizSpeed,
            launchVSpeed,
            Math.cos(f.yaw) * safeHorizSpeed
          );
          f.airTime = 0;
          f.jumpFlipSign = Math.random() > 0.5 ? 1 : -1;
          f.state = 'AIRBORNE_JUMP';
          f.stateTimer = 0;

          // Surface breach splash + light plop
          spawnSplashBurst(f.pos.x, pond.waterY, f.pos.z, 10, 0.7);
          if (!deeplyIndoors && listener.z >= 9.0) {
            spatialAudio.playFishJumpSplash(f.pos.x - listener.x, f.pos.z - listener.z, listener.yaw, 0.52);
          }
        }
      } else if (f.state === 'AIRBORNE_JUMP') {
        f.airTime += dt;
        f.vel.y -= 9.81 * dt;

        const nx = f.pos.x + f.vel.x * dt;
        const nz = f.pos.z + f.vel.z * dt;
        // Clamp horizontal motion softly inside safe pond bounds so re-entry ALWAYS hits water!
        const safeBox = clampToPondInterior(pond, nx, nz, 0.36);
        f.pos.x = safeBox.x;
        f.pos.z = safeBox.z;
        f.pos.y += f.vel.y * dt;

        const hSpeed = Math.hypot(f.vel.x, f.vel.z);
        f.pitch = -Math.atan2(f.vel.y, Math.max(0.25, hSpeed));
        f.roll = Math.sin(f.airTime * 11.0) * 0.28 * f.jumpFlipSign;

        // Expressive airborne C-curl spine flick
        f.uniforms.uSwimPhase.value += dt * 16.0;
        f.uniforms.uAmp.value = 0.88;
        f.uniforms.uJumpCurl.value = Math.sin(f.airTime * 13.5) * 1.15 * f.jumpFlipSign;

        // Re-entry water surface crossing!
        if (f.pos.y <= pond.waterY && f.vel.y < 0) {
          f.pos.y = pond.waterY;
          spawnSplashBurst(f.pos.x, pond.waterY, f.pos.z, 22, 1.05);
          if (!deeplyIndoors && listener.z >= 9.0) {
            spatialAudio.playFishJumpSplash(f.pos.x - listener.x, f.pos.z - listener.z, listener.yaw, 0.96);
          }
          f.state = 'REENTRY_SETTLE';
          f.stateTimer = 0;
        }
      } else if (f.state === 'REENTRY_SETTLE') {
        // Hydrodynamic water drag damps downward dive & prevents pebble-floor collision
        const drag = Math.exp(-5.6 * dt);
        f.vel.multiplyScalar(drag);
        f.pos.x += f.vel.x * dt;
        f.pos.z += f.vel.z * dt;
        f.pos.y = Math.max(minY + 0.02, f.pos.y + f.vel.y * dt);

        const safeBox = clampToPondInterior(pond, f.pos.x, f.pos.z, 0.28);
        f.pos.x = safeBox.x;
        f.pos.z = safeBox.z;

        f.pitch = THREE.MathUtils.damp(f.pitch, 0.05, 5.5, dt);
        f.roll = THREE.MathUtils.damp(f.roll, 0, 7, dt);
        f.uniforms.uJumpCurl.value = THREE.MathUtils.damp(f.uniforms.uJumpCurl.value, 0, 8, dt);
        f.uniforms.uSwimPhase.value += dt * 11.0;

        if (f.stateTimer >= 0.68 || f.pos.y <= maxY) {
          f.curSpeed = Math.max(0.38, Math.hypot(f.vel.x, f.vel.z));
          f.targetDepth = THREE.MathUtils.lerp(minY, maxY, 0.45);
          f.jumpCooldown = 11.0 + Math.random() * 17.0;
          f.state = 'CRUISE';
          f.stateTimer = 0;
        }
      }

      if (!inView) continue;

      if (f.rootRef) {
        f.rootRef.position.copy(f.pos);
        f.rootRef.rotation.set(f.pitch, f.yaw, f.roll, 'YXZ');
      }
      const fishReg = wildlifeRegistry.fish[i];
      if (fishReg) {
        fishReg.x = f.pos.x;
        fishReg.y = f.pos.y;
        fishReg.z = f.pos.z;
        fishReg.jumping = f.state === 'AIRBORNE_JUMP';
      }

      if (f.leftPecRef && f.rightPecRef) {
        const scull = Math.sin(f.uniforms.uSwimPhase.value * 0.7) * 0.22;
        f.rightPecRef.rotation.y = 0.25 + scull;
        f.leftPecRef.rotation.y = 0.25 + scull;
      }
    }

    // =========================================================================
    // 4. POOLED JUMP SPLASH DROPLETS & EXPANDING RIPPLE RINGS
    // =========================================================================
    if (splashMeshRef.current) {
      let anyActive = false;
      for (let i = 0; i < SPLASH_POOL_SIZE; i++) {
        if (sim.droplets[i].active) {
          anyActive = true;
          break;
        }
      }
      if (anyActive || splashWasActiveRef.current) {
        let stillActive = false;
        for (let i = 0; i < SPLASH_POOL_SIZE; i++) {
          const d = sim.droplets[i];
          if (!d.active) {
            _dummy.position.set(0, -30, 0);
            _dummy.scale.set(0.001, 0.001, 0.001);
            _dummy.updateMatrix();
            splashMeshRef.current.setMatrixAt(i, _dummy.matrix);
            continue;
          }

          d.age += dt;
          d.vy -= 9.81 * dt;
          d.x += d.vx * dt;
          d.y += d.vy * dt;
          d.z += d.vz * dt;

          if (d.age >= d.life || (d.y < d.waterY && d.vy < 0)) {
            d.active = false;
            _dummy.position.set(0, -30, 0);
            _dummy.scale.set(0.001, 0.001, 0.001);
            _dummy.updateMatrix();
            splashMeshRef.current.setMatrixAt(i, _dummy.matrix);
          } else {
            stillActive = true;
            const fade = Math.sin((d.age / d.life) * Math.PI) * d.scale;
            _dummy.position.set(d.x, d.y, d.z);
            _dummy.scale.set(fade, fade * 1.45, fade);
            _dummy.updateMatrix();
            splashMeshRef.current.setMatrixAt(i, _dummy.matrix);
          }
        }
        splashMeshRef.current.instanceMatrix.needsUpdate = true;
        splashWasActiveRef.current = stillActive;
      }
    }

    if (rippleGroupRef.current) {
      const meshes = rippleGroupRef.current.children;
      for (let i = 0; i < RIPPLE_POOL_SIZE; i++) {
        const r = sim.ripples[i];
        const mesh = meshes[i] as THREE.Mesh | undefined;
        if (!mesh) continue;
        if (!r.active) {
          mesh.visible = false;
          continue;
        }
        r.age += dt;
        if (r.age < r.delay) {
          mesh.visible = false;
          continue;
        }
        const tNorm = (r.age - r.delay) / r.life;
        if (tNorm >= 1) {
          r.active = false;
          mesh.visible = false;
          continue;
        }
        mesh.visible = true;
        mesh.position.set(r.x, r.y, r.z);
        const radiusScale = (0.14 + Math.pow(tNorm, 0.72) * r.maxScale) * 1.1;
        mesh.scale.set(radiusScale, radiusScale, 1);
        const mat = mesh.material as THREE.MeshBasicMaterial;
        mat.opacity = (1 - tNorm) * (1 - tNorm) * 0.56;
      }
    }
  });

  return (
    <group>
      {/* 1. ARTICULATED 3D WILD BIRDS */}
      {sim.birds.map((b) => {
        const pal = BIRD_SPECIES[b.species];
        const mats = shared.birdMaterials[b.species];
        return (
          <group
            key={`bird-${b.id}`}
            ref={(el) => {
              b.rootRef = el;
            }}
            position={[b.pos.x, b.pos.y, b.pos.z]}
            scale={pal.scale}
          >
            {/* Torso + Species-Distinct Breast Plumage */}
            <group
              ref={(el) => {
                b.torsoRef = el;
              }}
            >
              <mesh geometry={shared.birdGeo.torsoGeo} material={mats.plumageMat} />
              <mesh
                position={[0, -0.008, 0.022]}
                scale={[0.029, 0.024, 0.028]}
                material={mats.breastMat}
              >
                <sphereGeometry args={[1, 10, 8]} />
              </mesh>
            </group>

            {/* Articulated Head + Upper/Lower Mandible Beak + Glossy Eyes */}
            <group
              ref={(el) => {
                b.headRef = el;
              }}
              position={[0, 0.032, 0.044]}
            >
              <mesh geometry={shared.birdGeo.headGeo} material={mats.headMat} />
              <mesh
                geometry={shared.birdGeo.beakUpperGeo}
                material={mats.beakMat}
                position={[0, 0.001, 0.024]}
              />
              <mesh
                geometry={shared.birdGeo.beakLowerGeo}
                material={mats.beakMat}
                position={[0, -0.001, 0.022]}
              />
              <mesh
                ref={(el) => {
                  b.eyeLeftRef = el;
                }}
                geometry={shared.birdGeo.eyeGeo}
                material={mats.eyeMat}
                position={[-0.014, 0.007, 0.009]}
              />
              <mesh
                ref={(el) => {
                  b.eyeRightRef = el;
                }}
                geometry={shared.birdGeo.eyeGeo}
                material={mats.eyeMat}
                position={[0.014, 0.007, 0.009]}
              />
            </group>

            {/* Two-Joint Articulated Right Wing (Inner Shoulder -> Outer Primary Feathers) */}
            <group
              ref={(el) => {
                b.rightWingRef = el;
              }}
              position={[0.022, 0.014, 0.016]}
            >
              <mesh geometry={shared.birdGeo.wingInnerGeo} material={mats.wingMat} />
              <group
                ref={(el) => {
                  b.rightOuterRef = el;
                }}
                position={[0.078, 0, -0.01]}
              >
                <mesh geometry={shared.birdGeo.wingOuterGeo} material={mats.wingMat} />
              </group>
            </group>

            {/* Two-Joint Articulated Left Wing (mirrored cleanly on X) */}
            <group
              ref={(el) => {
                b.leftWingRef = el;
              }}
              position={[-0.022, 0.014, 0.016]}
              scale={[-1, 1, 1]}
            >
              <mesh geometry={shared.birdGeo.wingInnerGeo} material={mats.wingMat} />
              <group
                ref={(el) => {
                  b.leftOuterRef = el;
                }}
                position={[0.078, 0, -0.01]}
              >
                <mesh geometry={shared.birdGeo.wingOuterGeo} material={mats.wingMat} />
              </group>
            </group>

            {/* Articulated Tail Fan */}
            <group
              ref={(el) => {
                b.tailRef = el;
              }}
              position={[0, 0.007, -0.088]}
            >
              <mesh geometry={shared.birdGeo.tailGeo} material={mats.wingMat} />
            </group>

            {/* Slender Tarsus Legs */}
            <mesh
              ref={(el) => {
                b.leftLegRef = el;
              }}
              geometry={shared.birdGeo.legGeo}
              material={mats.legMat}
              position={[-0.013, -0.024, -0.006]}
            />
            <mesh
              ref={(el) => {
                b.rightLegRef = el;
              }}
              geometry={shared.birdGeo.legGeo}
              material={mats.legMat}
              position={[0.013, -0.024, -0.006]}
            />
          </group>
        );
      })}

      {/* 2. SCULPTED 3D BUTTERFLIES */}
      {sim.butterflies.map((bf) => (
        <group
          key={`bfly-${bf.id}`}
          ref={(el) => {
            bf.rootRef = el;
          }}
          position={[bf.pos.x, bf.pos.y, bf.pos.z]}
          scale={bf.scale}
        >
          <mesh geometry={shared.butterflyGeo.bodyGeo} material={shared.butterflyBodyMat} />
          <mesh geometry={shared.butterflyGeo.antennaeGeo} material={shared.butterflyBodyMat} />
          <group
            ref={(el) => {
              bf.rightWingRef = el;
            }}
            position={[0.002, 0.001, 0]}
          >
            <mesh
              geometry={shared.butterflyGeo.rightWingGeo}
              material={shared.butterflyWingMats[bf.species]}
            />
          </group>
          <group
            ref={(el) => {
              bf.leftWingRef = el;
            }}
            position={[-0.002, 0.001, 0]}
          >
            <mesh
              geometry={shared.butterflyGeo.leftWingGeo}
              material={shared.butterflyWingMats[bf.species]}
            />
          </group>
        </group>
      ))}

      {/* 3. UNDERWATER KOI FISH (GPU Spine Undulation + Dynamic Jumping) */}
      {sim.fish.map((f) => (
        <group
          key={`koi-${f.id}`}
          ref={(el) => {
            f.rootRef = el;
          }}
          position={[f.pos.x, f.pos.y, f.pos.z]}
          scale={f.scale}
        >
          <mesh geometry={shared.fishGeo.bodyGeo} material={f.bodyMat} />
          <mesh geometry={shared.fishGeo.caudalFinGeo} material={f.finMat} />
          <mesh geometry={shared.fishGeo.dorsalFinGeo} material={f.finMat} />
          <mesh
            ref={(el) => {
              f.rightPecRef = el;
            }}
            geometry={shared.fishGeo.pectoralFinGeo}
            material={f.finMat}
            position={[0.035, -0.014, 0.115]}
          />
          <mesh
            ref={(el) => {
              f.leftPecRef = el;
            }}
            geometry={shared.fishGeo.pectoralFinGeo}
            material={f.finMat}
            position={[-0.035, -0.014, 0.115]}
            scale={[-1, 1, 1]}
          />
          <mesh geometry={shared.fishGeo.eyeGeo} material={shared.fishEyeMat} position={[0.02, 0.011, 0.185]} />
          <mesh geometry={shared.fishGeo.eyeGeo} material={shared.fishEyeMat} position={[-0.02, 0.011, 0.185]} />
        </group>
      ))}

      {/* 4. POOLED JUMP SPLASH DROPLETS & EXPANDING SURFACE RIPPLE RINGS */}
      <instancedMesh
        ref={splashMeshRef}
        args={[undefined, undefined, SPLASH_POOL_SIZE]}
        frustumCulled={false}
      >
        <icosahedronGeometry args={[0.016, 0]} />
        <meshStandardMaterial
          color="#F0F9FF"
          emissive="#A8DBF7"
          emissiveIntensity={0.48}
          transparent
          opacity={0.82}
          roughness={0.08}
          depthWrite={false}
        />
      </instancedMesh>

      <group ref={rippleGroupRef}>
        {Array.from({ length: RIPPLE_POOL_SIZE }).map((_, idx) => (
          <mesh
            key={`jmp-ring-${idx}`}
            geometry={rippleRingGeo}
            rotation={[-Math.PI / 2, 0, 0]}
            visible={false}
            renderOrder={3}
          >
            <meshBasicMaterial
              color="#E6F6FF"
              transparent
              opacity={0.5}
              depthWrite={false}
              side={THREE.DoubleSide}
            />
          </mesh>
        ))}
      </group>
    </group>
  );
}
