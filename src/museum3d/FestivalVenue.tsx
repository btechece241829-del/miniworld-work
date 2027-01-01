import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { getDJTrack } from '../lib/musicLibrary';
import { djAudio } from '../lib/djAudio';
import { festivalLighting } from '../lib/festivalLighting';
import { FESTIVAL_DJ_LOVESEAT, FESTIVAL_ORIGIN, FESTIVAL_PLAZA, FESTIVAL_WALK } from '../types/festivalLayout';
import { FESTIVAL_DJ_SEAT_SPOTS, type SeatSpot } from './floorplan';

interface FestivalVenueProps {
  currentTrackId: string;
  isPlaying: boolean;
  controllerName: string | null;
  onInteractBooth: () => void;
  onSelectSeatSpot?: (seat: SeatSpot) => void;
  maxAnimRange?: number;
}

function StageScreen({ playing, bpm }: { playing: boolean; bpm: number }) {
  const bars = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const color = useMemo(() => new THREE.Color(), []);
  const initialized = useRef(false);
  useFrame(({ clock }) => {
    if (!bars.current) return;
    const t = playing ? clock.elapsedTime * bpm / 60 : 0;
    const features = djAudio.getAudioFeatures();
    const spectrum = djAudio.getSpectrum();
    for (let i = 0; i < 64; i++) {
      const wave = 0.5 + 0.22 * Math.sin(i * 0.23 - t * 1.6) + 0.17 * Math.cos(i * 0.47 + t * 1.2);
      const height = !playing ? 0.18 : features.active ? 0.16 + Math.pow(spectrum[i], 1.3) * 3.3 : 0.25 + wave * 2.7;
      dummy.position.set(-4.3 + i * 0.137, -1.55 + height / 2, 0.025);
      dummy.scale.set(0.07, height, 0.018);
      dummy.updateMatrix();
      bars.current.setMatrixAt(i, dummy.matrix);
      if (!initialized.current) {
        color.setHSL(0.62 + i / 64 * 0.23, 0.8, 0.65);
        bars.current.setColorAt(i, color);
      }
    }
    bars.current.instanceMatrix.needsUpdate = true;
    if (!initialized.current && bars.current.instanceColor) {
      bars.current.instanceColor.needsUpdate = true;
      initialized.current = true;
    }
  });
  return <group position={[0, 3.2, -1.92]}>
    <mesh><planeGeometry args={[9.2, 4]} /><meshBasicMaterial color="#12152a" /></mesh>
    <instancedMesh ref={bars} args={[undefined, undefined, 64]} frustumCulled={false}>
      <boxGeometry args={[1, 1, 1]} /><meshBasicMaterial color="white" />
    </instancedMesh>
  </group>;
}

