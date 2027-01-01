import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

export type DayNightMode = 'auto' | 'day' | 'night';

interface DayNightSystemProps {
  mode: DayNightMode;
  getServerNowMs: () => number;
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
    sky += vec3(0.72, 0.76, 0.82) * stars;

    gl_FragColor = vec4(sky, 1.0);
  }
`;

const DAY_TOP = new THREE.Color('#328FD0');
const DAY_HORIZON = new THREE.Color('#80C5EC');
const DAY_BOTTOM = new THREE.Color('#A9D8E5');
// Real night is charcoal/near-black; moonlight and campus lamps provide the
// cool and warm accents instead of painting the entire sky blue.
const NIGHT_TOP = new THREE.Color('#020306');
const NIGHT_HORIZON = new THREE.Color('#0B0E14');
const NIGHT_BOTTOM = new THREE.Color('#05070B');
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
 * A lightweight procedural sky and lighting rig. Auto mode follows the
 * server-synchronized clock and advances one in-world hour every five minutes,
 * so every connected visitor sees the same phase of the day. Day/Night modes
 * are useful for demos and screenshots without changing campus geometry.
 */
export function DayNightSystem({ mode, getServerNowMs, sunRef, hemisphereRef, fillRef }: DayNightSystemProps) {
  const { scene } = useThree();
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
  const sunDiscRef = useRef<THREE.Mesh>(null);
  const moonDiscRef = useRef<THREE.Mesh>(null);

  useFrame(() => {
    const autoHour = ((getServerNowMs() / 300000) % 24 + 24) % 24;
    const hour = mode === 'day' ? 12 : mode === 'night' ? 0 : autoHour;
    const sunAngle = ((hour - 6) / 12) * Math.PI;
    const sunAltitude = Math.sin(sunAngle);
    const dayAmount = smoothstep(-0.08, 0.12, sunAltitude);
    // Explicit Day/Night modes stay clean and stable. Auto mode has only a
    // restrained lighting transition instead of an orange/purple sky wash.
    const twilightAmount = mode === 'auto'
      ? clamp01(1 - Math.abs(sunAltitude) / 0.22) * 0.18
      : 0;
    const azimuth = ((hour - 12) / 24) * Math.PI * 2;

    sunDirection.set(Math.cos(azimuth), Math.max(-0.22, sunAltitude), Math.sin(azimuth)).normalize();
    moonDirection.copy(sunDirection).multiplyScalar(-1);

    topColor.copy(NIGHT_TOP).lerp(DAY_TOP, dayAmount);
    horizonColor.copy(NIGHT_HORIZON).lerp(DAY_HORIZON, dayAmount);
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

    if (sunDiscRef.current) {
      sunDiscRef.current.position.copy(sunDirection).multiplyScalar(250);
      sunDiscRef.current.visible = dayAmount > 0.08;
      const sunMat = sunDiscRef.current.material as THREE.MeshBasicMaterial;
      sunMat.opacity = THREE.MathUtils.clamp(dayAmount * 1.4, 0, 1);
    }
    if (moonDiscRef.current) {
      moonDiscRef.current.position.copy(moonDirection).multiplyScalar(235);
      moonDiscRef.current.visible = dayAmount < 0.92;
      const moonMat = moonDiscRef.current.material as THREE.MeshBasicMaterial;
      moonMat.opacity = THREE.MathUtils.clamp((1 - dayAmount) * 1.5, 0, 1);
    }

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

  });

  return (
    <group>
      <mesh geometry={geometry} material={skyMaterial} frustumCulled={false} renderOrder={-100} />
      <mesh ref={sunDiscRef} renderOrder={-90}>
        <sphereGeometry args={[5.6, 20, 12]} />
        <meshBasicMaterial color="#FFF0B5" transparent opacity={0} depthTest={false} depthWrite={false} />
      </mesh>
      <mesh ref={moonDiscRef} renderOrder={-90}>
        <sphereGeometry args={[4.2, 20, 12]} />
        <meshBasicMaterial color="#DCEAFF" transparent opacity={0} depthTest={false} depthWrite={false} />
      </mesh>
    </group>
  );
}

