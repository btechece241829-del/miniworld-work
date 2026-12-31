import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { djAudio, INITIAL_DJ_PLAYLIST } from '../lib/djAudio';
import { VisitorAvatarMesh } from './VisitorAvatarMesh';
import { DEFAULT_MALE_APPEARANCE } from '../types/visitor';

const VENUE_POS: [number, number, number] = [26.0, 0, 48.0];

interface FestivalVenueProps {
  currentTrackId: string;
  isPlaying: boolean;
  controllerName: string | null;
  onInteractBooth: () => void;
  maxAnimRange?: number;
}

export function FestivalVenue({
  currentTrackId,
  isPlaying,
  controllerName,
  onInteractBooth,
  maxAnimRange = 75,
}: FestivalVenueProps) {
  const ledsRef = useRef<THREE.Group>(null);
  const lasersRef = useRef<THREE.Group>(null);
  const movingHeadRef = useRef<THREE.Group>(null);
  const djArmRef = useRef<THREE.Group>(null);
  const speakerConeLeftRef = useRef<THREE.Mesh>(null);
  const speakerConeRightRef = useRef<THREE.Mesh>(null);

  const currentTrack = INITIAL_DJ_PLAYLIST.find((t) => t.id === currentTrackId) ?? INITIAL_DJ_PLAYLIST[0];

  useFrame((state, delta) => {
    const cam = state.camera.position;
    if (cam.z < 4.0 && Math.abs(cam.x) < 22) {
      void delta;
      return;
    }
    const dx = cam.x - VENUE_POS[0];
    const dz = cam.z - (VENUE_POS[2] + 6.0);
    if (dx * dx + dz * dz > maxAnimRange * maxAnimRange) {
      void delta;
      return;
    }

    const t = state.clock.elapsedTime;
    const live = isPlaying ? djAudio.getAudioIntensity() : { bass: 0.08, mid: 0.08, treble: 0.08 };
    const bass = live.bass;
    const mid = live.mid;

    // Pulse LED floor colors
    if (ledsRef.current) {
      const children = ledsRef.current.children;
      for (let i = 0; i < children.length; i++) {
        const mesh = children[i] as THREE.Mesh;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat && mat.emissive) {
          const hue = (t * 0.15 + i * 0.05) % 1;
          mat.emissive.setHSL(hue, 0.9, 0.4 + bass * 0.5);
        }
      }
    }

    // Laser sweeps
    if (lasersRef.current) {
      lasersRef.current.rotation.y = Math.sin(t * 1.2) * 0.8;
      lasersRef.current.rotation.z = Math.cos(t * 0.9) * 0.4;
    }

    // Moving head stage lights tracking
    if (movingHeadRef.current) {
      movingHeadRef.current.rotation.y = Math.sin(t * 2.1) * 1.1;
      movingHeadRef.current.rotation.x = Math.cos(t * 1.5) * 0.4 + 0.5;
    }

    // Speaker cone thump on bass
    const coneScale = 1 + bass * 0.18;
    if (speakerConeLeftRef.current) speakerConeLeftRef.current.scale.set(coneScale, coneScale, 1);
    if (speakerConeRightRef.current) speakerConeRightRef.current.scale.set(coneScale, coneScale, 1);

    // DJ scratching / mixing arm movement
    if (djArmRef.current) {
      djArmRef.current.rotation.x = 0.8 + Math.sin(t * 12) * 0.15 * mid;
      djArmRef.current.rotation.z = -0.3 + Math.cos(t * 8) * 0.2;
    }

    void delta;
  });

  return (
    <group position={VENUE_POS}>
      {/* Glossy Black Dance Floor */}
      <mesh position={[0, 0.01, 8.8]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[7.6, 36]} />
        <meshStandardMaterial
          color="#0C0D10"
          roughness={0.08}
          metalness={0.15}
        />
      </mesh>

      {/* Interactive LED Floor Tiles Grid */}
      <group ref={ledsRef} position={[0, 0.015, 8.8]}>
        {Array.from({ length: 16 }).map((_, i) => {
          const angle = (i / 16) * Math.PI * 2;
          const dist = 2.6 + (i % 3) * 1.65;
          const x = Math.cos(angle) * dist;
          const z = Math.sin(angle) * dist;
          return (
            <mesh key={i} position={[x, 0, z]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[1.4, 1.4]} />
              <meshStandardMaterial
                color="#050508"
                emissive="#00E5FF"
                emissiveIntensity={0.8}
                roughness={0.2}
              />
            </mesh>
          );
        })}
      </group>

      {/* Stage Platform */}
      <group position={[0, 0, -1.2]}>
        {/* Main Stage Riser */}
        <mesh position={[0, 0.3, 0]} castShadow receiveShadow>
          <boxGeometry args={[10.8, 0.6, 4.8]} />
          <meshStandardMaterial color="#14161B" roughness={0.35} metalness={0.6} />
        </mesh>
        {/* Brushed Gold Trim */}
        <mesh position={[0, 0.605, 2.38]}>
          <boxGeometry args={[10.8, 0.02, 0.04]} />
          <meshStandardMaterial color="#C8A068" roughness={0.3} metalness={0.9} />
        </mesh>

        {/* Grand Front Stage Steps (aligned to the millimeter with FESTIVAL_STAGE.steps in floorplan.ts) */}
        {[0, 1, 2, 3].map((idx) => {
          const stepH = (idx + 1) * 0.15;
          const stepZ = 3.45 - idx * 0.3;
          return (
            <group key={idx}>
              <mesh position={[0, stepH * 0.5, stepZ]} castShadow receiveShadow>
                <boxGeometry args={[4.6, stepH, 0.3]} />
                <meshStandardMaterial color="#14161B" roughness={0.38} metalness={0.55} />
              </mesh>
              <mesh position={[0, stepH + 0.005, stepZ + 0.145]}>
                <boxGeometry args={[4.6, 0.014, 0.025]} />
                <meshStandardMaterial color="#C8A068" roughness={0.3} metalness={0.9} />
              </mesh>
            </group>
          );
        })}

        {/* Massive LED Display Video Wall Backdrops */}
        <group position={[0, 3.2, -2.1]}>
          <mesh castShadow>
            <boxGeometry args={[9.6, 4.4, 0.3]} />
            <meshStandardMaterial color="#0A0B0E" roughness={0.2} />
          </mesh>
          {/* LED Visual Screen */}
          <mesh position={[0, 0, 0.16]}>
            <planeGeometry args={[9.2, 4.0]} />
            <meshBasicMaterial color="#101828" />
          </mesh>
          <pointLight position={[0, 0, 0.5]} intensity={8} distance={12} color="#00E5FF" />
        </group>

        {/* Overhead Festival Lighting Truss */}
        <group position={[0, 5.8, 0]}>
          <mesh>
            <boxGeometry args={[11.5, 0.4, 0.4]} />
            <meshStandardMaterial color="#22252B" metalness={0.8} roughness={0.2} />
          </mesh>
          {/* Moving Head Lights (non-shadow-casting to eliminate 2 extra full-scene shadow passes/frame) */}
          <group ref={movingHeadRef} position={[-4, -0.3, 0]}>
            <cylinderGeometry args={[0.15, 0.15, 0.3, 12]} />
            <meshStandardMaterial color="#111" metalness={0.9} />
            <spotLight position={[0, -0.2, 0]} intensity={25} distance={20} angle={0.4} color="#FF0055" />
          </group>
          <group position={[4, -0.3, 0]}>
            <cylinderGeometry args={[0.15, 0.15, 0.3, 12]} />
            <meshStandardMaterial color="#111" metalness={0.9} />
            <spotLight position={[0, -0.2, 0]} intensity={25} distance={20} angle={0.4} color="#00FFFF" />
          </group>
        </group>

        {/* Professional Speakers & Subwoofer Stacks */}
        {/* Left Speaker Stack */}
        <group position={[-5.2, 2.2, 0.2]}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[1.4, 3.2, 1.4]} />
            <meshStandardMaterial color="#1A1C22" roughness={0.4} metalness={0.5} />
          </mesh>
          {/* Subwoofer Cone */}
          <mesh ref={speakerConeLeftRef} position={[0, -0.8, 0.72]}>
            <circleGeometry args={[0.5, 20]} />
            <meshStandardMaterial color="#0F1014" roughness={0.8} />
          </mesh>
        </group>
        {/* Right Speaker Stack */}
        <group position={[5.2, 2.2, 0.2]}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[1.4, 3.2, 1.4]} />
            <meshStandardMaterial color="#1A1C22" roughness={0.4} metalness={0.5} />
          </mesh>
          {/* Subwoofer Cone */}
          <mesh ref={speakerConeRightRef} position={[0, -0.8, 0.72]}>
            <circleGeometry args={[0.5, 20]} />
            <meshStandardMaterial color="#0F1014" roughness={0.8} />
          </mesh>
        </group>

        {/* DJ Booth Console (seated flush on top of 0.6m stage riser, facing dance floor +Z) */}
        <group position={[0, 1.15, 0.9]}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[2.8, 1.1, 1.1]} />
            <meshStandardMaterial color="#1B1E26" roughness={0.25} metalness={0.7} />
          </mesh>
          {/* Dual Deck Decks A & B */}
          <mesh position={[-0.7, 0.58, 0]}>
            <boxGeometry args={[0.9, 0.05, 0.7]} />
            <meshStandardMaterial color="#2E333D" metalness={0.8} roughness={0.2} />
          </mesh>
          <mesh position={[0.7, 0.58, 0]}>
            <boxGeometry args={[0.9, 0.05, 0.7]} />
            <meshStandardMaterial color="#2E333D" metalness={0.8} roughness={0.2} />
          </mesh>
          {/* Center Mixer & Crossfader */}
          <mesh position={[0, 0.58, 0]}>
            <boxGeometry args={[0.5, 0.06, 0.65]} />
            <meshStandardMaterial color="#111" metalness={0.9} roughness={0.1} />
          </mesh>

          {/* Interactive Booth Trigger Prompt Area */}
          <mesh position={[0, 0.4, 1.2]} onClick={onInteractBooth}>
            <boxGeometry args={[2.4, 1.4, 1.0]} />
            <meshBasicMaterial transparent opacity={0} />
          </mesh>
        </group>

        {/* Realistic Male DJ Character Behind Booth Facing +Z Crowd */}
        <group position={[0, 0.6, -0.05]} rotation={[0, Math.PI, 0]}>
          <VisitorAvatarMesh
            castShadow={false}
            appearance={{
              gender: 'male',
              presetId: 'm_julian',
              hairId: 'm_textured',
              hairColor: '#1B1613',
              skinId: 'golden_tan',
              outfitId: 'm_navy_suit',
            }}
          />
        </group>
      </group>

      {/* Laser Light Beams */}
      <group ref={lasersRef} position={[0, 4.5, -1.0]}>
        <pointLight intensity={22} distance={15} color="#FF0088" />
      </group>
    </group>
  );
}