const FIXTURE_X = [-4.2, -1.4, 1.4, 4.2];
function StageLights({ playing, bpm, maxAnimRange }: { playing: boolean; bpm: number; maxAnimRange: number }) {
  const rigs = useRef<(THREE.Group | null)[]>([]);
  const spots = useRef<(THREE.SpotLight | null)[]>([]);
  const pools = useRef<(THREE.Mesh | null)[]>([]);
  const targets = useMemo(() => FIXTURE_X.map(() => new THREE.Object3D()), []);
  const direction = useMemo(() => new THREE.Vector3(0, -5.5, 4.2), []);
  const beamRotation = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize().negate()), [direction]);
  const beamCenter = useMemo(() => direction.clone().multiplyScalar(0.5), [direction]);
  const scratch = useMemo(() => new THREE.Vector3(), []);
  const color = useMemo(() => new THREE.Color(), []);
  const beamMaterials = useMemo(() => FIXTURE_X.map(() => new THREE.ShaderMaterial({
    uniforms: { tint: { value: new THREE.Color('#9473ff') }, strength: { value: 0.15 } },
    vertexShader: `varying vec3 n; varying vec3 v; varying vec2 u;
      void main() { u = uv; vec4 p = modelViewMatrix * vec4(position, 1.0);
        n = normalize(normalMatrix * normal); v = normalize(-p.xyz); gl_Position = projectionMatrix * p; }`,
    fragmentShader: `uniform vec3 tint; uniform float strength; varying vec3 n; varying vec3 v; varying vec2 u;
      void main() { float edge = pow(abs(dot(normalize(n), normalize(v))), 1.6);
        float fade = smoothstep(0.0, 0.25, u.y) * (0.55 + 0.45 * u.y);
        gl_FragColor = vec4(tint, strength * edge * fade); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  })), []);
  const poolTexture = useMemo(() => {
    const size = 64, pixels = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const r = Math.hypot((x + 0.5) / size * 2 - 1, (y + 0.5) / size * 2 - 1);
      const i = (y * size + x) * 4;
      pixels[i] = pixels[i + 1] = pixels[i + 2] = 255;
      pixels[i + 3] = Math.round(Math.max(0, 1 - r * r) ** 3 * 255);
    }
    const texture = new THREE.DataTexture(pixels, size, size);
    texture.needsUpdate = true;
    return texture;
  }, []);
  useFrame(({ camera, clock }) => {
    const settings = festivalLighting.get();
    const t = clock.elapsedTime;
    const features = djAudio.getAudioFeatures();
    const phase = t * (bpm / 60) * Math.PI * 2;
    const pulse = playing ? (features.active ? features.beat : Math.pow((Math.cos(phase) + 1) / 2, 5)) : 0;
    const cueAge = (performance.now() - settings.cueStarted) / 1000;
    const cue = settings.cue && cueAge < 4 ? settings.cue : null;
    const enabled = settings.mode !== 'off' || Boolean(cue);
    const reactive = settings.mode === 'sync' && playing;
    const distance = Math.hypot(camera.position.x - FESTIVAL_ORIGIN.x, camera.position.z - FESTIVAL_ORIGIN.z);
    const motion = distance < maxAnimRange ? 1 : 0;
    FIXTURE_X.forEach((x, i) => {
      const rig = rigs.current[i], spot = spots.current[i], pool = pools.current[i];
      if (!rig || !spot) return;
      const sweep = cue === 'sweep' ? 1.7 : 1;
      rig.rotation.y = motion * Math.sin(t * (reactive ? 0.8 : 0.32) + i * 1.7) * 0.58 * sweep;
      rig.rotation.x = motion * Math.cos(t * 0.63 + i) * 0.12;
      const hue = (0.64 + i * 0.075 + Math.sin(t * 0.22) * 0.035 + (cue === 'color' ? cueAge * 0.22 : 0)) % 1;
      color.setHSL(hue, 0.82, 0.58);
      spot.color.copy(color);
      const strength = enabled ? settings.intensity * (reactive ? 0.55 + pulse * 0.85 + features.mid * 0.25 : 0.55) * (cue === 'swell' ? 1.5 : 1) : 0;
      spot.intensity = 145 * strength;
      beamMaterials[i].uniforms.tint.value.copy(color);
      beamMaterials[i].uniforms.strength.value = 0.23 * strength;
      if (pool) {
        scratch.copy(direction).applyQuaternion(rig.quaternion);
        pool.position.set(x + scratch.x, 0.055, scratch.z);
        const material = pool.material as THREE.MeshBasicMaterial;
        material.color.copy(color);
        material.opacity = 0.6 * strength;
        pool.scale.set(1.2 + pulse * 0.15, 1.5, 1);
      }
    });
  });
  return <group>
    {FIXTURE_X.map((x, i) => <group key={x}>
      <group ref={el => { rigs.current[i] = el; }} position={[x, 5.55, 0]}>
        <primitive object={targets[i]} position={direction} />
        <mesh><cylinderGeometry args={[0.16, 0.22, 0.35, 12]} /><meshStandardMaterial color="#242631" metalness={0.6} /></mesh>
        <spotLight ref={el => { spots.current[i] = el; }} target={targets[i]} color="#9b78ff" intensity={100} distance={22} angle={0.24} penumbra={0.6} />
        <mesh position={beamCenter} quaternion={beamRotation} material={beamMaterials[i]} frustumCulled={false}>
          <cylinderGeometry args={[0.035, 1.5, direction.length(), 24, 1, true]} />
        </mesh>
      </group>
      <mesh ref={el => { pools.current[i] = el; }} position={[x, 0.055, 4.2]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[2.8, 2.8]} /><meshBasicMaterial map={poolTexture} color="#9b78ff" transparent blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
    </group>)}
  </group>;
}

export function FestivalVenue({
  currentTrackId,
  isPlaying,
  onInteractBooth,
  onSelectSeatSpot,
  maxAnimRange = 75,
}: FestivalVenueProps) {
  const track = getDJTrack(currentTrackId);
  const width = FESTIVAL_PLAZA.maxX - FESTIVAL_PLAZA.minX;
  const depth = FESTIVAL_PLAZA.maxZ - FESTIVAL_PLAZA.minZ;

  return <group position={[FESTIVAL_ORIGIN.x, 0, FESTIVAL_ORIGIN.z]}>
    {/* A low, flush plaza stays entirely outside the roadway. */}
    <mesh position={[0, -0.012, (FESTIVAL_PLAZA.minZ + FESTIVAL_PLAZA.maxZ) / 2 - FESTIVAL_ORIGIN.z]} receiveShadow>
      <boxGeometry args={[width, 0.04, depth]} />
      <meshStandardMaterial color="#292632" roughness={0.72} metalness={0.12} />
    </mesh>
    <mesh position={[
      (FESTIVAL_WALK.minX + FESTIVAL_WALK.maxX) / 2 - FESTIVAL_ORIGIN.x, -0.012,
      (FESTIVAL_WALK.minZ + FESTIVAL_WALK.maxZ) / 2 - FESTIVAL_ORIGIN.z,
    ]} receiveShadow>
      <boxGeometry args={[FESTIVAL_WALK.maxX - FESTIVAL_WALK.minX, 0.04, FESTIVAL_WALK.maxZ - FESTIVAL_WALK.minZ]} />
      <meshStandardMaterial color="#383540" roughness={0.78} />
    </mesh>
    <mesh position={[0, 0.02, 8.8]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <circleGeometry args={[7.6, 64]} /><meshStandardMaterial color="#25232d" roughness={0.65} metalness={0.18} />
    </mesh>
    <mesh position={[0, 0.024, 8.8]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[7.48, 7.53, 96]} /><meshStandardMaterial color="#4b4358" roughness={0.6} />
    </mesh>
    <group position={[0, 0, -1.2]}>
      <mesh position={[0, 0.3, 0]} castShadow receiveShadow>
        <boxGeometry args={[10.8, 0.6, 4.8]} /><meshStandardMaterial color="#171820" roughness={0.4} metalness={0.5} />
      </mesh>
      <mesh position={[0, 0.605, 2.38]}>
        <boxGeometry args={[10.8, 0.02, 0.04]} /><meshStandardMaterial color="#b39a73" metalness={0.65} roughness={0.3} />
      </mesh>
      {[0, 1, 2, 3].map(i => <mesh key={i} position={[0, (i + 1) * 0.075, 3.45 - i * 0.3]} receiveShadow>
        <boxGeometry args={[4.6, (i + 1) * 0.15, 0.3]} /><meshStandardMaterial color="#202028" roughness={0.5} />
      </mesh>)}
      {/* Screen faces the dance floor. Its display sits in front of the housing. */}
      <mesh position={[0, 3.2, -2.1]} castShadow>
        <boxGeometry args={[9.6, 4.4, 0.3]} /><meshStandardMaterial color="#10111a" metalness={0.45} roughness={0.3} />
      </mesh>
      <StageScreen playing={isPlaying} bpm={track?.bpm ?? 124} />
      <mesh position={[0, 5.8, 0]}>
        <boxGeometry args={[11.5, 0.28, 0.32]} /><meshStandardMaterial color="#262833" metalness={0.75} roughness={0.3} />
      </mesh>
      {/* Uprights support the lighting bar behind the speaker stacks. */}
      {[-5.25, 5.25].map(x => <mesh key={x} position={[x, 3.15, -1]}>
        <boxGeometry args={[0.16, 5.1, 0.16]} /><meshStandardMaterial color="#30313b" metalness={0.7} roughness={0.4} />
      </mesh>)}
      <pointLight position={[0, 4, 2]} color="#c3b6ff" intensity={isPlaying ? 32 : 22} distance={12} />
      <StageLights playing={isPlaying} bpm={track?.bpm ?? 124} maxAnimRange={maxAnimRange} />
      {[-5.2, 5.2].map(x => <group key={x} position={[x, 2.2, 0.2]}>
        <mesh castShadow><boxGeometry args={[1.4, 3.2, 1.4]} /><meshStandardMaterial color="#1a1c22" roughness={0.5} metalness={0.3} /></mesh>
        {[-0.8, 0.35].map(y => <mesh key={y} position={[0, y, 0.705]}>
          <circleGeometry args={[0.48, 24]} /><meshStandardMaterial color="#090a10" roughness={0.8} />
        </mesh>)}
      </group>)}
      <group position={[0, 1.15, 0.9]} onClick={e => { e.stopPropagation(); onInteractBooth(); }}>
        <mesh castShadow receiveShadow><boxGeometry args={[2.8, 1.1, 1.1]} /><meshStandardMaterial color="#1b1e26" metalness={0.55} roughness={0.3} /></mesh>
        {[-0.7, 0.7].map(x => <group key={x} position={[x, 0.59, 0]}>
          <mesh><boxGeometry args={[0.9, 0.05, 0.7]} /><meshStandardMaterial color="#30313b" /></mesh>
          <mesh position={[0, 0.035, 0]}><cylinderGeometry args={[0.26, 0.26, 0.025, 32]} /><meshStandardMaterial color="#171720" metalness={0.7} /></mesh>
          <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}><torusGeometry args={[0.21, 0.009, 6, 32]} /><meshStandardMaterial color="#9b70ff" emissive="#7843ff" emissiveIntensity={1.2} /></mesh>
        </group>)}
        <mesh position={[0, 0.33, 0.56]}><boxGeometry args={[2.45, 0.035, 0.025]} />
          <meshStandardMaterial color="#a989e6" emissive="#6942b5" emissiveIntensity={0.8} />
        </mesh>
        {[-0.16, 0, 0.16].map(x => <mesh key={x} position={[x, 0.65, -0.16]}>
          <cylinderGeometry args={[0.025, 0.03, 0.06, 10]} /><meshStandardMaterial color="#777783" metalness={0.6} />
        </mesh>)}
        <mesh position={[0, 0.59, 0]}><boxGeometry args={[0.5, 0.06, 0.65]} /><meshStandardMaterial color="#111117" /></mesh>
      </group>
    </group>
    <group
      name="djCoupleLoveseat"
      position={[
        FESTIVAL_DJ_LOVESEAT.x - FESTIVAL_ORIGIN.x,
        0,
        FESTIVAL_DJ_LOVESEAT.z - FESTIVAL_ORIGIN.z,
      ]}
    >
      {([
        [-0.98, -0.34],
        [0.98, -0.34],
        [-0.98, 0.34],
        [0.98, 0.34],
      ] as const).map(([x, z]) => (
        <mesh key={`${x}-${z}`} position={[x, 0.2, z]} castShadow>
          <boxGeometry args={[0.055, 0.4, 0.055]} />
          <meshStandardMaterial color="#262631" metalness={0.78} roughness={0.28} />
        </mesh>
      ))}
      <mesh position={[0, 0.36, 0]} castShadow>
        <boxGeometry args={[2.22, 0.08, 0.92]} />
        <meshStandardMaterial color="#30263f" metalness={0.48} roughness={0.32} />
      </mesh>
      <mesh position={[0, 0.82, 0.34]} rotation={[0.1, 0, 0]} castShadow>
        <boxGeometry args={[2.2, 0.68, 0.18]} />
        <meshPhysicalMaterial color="#302044" roughness={0.5} metalness={0.08} clearcoat={0.28} clearcoatRoughness={0.46} />
      </mesh>
      {FESTIVAL_DJ_SEAT_SPOTS.map((seat) => (
        <group key={seat.id} position={[seat.seatPos[0] - FESTIVAL_DJ_LOVESEAT.x, 0, 0]}>
          <mesh
            position={[0, 0.435, -0.015]}
            castShadow
            onClick={(event) => {
              event.stopPropagation();
              onSelectSeatSpot?.(seat);
            }}
          >
            <boxGeometry args={[0.98, 0.16, 0.78]} />
            <meshPhysicalMaterial color="#4b326c" roughness={0.46} metalness={0.06} clearcoat={0.34} clearcoatRoughness={0.38} />
          </mesh>
          <mesh position={[0, 0.82, 0.225]} rotation={[0.1, 0, 0]} castShadow>
            <boxGeometry args={[0.98, 0.52, 0.1]} />
            <meshPhysicalMaterial color="#49315f" roughness={0.5} metalness={0.04} clearcoat={0.28} clearcoatRoughness={0.42} />
          </mesh>
        </group>
      ))}
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[side * 1.08, 0.65, 0.02]} castShadow>
            <boxGeometry args={[0.16, 0.16, 0.72]} />
            <meshPhysicalMaterial color="#38294b" roughness={0.48} clearcoat={0.28} />
          </mesh>
          <mesh position={[side * 1.08, 0.48, 0.02]}>
            <boxGeometry args={[0.045, 0.3, 0.05]} />
            <meshStandardMaterial color="#c6a45c" metalness={0.78} roughness={0.24} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.425, -0.466]}>
        <boxGeometry args={[1.72, 0.028, 0.02]} />
        <meshStandardMaterial color="#d1b46c" metalness={0.78} roughness={0.22} />
      </mesh>
    </group>
  </group>;
}
