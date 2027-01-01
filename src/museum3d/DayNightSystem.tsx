import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

export type DayNightMode = 'auto' | 'day' | 'night';

interface DayNightSystemProps {
  mode: DayNightMode;
  sunRef: React.MutableRefObject<THREE.DirectionalLight | null>;
  hemisphereRef: React.MutableRefObject<THREE.HemisphereLight | null>;
  fillRef: React.MutableRefObject<THREE.DirectionalLight | null>;
}

const SKY_VERTEX = `
  varying vec3 vSkyDirection;
  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vSkyDirection = normalize(worldPosition.xyz - cameraPosition);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT = `
  varying vec3 vSkyDirection;
  uniform vec3 topColor;
  uniform vec3 horizonColor;
  uniform vec3 bottomColor;
  uniform vec3 sunDirection;
  uniform vec3 sunColor;
  uniform vec3 moonDirection;
  uniform vec3 moonColor;
  uniform float sunGlow;
  uniform float moonGlow;
  uniform float starIntensity;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec3 direction = normalize(vSkyDirection);
    float elevation = clamp(direction.y * 0.5 + 0.5, 0.0, 1.0);
    float horizonBlend = smoothstep(0.18, 0.58, elevation);
    vec3 sky = mix(bottomColor, horizonColor, horizonBlend);
    sky = mix(sky, topColor, smoothstep(0.52, 1.0, elevation));

    float sunDot = max(dot(direction, normalize(sunDirection)), 0.0);
    sky += sunColor * (pow(sunDot, 7.0) * sunGlow * 0.22 + pow(sunDot, 260.0) * sunGlow * 2.2);

    float moonDot = max(dot(direction, normalize(moonDirection)), 0.0);
    sky += moonColor * (pow(moonDot, 9.0) * moonGlow * 0.14 + pow(moonDot, 420.0) * moonGlow * 2.0);

    vec2 starCell = floor(direction.xz * 180.0 + direction.y * 37.0);
    float stars = step(0.996, hash12(starCell));
    stars *= smoothstep(0.15, 0.7, direction.y) * starIntensity;
    sky += vec3(0.72, 0.82, 1.0) * stars;

    gl_FragColor = vec4(sky, 1.0);
  }
