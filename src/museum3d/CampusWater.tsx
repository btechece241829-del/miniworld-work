import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  createGraniteRockPBR,
  createPoolBedPBR,
  createWaterNormalTexture,
} from './campusTextures';
import { ResolvedGraphicsTier } from './graphicsQuality';

interface CampusWaterProps {
  anisotropy?: number;
  qualityTier?: ResolvedGraphicsTier;
  useSimpleWater?: boolean;
  envReady?: boolean;
  onReady?: () => void;
  onReflectionReady?: () => void;
}

/**
 * Generates a tileable streaky white-cyan water-jet & cascade foam texture.
 */
function createWaterStreamTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);
  // Soft luminous base core
  const baseGrad = ctx.createLinearGradient(0, 0, w, 0);
  baseGrad.addColorStop(0, 'rgba(205, 232, 248, 0.14)');
  baseGrad.addColorStop(0.5, 'rgba(235, 247, 255, 0.56)');
  baseGrad.addColorStop(1, 'rgba(205, 232, 248, 0.14)');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Fine aerated bubble streaks
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 85; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const len = 18 + rand() * 54;
    const lw = 1 + rand() * 2.4;
    const alpha = 0.2 + rand() * 0.55;
    const g = ctx.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.35, `rgba(245,252,255,${alpha})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, lw, len);
    if (y + len > h) {
      ctx.fillRect(x, y - h, lw, len);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an organic notched water lily pad BufferGeometry (extruded thin floating leaf).
 */
function createLilyPadGeometry(radius = 0.28): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const notch = 0.34;
  shape.moveTo(0, 0);
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const a = notch * 0.5 + (i / steps) * (Math.PI * 2 - notch);
    const wave = 1 + Math.sin(a * 6) * 0.025;
    shape.lineTo(Math.cos(a) * radius * wave, Math.sin(a) * radius * wave);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.012,
    bevelEnabled: false,
    curveSegments: 16,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Builds a single parabolic water arc TubeGeometry from start to end with apex height.
 */
function buildWaterArcGeometry(
  start: THREE.Vector3,
  end: THREE.Vector3,
  apexY: number,
  radius = 0.022
): THREE.TubeGeometry {
  const mid = new THREE.Vector3(
    (start.x + end.x) * 0.5,
    apexY,
    (start.z + end.z) * 0.5
  );
  const p1 = start.clone().lerp(mid, 0.55);
  p1.y = THREE.MathUtils.lerp(start.y, apexY, 0.72);
  const p2 = mid.clone().lerp(end, 0.55);
  p2.y = THREE.MathUtils.lerp(apexY, end.y, 0.42);
  const curve = new THREE.CatmullRomCurve3([start, p1, mid, p2, end]);
  return new THREE.TubeGeometry(curve, 18, radius, 6, false);
}

/**
 * Builds a rectangular stone coping frame (hollow inside so the pebble bed & underwater lights are visible).
 */
function StoneBasinFrame({
  outerW,
  outerD,
  rimThickness,
  height,
  rockPbr,
  pebblePbr,
  waterY,
  waterMat,
  ledColor = '#FFD99B',
}: {
  outerW: number;
  outerD: number;
  rimThickness: number;
  height: number;
  rockPbr: ReturnType<typeof createGraniteRockPBR>;
  pebblePbr: ReturnType<typeof createPoolBedPBR>;
  waterY: number;
  waterMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;
  ledColor?: string;
}) {
  const innerW = outerW - rimThickness * 2;
  const innerD = outerD - rimThickness * 2;
  return (
    <group>
      {/* North & South coping walls */}
      <mesh position={[0, height * 0.5, -(outerD - rimThickness) * 0.5]} castShadow receiveShadow>
        <boxGeometry args={[outerW, height, rimThickness]} />
        <meshStandardMaterial
          map={rockPbr.map}
          normalMap={rockPbr.normalMap}
          roughnessMap={rockPbr.roughnessMap}
          color="#3A3631"
          roughness={0.62}
          metalness={0.08}
        />
      </mesh>
      <mesh position={[0, height * 0.5, (outerD - rimThickness) * 0.5]} castShadow receiveShadow>
        <boxGeometry args={[outerW, height, rimThickness]} />
        <meshStandardMaterial
          map={rockPbr.map}
          normalMap={rockPbr.normalMap}
          roughnessMap={rockPbr.roughnessMap}
          color="#3A3631"
          roughness={0.62}
          metalness={0.08}
        />
      </mesh>
      {/* West & East coping walls */}
      <mesh position={[-(outerW - rimThickness) * 0.5, height * 0.5, 0]} castShadow receiveShadow>
        <boxGeometry args={[rimThickness, height, innerD]} />
        <meshStandardMaterial
          map={rockPbr.map}
          normalMap={rockPbr.normalMap}
          roughnessMap={rockPbr.roughnessMap}
          color="#3A3631"
          roughness={0.62}
          metalness={0.08}
        />
      </mesh>
      <mesh position={[(outerW - rimThickness) * 0.5, height * 0.5, 0]} castShadow receiveShadow>
        <boxGeometry args={[rimThickness, height, innerD]} />
        <meshStandardMaterial
          map={rockPbr.map}
          normalMap={rockPbr.normalMap}
          roughnessMap={rockPbr.roughnessMap}
          color="#3A3631"
          roughness={0.62}
          metalness={0.08}
        />
      </mesh>

      {/* Brushed champagne architectural inner lip */}
      <mesh position={[0, height + 0.008, -(innerD * 0.5 + 0.02)]}>
        <boxGeometry args={[innerW + 0.06, 0.016, 0.04]} />
        <meshStandardMaterial color="#B58E58" roughness={0.34} metalness={0.86} />
      </mesh>
      <mesh position={[0, height + 0.008, innerD * 0.5 + 0.02]}>
        <boxGeometry args={[innerW + 0.06, 0.016, 0.04]} />
        <meshStandardMaterial color="#B58E58" roughness={0.34} metalness={0.86} />
      </mesh>

      {/* Submerged river-pebble basin bed */}
      <mesh position={[0, 0.09, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[innerW, innerD]} />
        <meshStandardMaterial
          map={pebblePbr.map}
          normalMap={pebblePbr.normalMap}
          roughnessMap={pebblePbr.roughnessMap}
          roughness={0.45}
          metalness={0.05}
        />
      </mesh>

      {/* Recessed warm underwater cove LED rails along North & South interior sills */}
      <mesh position={[0, height * 0.45, -innerD * 0.49]}>
        <boxGeometry args={[innerW * 0.92, 0.024, 0.02]} />
        <meshStandardMaterial color="#FFE2B0" emissive={ledColor} emissiveIntensity={0.72} />
      </mesh>
      <mesh position={[0, height * 0.45, innerD * 0.49]}>
        <boxGeometry args={[innerW * 0.92, 0.024, 0.02]} />
        <meshStandardMaterial color="#FFE2B0" emissive={ledColor} emissiveIntensity={0.72} />
      </mesh>

      {/* Translucent animated reflective water surface (renders after opaque submerged koi) */}
      <mesh position={[0, waterY, 0]} rotation={[-Math.PI / 2, 0, 0]} material={waterMat} renderOrder={2}>
        <planeGeometry args={[innerW, innerD, 16, 16]} />
      </mesh>
    </group>
  );
}

/**
 * Photorealistic outdoor fountains, reflecting pools, and stepped botanical water cascade.
 * Uses ONE shared CubeCamera environmental snapshot + dual-scrolling tangent normal maps
 * + Fresnel translucent water + animated ballistic droplets & concentric splash rings.
 */
export function CampusWater({
  anisotropy = 8,
  qualityTier = 'high',
  useSimpleWater = false,
  envReady = true,
  onReady,
  onReflectionReady,
}: CampusWaterProps) {
  const { gl, scene, camera } = useThree();
  const waterSurfaceGroupRef = useRef<THREE.Group>(null);
  const dropletsRef = useRef<THREE.InstancedMesh>(null);
  const rippleRingsRef = useRef<THREE.Group>(null);
  const mainPlumeRef = useRef<THREE.Mesh>(null);
  const westPlumeRef = useRef<THREE.Mesh>(null);
  const frameCounterRef = useRef(0);
  const capturedOnceRef = useRef(false);
  const onReadyRef = useRef(onReady);
  const onReflectionReadyRef = useRef(onReflectionReady);
  onReadyRef.current = onReady;
  onReflectionReadyRef.current = onReflectionReady;

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      onReadyRef.current?.();
    });
    return () => window.cancelAnimationFrame(raf);
  }, []);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const waterUniforms = useMemo(() => ({ uTime: { value: 0 } }), []);

  // Lock CubeCamera & texture allocation sizes once per session so graphics-tier switching never rebuilds GPU resources
  const sessionWaterRef = useRef({
    anisotropy,
    useSimpleWater:
      useSimpleWater || qualityTier === 'legacy' || qualityTier === 'compatibility',
    useCubeEnv:
      !useSimpleWater &&
      (qualityTier === 'ultra' || qualityTier === 'high' || qualityTier === 'balanced'),
    cubeRes: qualityTier === 'ultra' || qualityTier === 'high' ? 256 : qualityTier === 'balanced' ? 128 : 64,
  });
  const initAnisotropy = sessionWaterRef.current.anisotropy;
  const initSimpleWater = sessionWaterRef.current.useSimpleWater;
  const initUseCubeEnv = sessionWaterRef.current.useCubeEnv;
  const cubeRes = sessionWaterRef.current.cubeRes;

  // Live tier-driven controls (updated in place without rebuilding textures, geometries, or shaders)
  const useCubeEnv =
    initUseCubeEnv &&
    !useSimpleWater &&
    (qualityTier === 'ultra' || qualityTier === 'high' || qualityTier === 'balanced');
  const animateDroplets =
    !initSimpleWater &&
    (qualityTier === 'ultra' || qualityTier === 'high' || qualityTier === 'balanced');

  // Shared single CubeCamera environment reflection target (captures real museum facade, trees & twilight sky)
  const cubeRT = useMemo(
    () =>
      new THREE.WebGLCubeRenderTarget(cubeRes, {
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        colorSpace: THREE.SRGBColorSpace,
      }),
    [cubeRes]
  );
  const cubeCam = useMemo(() => {
    const cam = new THREE.CubeCamera(0.5, 220, cubeRT);
    cam.position.set(0, 2.4, 22.0);
    return cam;
  }, [cubeRT]);

  const assets = useMemo(() => {
    const rockPbr = createGraniteRockPBR(initAnisotropy);
    const pebblePbr = createPoolBedPBR(initAnisotropy);
    const waterNormalA = createWaterNormalTexture(256);
    const waterNormalB = createWaterNormalTexture(256);
    waterNormalB.repeat.set(3.2, 3.2);
    waterNormalA.repeat.set(2.4, 2.4);
    const streamTex = createWaterStreamTexture();
    const cascadeTex = createWaterStreamTexture();
    cascadeTex.repeat.set(2.2, 1.5);
    const lilyPadGeo = createLilyPadGeometry(0.28);

    // Clear serene reflecting water material (softened specular & clearcoat so bright lights never bloom-glare)
    const reflectingWaterMat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial =
      initSimpleWater
        ? new THREE.MeshStandardMaterial({
            color: '#1E465E',
            emissive: '#081B26',
            emissiveIntensity: 0.28,
            roughness: 0.36,
            metalness: 0.06,
            transparent: true,
            depthWrite: false,
            opacity: 0.62,
            normalMap: waterNormalA,
            normalScale: new THREE.Vector2(0.24, 0.24),
          })
        : new THREE.MeshPhysicalMaterial({
            color: '#19384B',
            emissive: '#051118',
            emissiveIntensity: 0.18,
            roughness: 0.32,
            metalness: 0.02,
            clearcoat: 0.18,
            clearcoatRoughness: 0.38,
            reflectivity: 0.36,
            specularIntensity: 0.28,
            transparent: true,
            depthWrite: false,
            opacity: 0.66,
            normalMap: waterNormalA,
            normalScale: new THREE.Vector2(0.26, 0.26),
            envMap: initUseCubeEnv ? cubeRT.texture : null,
            envMapIntensity: initUseCubeEnv ? 0.52 : 0,
          });

    if (!initSimpleWater) {
      reflectingWaterMat.customProgramCacheKey = () => 'galerie-reflecting-water-v4';
      reflectingWaterMat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = waterUniforms.uTime;
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
             uniform float uTime;
             varying vec3 vWaterWorldPos;`
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
             vec4 wPosTmp = modelMatrix * vec4(transformed, 1.0);
             transformed.z += sin(wPosTmp.x * 2.1 + uTime * 1.9) * cos(wPosTmp.z * 2.3 - uTime * 1.5) * 0.005;
             vWaterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
             uniform float uTime;
             varying vec3 vWaterWorldPos;`
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
             vec3 waterViewDir = normalize(cameraPosition - vWaterWorldPos);
             float waterNdotV = clamp(abs(waterViewDir.y), 0.0, 1.0);
             float waterOneMinus = 1.0 - waterNdotV;
             float waterFresnel = waterOneMinus * waterOneMinus;
             diffuseColor.a = mix(0.36, 0.74, waterFresnel);`
          )
          .replace(
            '#include <normal_fragment_maps>',
            `#include <normal_fragment_maps>
             float r1 = sin(vWaterWorldPos.x * 3.8 + vWaterWorldPos.z * 2.7 - uTime * 2.4);
             float r2 = cos(vWaterWorldPos.x * 2.9 - vWaterWorldPos.z * 4.1 + uTime * 2.1);
             normal = normalize(normal + vec3(r1 * 0.026, 0.0, r2 * 0.026));`
          );
      };
    }

    // Balanced rippled fountain & bubbling pool water
    const fountainWaterMat = reflectingWaterMat.clone();
    fountainWaterMat.normalMap = waterNormalB;
    fountainWaterMat.normalScale = new THREE.Vector2(initSimpleWater ? 0.26 : 0.32, initSimpleWater ? 0.26 : 0.32);
    fountainWaterMat.opacity = 0.64;
    fountainWaterMat.depthWrite = false;
    if (!initSimpleWater) {
      fountainWaterMat.envMap = initUseCubeEnv ? cubeRT.texture : null;
      fountainWaterMat.envMapIntensity = initUseCubeEnv ? 0.5 : 0;
      fountainWaterMat.customProgramCacheKey = reflectingWaterMat.customProgramCacheKey;
      fountainWaterMat.onBeforeCompile = reflectingWaterMat.onBeforeCompile;
    }

    // Aerated rushing water stream material
    const streamMat = new THREE.MeshStandardMaterial({
      map: streamTex,
      color: '#DDF2FF',
      emissive: '#7AB8DF',
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.78,
      roughness: 0.14,
      metalness: 0.05,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const cascadeMat = new THREE.MeshStandardMaterial({
      map: cascadeTex,
      color: '#E2F4FF',
      emissive: '#89C5EB',
      emissiveIntensity: 0.4,
      transparent: true,
      opacity: 0.82,
      roughness: 0.16,
      metalness: 0.04,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    // Octagonal honed stone basin profile for Main Entrance Fountain
    const mainBasinPoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(2.06, 0.0),
      new THREE.Vector2(2.06, 0.44),
      new THREE.Vector2(2.14, 0.48),
      new THREE.Vector2(2.14, 0.56),
      new THREE.Vector2(1.86, 0.56),
      new THREE.Vector2(1.82, 0.48),
      new THREE.Vector2(1.82, 0.12),
      new THREE.Vector2(0.0, 0.12),
    ];
    const mainBasinGeo = new THREE.LatheGeometry(mainBasinPoints, 24);
    mainBasinGeo.computeVertexNormals();

    // Central carved pedestal + upper overflow bowl
    const pedestalPoints = [
      new THREE.Vector2(0.0, 0.1),
      new THREE.Vector2(0.46, 0.1),
      new THREE.Vector2(0.42, 0.34),
      new THREE.Vector2(0.24, 0.52),
      new THREE.Vector2(0.22, 1.15),
      new THREE.Vector2(0.44, 1.24),
      new THREE.Vector2(0.92, 1.38),
      new THREE.Vector2(0.94, 1.44),
      new THREE.Vector2(0.84, 1.44),
      new THREE.Vector2(0.78, 1.32),
      new THREE.Vector2(0.22, 1.28),
      new THREE.Vector2(0.16, 1.88),
      new THREE.Vector2(0.32, 1.94),
      new THREE.Vector2(0.11, 2.02),
      new THREE.Vector2(0.04, 2.18),
      new THREE.Vector2(0.0, 2.18),
    ];
    const pedestalGeo = new THREE.LatheGeometry(pedestalPoints, 24);
    pedestalGeo.computeVertexNormals();

    // 12 outer main fountain water arcs + 8 upper crown arcs
    const mainOuterArcs: THREE.TubeGeometry[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const sx = Math.cos(a) * 0.34;
      const sz = Math.sin(a) * 0.34;
      const ex = Math.cos(a) * 1.34;
      const ez = Math.sin(a) * 1.34;
      mainOuterArcs.push(
        buildWaterArcGeometry(
          new THREE.Vector3(sx, 1.32, sz),
          new THREE.Vector3(ex, 0.44, ez),
          1.78,
          0.024
        )
      );
    }
    const mainUpperArcs: THREE.TubeGeometry[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      mainUpperArcs.push(
        buildWaterArcGeometry(
          new THREE.Vector3(Math.cos(a) * 0.14, 1.98, Math.sin(a) * 0.14),
          new THREE.Vector3(Math.cos(a) * 0.66, 1.38, Math.sin(a) * 0.66),
          2.36,
          0.017
        )
      );
    }

    // West Courtyard Fountain circular basin & 6 arcs
    const westBasinPoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(1.62, 0.0),
      new THREE.Vector2(1.65, 0.48),
      new THREE.Vector2(1.42, 0.48),
      new THREE.Vector2(1.38, 0.12),
      new THREE.Vector2(0.0, 0.12),
    ];
    const westBasinGeo = new THREE.LatheGeometry(westBasinPoints, 24);
    westBasinGeo.computeVertexNormals();

    const westArcs: THREE.TubeGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      westArcs.push(
        buildWaterArcGeometry(
          new THREE.Vector3(Math.cos(a) * 0.14, 1.44, Math.sin(a) * 0.14),
          new THREE.Vector3(Math.cos(a) * 1.02, 0.38, Math.sin(a) * 1.02),
          1.84,
          0.018
        )
      );
    }

    // West Garden circular pool basin (r = 2.45m)
    const westPoolPoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(2.44, 0.0),
      new THREE.Vector2(2.46, 0.42),
      new THREE.Vector2(2.16, 0.42),
      new THREE.Vector2(2.12, 0.1),
      new THREE.Vector2(0.0, 0.1),
    ];
    const westPoolGeo = new THREE.LatheGeometry(westPoolPoints, 28);
    westPoolGeo.computeVertexNormals();

    // Precompute deterministic splash droplet trajectories (144 particles around Main Fountain & West Fountain)
    const dropletSeeds = Array.from({ length: 144 }, (_, i) => {
      const isWest = i >= 108;
      const angle = ((i % 36) / 36) * Math.PI * 2 + (i % 5) * 0.11;
      const radius = isWest ? 0.96 + (i % 3) * 0.08 : 1.24 + (i % 4) * 0.12;
      const originX = isWest ? -29.0 : 0.0;
      const originZ = isWest ? 18.5 : 18.6;
      return {
        x: originX + Math.cos(angle) * radius,
        z: originZ + Math.sin(angle) * radius,
        yBase: isWest ? 0.4 : 0.46,
        vx: Math.cos(angle + ((i % 3) - 1) * 0.35) * (0.28 + (i % 5) * 0.08),
        vz: Math.sin(angle + ((i % 3) - 1) * 0.35) * (0.28 + (i % 5) * 0.08),
        vy: 0.72 + (i % 6) * 0.16,
        phase: (i * 0.173) % 1,
        speed: 1.05 + (i % 4) * 0.22,
        scale: 0.7 + (i % 5) * 0.18,
      };
    });

    return {
      rockPbr,
      pebblePbr,
      waterNormalA,
      waterNormalB,
      streamTex,
      cascadeTex,
      lilyPadGeo,
      reflectingWaterMat,
      fountainWaterMat,
      streamMat,
      cascadeMat,
      mainBasinGeo,
      pedestalGeo,
      mainOuterArcs,
      mainUpperArcs,
      westBasinGeo,
      westArcs,
      westPoolGeo,
      dropletSeeds,
    };
  }, [initAnisotropy, cubeRT, initUseCubeEnv, waterUniforms]);

  // Apply graphics-tier reflection & droplet toggles in place (zero shader recompilation or rebuilds)
  useEffect(() => {
    const canReflect = initUseCubeEnv && useCubeEnv;
    assets.reflectingWaterMat.envMapIntensity = canReflect ? 0.52 : 0;
    assets.fountainWaterMat.envMapIntensity = canReflect ? 0.5 : 0;
    if (dropletsRef.current) {
      dropletsRef.current.visible = animateDroplets;
    }
  }, [assets, initUseCubeEnv, useCubeEnv, animateDroplets]);

  useEffect(() => {
    return () => {
      cubeRT.dispose();
      assets.rockPbr.dispose();
      assets.pebblePbr.dispose();
      assets.waterNormalA.dispose();
      assets.waterNormalB.dispose();
      assets.streamTex.dispose();
      assets.cascadeTex.dispose();
      assets.lilyPadGeo.dispose();
      assets.reflectingWaterMat.dispose();
      assets.fountainWaterMat.dispose();
      assets.streamMat.dispose();
      assets.cascadeMat.dispose();
      assets.mainBasinGeo.dispose();
      assets.pedestalGeo.dispose();
      assets.mainOuterArcs.forEach((g) => g.dispose());
      assets.mainUpperArcs.forEach((g) => g.dispose());
      assets.westBasinGeo.dispose();
      assets.westArcs.forEach((g) => g.dispose());
      assets.westPoolGeo.dispose();
    };
  }, [assets, cubeRT]);

  useFrame((state, rawDt) => {
    const dt = Math.min(0.05, rawDt);
    const t = state.clock.elapsedTime;
    waterUniforms.uTime.value = t;

    // Single-shot environment reflection capture once campus geometry & foliage are mounted
    // Disable shadowMap.autoUpdate during the 6-face cubemap pass so Three.js doesn't re-render the shadow map 6 extra times in one frame
    frameCounterRef.current += 1;
    if (!capturedOnceRef.current && !useCubeEnv && frameCounterRef.current >= 2) {
      capturedOnceRef.current = true;
      onReflectionReadyRef.current?.();
    } else if (
      useCubeEnv &&
      !capturedOnceRef.current &&
      frameCounterRef.current >= 6 &&
      (envReady || frameCounterRef.current >= 240)
    ) {
      capturedOnceRef.current = true;
      if (waterSurfaceGroupRef.current) {
        const prevShadowAuto = gl.shadowMap.autoUpdate;
        waterSurfaceGroupRef.current.visible = false;
        gl.shadowMap.autoUpdate = false;
        try {
          cubeCam.update(gl, scene);
        } finally {
          gl.shadowMap.autoUpdate = prevShadowAuto;
          waterSurfaceGroupRef.current.visible = true;
        }
      }
      onReflectionReadyRef.current?.();
    }

    // Pause non-visible outdoor water animation & droplet uploads when camera is deep inside the museum
    const deeplyIndoors = camera.position.z < 5.0 && Math.abs(camera.position.x) < 24;
    if (deeplyIndoors) {
      void dt;
      return;
    }

    // Dual-layer scrolling water ripple normals + rushing fountain/cascade UV textures
    assets.waterNormalA.offset.set((t * 0.022) % 1, (t * 0.016) % 1);
    assets.waterNormalB.offset.set((-t * 0.031) % 1, (t * 0.026) % 1);
    assets.streamTex.offset.set(0, (-t * 1.35) % 1);
    assets.cascadeTex.offset.set(0, (-t * 1.05) % 1);

    // Subtle organic breathing on fountain central plumes
    if (mainPlumeRef.current) {
      const pulse = 1 + Math.sin(t * 7.2) * 0.05 + Math.cos(t * 11.4) * 0.03;
      mainPlumeRef.current.scale.set(1, pulse, 1);
    }
    if (westPlumeRef.current) {
      const pulse = 1 + Math.sin(t * 6.5 + 1.1) * 0.05;
      westPlumeRef.current.scale.set(1, pulse, 1);
    }

    // Update concentric expanding surface splash rings
    if (rippleRingsRef.current) {
      const children = rippleRingsRef.current.children;
      for (let i = 0; i < children.length; i++) {
        const ring = children[i] as THREE.Mesh;
        const phase = (t * 0.85 + i * 0.25) % 1;
        const s = 0.55 + phase * 1.25;
        ring.scale.set(s, s, 1);
        const mat = ring.material as THREE.MeshBasicMaterial;
        mat.opacity = (1 - phase) * 0.42;
      }
    }

    // Ballistic animated splash droplets (skipped on performance/compatibility tiers to save CPU+GPU uploads)
    if (animateDroplets && dropletsRef.current) {
      const seeds = assets.dropletSeeds;
      for (let i = 0; i < seeds.length; i++) {
        const d = seeds[i];
        const cycle = (t * d.speed + d.phase) % 1;
        const age = cycle * 0.52;
        const px = d.x + d.vx * age;
        const pz = d.z + d.vz * age;
        const py = Math.max(d.yBase, d.yBase + d.vy * age - 4.9 * age * age);
        const s = d.scale * Math.sin(cycle * Math.PI);
        dummy.position.set(px, py, pz);
        dummy.scale.set(s, s * 1.25, s);
        dummy.updateMatrix();
        dropletsRef.current.setMatrixAt(i, dummy.matrix);
      }
      dropletsRef.current.instanceMatrix.needsUpdate = true;
    }
    void dt;
  });

  // Lily pad coordinates for South Botanical Reflecting Pool & West Garden Circular Pool
  const southLilyPads: { x: number; z: number; rot: number; scale: number; flower?: string }[] = [
    { x: -6.4, z: 70.6, rot: 0.4, scale: 1.05, flower: '#F6EDE0' },
    { x: -5.9, z: 71.1, rot: 2.1, scale: 0.82 },
    { x: -6.6, z: 71.3, rot: 4.0, scale: 0.72 },
    { x: -2.2, z: 72.4, rot: 1.2, scale: 1.1, flower: '#F2C9CE' },
    { x: -1.7, z: 72.0, rot: 3.3, scale: 0.86 },
    { x: -2.6, z: 72.8, rot: 5.1, scale: 0.68 },
    { x: -4.1, z: 70.2, rot: 2.8, scale: 0.92, flower: '#FAF2E6' },
  ];

  const westPoolLilyPads: { x: number; z: number; rot: number; scale: number; flower?: string }[] = [
    { x: -14.8, z: 57.6, rot: 0.8, scale: 0.95, flower: '#F5ECE0' },
    { x: -15.2, z: 57.1, rot: 2.6, scale: 0.76 },
    { x: -12.6, z: 56.1, rot: 4.2, scale: 0.88, flower: '#F4CBD0' },
  ];

  return (
    <group>
      {/* 1. MAIN ENTRANCE ARCHITECTURAL TIERED FOUNTAIN ([0, 0, 18.6]) */}
      <group position={[0, 0, 18.6]}>
        {/* Honed Stone Octagonal Basin & River-Pebble Bed */}
        <mesh geometry={assets.mainBasinGeo} castShadow receiveShadow>
          <meshStandardMaterial
            map={assets.rockPbr.map}
            normalMap={assets.rockPbr.normalMap}
            roughnessMap={assets.rockPbr.roughnessMap}
            color="#46413B"
            roughness={0.58}
            metalness={0.08}
          />
        </mesh>
        <mesh position={[0, 0.13, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <circleGeometry args={[1.82, 24]} />
          <meshStandardMaterial
            map={assets.pebblePbr.map}
            normalMap={assets.pebblePbr.normalMap}
            roughnessMap={assets.pebblePbr.roughnessMap}
            roughness={0.44}
          />
        </mesh>
        {/* Brushed Bronze Coping Band */}
        <mesh position={[0, 0.562, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[1.86, 2.02, 24]} />
          <meshStandardMaterial color="#BD955E" roughness={0.32} metalness={0.88} />
        </mesh>

        {/* Sculpted Central Pedestal & Catch Bowl */}
        <mesh geometry={assets.pedestalGeo} castShadow receiveShadow>
          <meshStandardMaterial
            map={assets.rockPbr.map}
            normalMap={assets.rockPbr.normalMap}
            color="#585148"
            roughness={0.52}
            metalness={0.14}
          />
        </mesh>
        {/* Antique Bronze Finial Nozzle & Bowl Rim */}
        <mesh position={[0, 1.44, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.88, 0.032, 10, 28]} />
          <meshStandardMaterial color="#C8A068" roughness={0.28} metalness={0.92} />
        </mesh>
        <mesh position={[0, 2.18, 0]}>
          <cylinderGeometry args={[0.045, 0.09, 0.18, 12]} />
          <meshStandardMaterial color="#C8A068" roughness={0.28} metalness={0.92} />
        </mesh>

        {/* Warm Submerged Underwater LED Ring + Submerged Basin Glow (zero water-surface glare) */}
        <mesh position={[0, 0.24, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[1.42, 0.024, 8, 32]} />
          <meshStandardMaterial color="#FFE5B8" emissive="#FFD596" emissiveIntensity={0.85} />
        </mesh>
        <pointLight position={[0, 0.28, 0]} intensity={3.2} distance={7} decay={2} color="#FFE2B5" />

        {/* 12 Lower Parabolic Water Arcs + 8 Upper Crown Arcs */}
        {assets.mainOuterArcs.map((geo, i) => (
          <mesh key={`mo-${i}`} geometry={geo} material={assets.streamMat} />
        ))}
        {assets.mainUpperArcs.map((geo, i) => (
          <mesh key={`mu-${i}`} geometry={geo} material={assets.streamMat} />
        ))}

        {/* Overflowing Veil Waterfall Curtain from Upper Catch-Basin */}
        <mesh position={[0, 0.91, 0]} material={assets.cascadeMat}>
          <cylinderGeometry args={[0.89, 0.96, 0.92, 24, 1, true]} />
        </mesh>

        {/* Central Frothy Vertical Plume */}
        <mesh ref={mainPlumeRef} position={[0, 2.58, 0]} material={assets.streamMat}>
          <cylinderGeometry args={[0.085, 0.028, 0.88, 12]} />
        </mesh>
      </group>

      {/* 2. TWIN ENTRANCE PLAZA ARCHITECTURAL REFLECTING POOLS ([-14.3, 17.5], [14.3, 17.5]) */}
      {[-14.3, 14.3].map((px, i) => (
        <group key={`plaza-pool-${i}`} position={[px, 0, 17.5]}>
          <StoneBasinFrame
            outerW={9.7}
            outerD={8.6}
            rimThickness={0.42}
            height={0.38}
            rockPbr={assets.rockPbr}
            pebblePbr={assets.pebblePbr}
            waterY={0.34}
            waterMat={assets.reflectingWaterMat}
          />
        </group>
      ))}

      {/* 3. SOUTH GARDEN BOTANICAL REFLECTING POOL ([-4.2, 71.5]) + STEPPED CASCADE CHANNEL */}
      <group position={[-4.2, 0, 71.5]}>
        <StoneBasinFrame
          outerW={7.6}
          outerD={4.6}
          rimThickness={0.38}
          height={0.4}
          rockPbr={assets.rockPbr}
          pebblePbr={assets.pebblePbr}
          waterY={0.36}
          waterMat={assets.reflectingWaterMat}
          ledColor="#FFE0A6"
        />
        <pointLight position={[0, 0.24, 0]} intensity={3.6} distance={7.5} decay={2} color="#FFE0B0" />

        {/* Floating Water Lily Pads & Blossoms */}
        {southLilyPads.map((lp, idx) => (
          <group key={idx} position={[lp.x - -4.2, 0.372, lp.z - 71.5]} rotation={[0, lp.rot, 0]} scale={lp.scale}>
            <mesh geometry={assets.lilyPadGeo} receiveShadow>
              <meshStandardMaterial color={idx % 2 === 0 ? '#274E2E' : '#315C34'} roughness={0.58} metalness={0.04} />
            </mesh>
            {lp.flower && (
              <group position={[0.02, 0.02, 0]}>
                <mesh position={[0, 0.022, 0]}>
                  <coneGeometry args={[0.065, 0.06, 7]} />
                  <meshStandardMaterial color={lp.flower} roughness={0.48} />
                </mesh>
                <mesh position={[0, 0.036, 0]}>
                  <sphereGeometry args={[0.025, 8, 6]} />
                  <meshStandardMaterial color="#E6B951" roughness={0.52} />
                </mesh>
              </group>
            )}
          </group>
        ))}
      </group>

      {/* Stepped Granite Water Channel & Cascade feeding South Garden Pool from Rockery [-10.5, 69.5] */}
      <group>
        {[
          { x: -10.4, y: 0.92, z: 69.4, w: 1.55, d: 1.25, rotY: -0.52 },
          { x: -9.4, y: 0.64, z: 70.1, w: 1.45, d: 1.15, rotY: -0.48 },
          { x: -8.5, y: 0.38, z: 70.8, w: 1.38, d: 1.1, rotY: -0.44 },
        ].map((step, idx) => (
          <group key={idx} position={[step.x, 0, step.z]} rotation={[0, step.rotY, 0]}>
            {/* Mossy granite weir terrace */}
            <mesh position={[0, step.y * 0.5, 0]} castShadow receiveShadow>
              <boxGeometry args={[step.w, step.y, step.d]} />
              <meshStandardMaterial
                map={assets.rockPbr.map}
                normalMap={assets.rockPbr.normalMap}
                roughnessMap={assets.rockPbr.roughnessMap}
                color="#4B4842"
                roughness={0.78}
              />
            </mesh>
            {/* Glowing pooled water ledge atop step */}
            <mesh position={[0, step.y + 0.012, 0]} rotation={[-Math.PI / 2, 0, 0]} material={assets.fountainWaterMat}>
              <planeGeometry args={[step.w * 0.82, step.d * 0.82]} />
            </mesh>
            {/* Animated cascading water sheet spilling down to next terrace */}
            <mesh
              position={[step.w * 0.48, step.y - 0.14, 0]}
              rotation={[0, Math.PI / 2, 0.24]}
              material={assets.cascadeMat}
            >
              <planeGeometry args={[step.d * 0.72, 0.34]} />
            </mesh>
          </group>
        ))}
      </group>

      {/* 4. WEST GARDEN CIRCULAR BUBBLING POOL ([-13.8, 0, 56.8]) */}
      <group position={[-13.8, 0, 56.8]}>
        <mesh geometry={assets.westPoolGeo} castShadow receiveShadow>
          <meshStandardMaterial
            map={assets.rockPbr.map}
            normalMap={assets.rockPbr.normalMap}
            roughnessMap={assets.rockPbr.roughnessMap}
            color="#433F3A"
            roughness={0.62}
          />
        </mesh>
        <mesh position={[0, 0.11, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <circleGeometry args={[2.12, 28]} />
          <meshStandardMaterial map={assets.pebblePbr.map} normalMap={assets.pebblePbr.normalMap} roughness={0.46} />
        </mesh>
        {/* Central low bronze bubbler dome */}
        <mesh position={[0, 0.25, 0]}>
          <cylinderGeometry args={[0.16, 0.28, 0.32, 14]} />
          <meshStandardMaterial color="#B9905B" roughness={0.34} metalness={0.86} />
        </mesh>
        <mesh position={[0, 0.56, 0]} material={assets.streamMat}>
          <coneGeometry args={[0.18, 0.34, 12]} />
        </mesh>
        <mesh position={[0, 0.22, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[1.45, 0.022, 8, 28]} />
          <meshStandardMaterial color="#FFF6E5" emissive="#FFD799" emissiveIntensity={1.5} toneMapped={false} />
        </mesh>
        {westPoolLilyPads.map((lp, idx) => (
          <group key={idx} position={[lp.x - -13.8, 0.39, lp.z - 56.8]} rotation={[0, lp.rot, 0]} scale={lp.scale}>
            <mesh geometry={assets.lilyPadGeo}>
              <meshStandardMaterial color="#2A5331" roughness={0.58} />
            </mesh>
            {lp.flower && (
              <mesh position={[0.02, 0.032, 0]}>
                <coneGeometry args={[0.06, 0.055, 7]} />
                <meshStandardMaterial color={lp.flower} roughness={0.48} />
              </mesh>
            )}
          </group>
        ))}
      </group>

      {/* 5. WEST COURTYARD TIERED BASIN FOUNTAIN ([-29.0, 0, 18.5]) */}
      <group position={[-29.0, 0, 18.5]}>
        <mesh geometry={assets.westBasinGeo} castShadow receiveShadow>
          <meshStandardMaterial
            map={assets.rockPbr.map}
            normalMap={assets.rockPbr.normalMap}
            color="#48433D"
            roughness={0.6}
          />
        </mesh>
        <mesh position={[0, 0.13, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[1.38, 24]} />
          <meshStandardMaterial map={assets.pebblePbr.map} normalMap={assets.pebblePbr.normalMap} roughness={0.45} />
        </mesh>
        <mesh position={[0, 0.72, 0]} castShadow>
          <cylinderGeometry args={[0.16, 0.28, 1.28, 14]} />
          <meshStandardMaterial color="#595249" roughness={0.54} />
        </mesh>
        <mesh position={[0, 1.44, 0]} castShadow>
          <cylinderGeometry args={[0.24, 0.08, 0.14, 14]} />
          <meshStandardMaterial color="#C59C64" roughness={0.3} metalness={0.9} />
        </mesh>
        <mesh position={[0, 0.24, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[1.05, 0.022, 8, 24]} />
          <meshStandardMaterial color="#FFF6E5" emissive="#FFD596" emissiveIntensity={1.5} toneMapped={false} />
        </mesh>
        {assets.westArcs.map((geo, i) => (
          <mesh key={i} geometry={geo} material={assets.streamMat} />
        ))}
        <mesh ref={westPlumeRef} position={[0, 1.72, 0]} material={assets.streamMat}>
          <cylinderGeometry args={[0.055, 0.02, 0.56, 10]} />
        </mesh>
      </group>

      {/* 6. EAST COURTYARD STONE REFLECTION TROUGH ([29.2, 0, 18.5]) */}
      <group position={[29.2, 0, 18.5]}>
        <StoneBasinFrame
          outerW={3.1}
          outerD={5.3}
          rimThickness={0.32}
          height={0.38}
          rockPbr={assets.rockPbr}
          pebblePbr={assets.pebblePbr}
          waterY={0.34}
          waterMat={assets.reflectingWaterMat}
        />
        {/* Architectural granite water-wall & 3 gentle bronze scupper spouts along East edge */}
        <mesh position={[1.38, 0.72, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.28, 1.44, 4.6]} />
          <meshStandardMaterial map={assets.rockPbr.map} normalMap={assets.rockPbr.normalMap} color="#3B3732" roughness={0.68} />
        </mesh>
        {[-1.3, 0, 1.3].map((sz, i) => (
          <group key={i} position={[1.18, 0.96, sz]}>
            <mesh>
              <boxGeometry args={[0.24, 0.05, 0.16]} />
              <meshStandardMaterial color="#C49A60" roughness={0.3} metalness={0.9} />
            </mesh>
            <mesh position={[-0.14, -0.32, 0]} rotation={[0, Math.PI / 2, 0.08]} material={assets.cascadeMat}>
              <planeGeometry args={[0.14, 0.62]} />
            </mesh>
          </group>
        ))}
      </group>

      {/* Live Reflective Water Surface Planes (temporarily hidden during one-shot CubeCamera snapshot) */}
      <group ref={waterSurfaceGroupRef}>
        <mesh position={[0, 0.45, 18.6]} rotation={[-Math.PI / 2, 0, 0]} material={assets.fountainWaterMat} renderOrder={2}>
          <circleGeometry args={[1.84, 24]} />
        </mesh>
        <mesh position={[-13.8, 0.37, 56.8]} rotation={[-Math.PI / 2, 0, 0]} material={assets.fountainWaterMat} renderOrder={2}>
          <circleGeometry args={[2.14, 28]} />
        </mesh>
        <mesh position={[-29.0, 0.41, 18.5]} rotation={[-Math.PI / 2, 0, 0]} material={assets.fountainWaterMat} renderOrder={2}>
          <circleGeometry args={[1.4, 24]} />
        </mesh>
      </group>

      {/* Concentric Expanding Surface Ripple Rings on Main Fountain, West Pool & West Fountain */}
      <group ref={rippleRingsRef}>
        {[
          { x: 0, y: 0.456, z: 18.6, r: 1.2 },
          { x: 0, y: 0.456, z: 18.6, r: 0.85 },
          { x: -13.8, y: 0.376, z: 56.8, r: 0.9 },
          { x: -29.0, y: 0.416, z: 18.5, r: 0.88 },
        ].map((rp, idx) => (
          <mesh key={idx} position={[rp.x, rp.y, rp.z]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[rp.r * 0.88, rp.r, 28]} />
            <meshBasicMaterial color="#E2F4FF" transparent opacity={0.35} depthWrite={false} />
          </mesh>
        ))}
      </group>

      {/* Animated Instanced Ballistic Fountain Splash Droplets */}
      <instancedMesh
        ref={dropletsRef}
        args={[undefined, undefined, assets.dropletSeeds.length]}
        frustumCulled={false}
      >
        <icosahedronGeometry args={[0.024, 0]} />
        <meshStandardMaterial
          color="#EBF7FF"
          emissive="#A8D8F5"
          emissiveIntensity={0.45}
          transparent
          opacity={0.78}
          roughness={0.08}
          depthWrite={false}
        />
      </instancedMesh>
    </group>
  );
}