`;

const DAY_TOP = new THREE.Color('#328FD0');
const DAY_HORIZON = new THREE.Color('#80C5EC');
const DAY_BOTTOM = new THREE.Color('#A9D8E5');
const NIGHT_TOP = new THREE.Color('#071226');
const NIGHT_HORIZON = new THREE.Color('#263B60');
const NIGHT_BOTTOM = new THREE.Color('#0D1A31');
const DUSK_HORIZON = new THREE.Color('#E99A73');
const DAY_SUN = new THREE.Color('#FFF0C7');
const NIGHT_SUN = new THREE.Color('#7896C8');
const DAY_HEMISPHERE_GROUND = new THREE.Color('#6B765B');
const NIGHT_HEMISPHERE_GROUND = new THREE.Color('#111A29');
const DAY_FILL = new THREE.Color('#BFD7FF');

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * A lightweight procedural sky and lighting rig. Auto mode follows the local
 * clock and advances one in-world hour every 30 seconds, so a full day is
 * visible during a normal visit. Day/Night modes are useful for demos and
 * screenshots without changing any of the existing campus geometry.
 */
export function DayNightSystem({ mode, sunRef, hemisphereRef, fillRef }: DayNightSystemProps) {
  const { scene } = useThree();
  const startHourRef = useRef<number>(
    (() => {
      const now = new Date();
      return now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
    })()
  );
  const elapsedRef = useRef(0);
  const skyMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        uniforms: {
          topColor: { value: NIGHT_TOP.clone() },
          horizonColor: { value: NIGHT_HORIZON.clone() },
          bottomColor: { value: NIGHT_BOTTOM.clone() },
          sunDirection: { value: new THREE.Vector3(1, 0.18, 0).normalize() },
          sunColor: { value: DAY_SUN.clone() },
          moonDirection: { value: new THREE.Vector3(-1, 0.28, 0).normalize() },
          moonColor: { value: new THREE.Color('#B7D0FF') },
          sunGlow: { value: 0 },
          moonGlow: { value: 1 },
          starIntensity: { value: 0.75 },
        },
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
      }),
    []
  );
  const backgroundColor = useMemo(() => new THREE.Color(), []);
  const topColor = useMemo(() => new THREE.Color(), []);
  const horizonColor = useMemo(() => new THREE.Color(), []);
  const bottomColor = useMemo(() => new THREE.Color(), []);
  const sunColor = useMemo(() => new THREE.Color(), []);
  const groundColor = useMemo(() => new THREE.Color(), []);
  const sunDirection = useMemo(() => new THREE.Vector3(), []);
  const moonDirection = useMemo(() => new THREE.Vector3(), []);
  const geometry = useMemo(() => new THREE.SphereGeometry(600, 32, 20), []);

  useFrame((state, rawDt) => {
    const dt = Math.min(0.1, Math.max(0, rawDt));
    elapsedRef.current += dt;
    const autoHour = (startHourRef.current + elapsedRef.current / 30) % 24;
    const hour = mode === 'day' ? 12 : mode === 'night' ? 0 : autoHour;
    const sunAngle = ((hour - 6) / 12) * Math.PI;
    const sunAltitude = Math.sin(sunAngle);
    const dayAmount = smoothstep(-0.14, 0.18, sunAltitude);
    const twilightAmount = clamp01(1 - Math.abs(sunAltitude) / 0.34) * (1 - dayAmount * 0.72);
    const azimuth = ((hour - 12) / 24) * Math.PI * 2;

    sunDirection.set(Math.cos(azimuth), Math.max(-0.22, sunAltitude), Math.sin(azimuth)).normalize();
    moonDirection.copy(sunDirection).multiplyScalar(-1);

    topColor.copy(NIGHT_TOP).lerp(DAY_TOP, dayAmount);
    horizonColor.copy(NIGHT_HORIZON).lerp(DAY_HORIZON, dayAmount).lerp(DUSK_HORIZON, twilightAmount);
    bottomColor.copy(NIGHT_BOTTOM).lerp(DAY_BOTTOM, dayAmount);
    sunColor.copy(NIGHT_SUN).lerp(DAY_SUN, dayAmount);
    backgroundColor.copy(horizonColor).lerp(topColor, 0.48).lerp(bottomColor, 0.12);
    groundColor.copy(NIGHT_HEMISPHERE_GROUND).lerp(DAY_HEMISPHERE_GROUND, dayAmount);

    skyMaterial.uniforms.topColor.value.copy(topColor);
    skyMaterial.uniforms.horizonColor.value.copy(horizonColor);
    skyMaterial.uniforms.bottomColor.value.copy(bottomColor);
    skyMaterial.uniforms.sunDirection.value.copy(sunDirection);
    skyMaterial.uniforms.moonDirection.value.copy(moonDirection);
    skyMaterial.uniforms.sunColor.value.copy(sunColor);
    skyMaterial.uniforms.sunGlow.value = Math.max(0.08, dayAmount + twilightAmount * 0.5);
    skyMaterial.uniforms.moonGlow.value = 1 - dayAmount;
    skyMaterial.uniforms.starIntensity.value = (1 - dayAmount) * 0.85;

    // Keep the renderer's fallback background in the same palette as the dome.
    // This prevents black gaps during camera turns or while the scene streams.
    scene.background = backgroundColor;

    const sun = sunRef.current;
    if (sun) {
      sun.position.copy(sunDirection).multiplyScalar(44);
      sun.intensity = 0.16 + dayAmount * 1.02 + twilightAmount * 0.18;
      sun.color.copy(sunColor);
    }
    const hemisphere = hemisphereRef.current;
    if (hemisphere) {
      hemisphere.color.copy(topColor);
      hemisphere.groundColor.copy(groundColor);
      hemisphere.intensity = 0.2 + dayAmount * 0.52;
    }
    const fill = fillRef.current;
    if (fill) {
      fill.position.copy(moonDirection).multiplyScalar(30);
      fill.position.y = Math.max(5, fill.position.y);
      fill.intensity = 0.08 + dayAmount * 0.26;
      fill.color.copy(NIGHT_SUN).lerp(DAY_FILL, dayAmount);
    }

    // Keep the clock alive even when the tab is throttled and resumes.
    if (state.clock.elapsedTime > 60 * 60 * 12) elapsedRef.current %= 720;
  });

  return <mesh geometry={geometry} material={skyMaterial} frustumCulled={false} renderOrder={-100} />;
}

