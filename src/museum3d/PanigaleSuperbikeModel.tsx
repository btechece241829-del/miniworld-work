import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export interface SuperbikeMotion {
  steering: MutableRefObject<number>;
  wheelRotation: MutableRefObject<number>;
  headlightsOn: MutableRefObject<boolean>;
  brakeOn: MutableRefObject<boolean>;
  engineOn: MutableRefObject<boolean>;
}

function makeTexture(draw: (ctx: CanvasRenderingContext2D, size: number) => void, colorMap: boolean) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to create superbike texture canvas.');
  draw(context, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = colorMap ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function createTextures() {
  const carbon = makeTexture((ctx, size) => {
    ctx.fillStyle = '#111419';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 16) {
      for (let x = 0; x < size; x += 16) {
        const offset = (y / 16) % 2 ? 8 : 0;
        ctx.fillStyle = ((x / 16 + y / 16) % 2) ? '#22272d' : '#171b20';
        ctx.fillRect(x + offset, y, 8, 8);
        ctx.fillStyle = '#090c10';
        ctx.fillRect(x + offset + 8, y + 8, 8, 8);
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(x + offset + 2, y + 2, 5, 1);
      }
    }
  }, true);
  const carbonRoughness = makeTexture((ctx, size) => {
    ctx.fillStyle = '#bdbdbd';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 16) {
      for (let x = 0; x < size; x += 16) {
        ctx.fillStyle = ((x / 16 + y / 16) % 2) ? '#d5d5d5' : '#a9a9a9';
        ctx.fillRect(x, y, 8, 8);
      }
    }
  }, false);
  const rubber = makeTexture((ctx, size) => {
    ctx.fillStyle = '#17191c';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#292c30';
    ctx.lineWidth = 5;
    for (let i = -size; i < size * 2; i += 28) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + size, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i + size, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
    }
  }, true);
  const rubberRoughness = makeTexture((ctx, size) => {
    ctx.fillStyle = '#e2e2e2';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#c9c9c9';
    ctx.lineWidth = 5;
    for (let i = -size; i < size * 2; i += 28) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + size, size);
      ctx.stroke();
    }
  }, false);
  return { carbon, carbonRoughness, rubber, rubberRoughness };
}

function SpokeInstances() {
  const spokes = useMemo(() => {
    const geometry = new THREE.BoxGeometry(0.22, 0.014, 0.012);
    const material = new THREE.MeshStandardMaterial({ color: '#b3bdc8', roughness: 0.24, metalness: 0.88 });
    const mesh = new THREE.InstancedMesh(geometry, material, 10);
    const transform = new THREE.Object3D();
    for (let index = 0; index < 10; index += 1) {
      const angle = (index / 10) * Math.PI * 2;
      transform.position.set(Math.cos(angle) * 0.13, Math.sin(angle) * 0.13, 0);
      transform.rotation.set(0, 0, angle);
      transform.updateMatrix();
      mesh.setMatrixAt(index, transform.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }, []);

  useEffect(() => () => {
    spokes.geometry.dispose();
    spokes.material.dispose();
  }, [spokes]);

  return <primitive object={spokes} />;
}

function Wheel({ rubber, roughness, rear = false }: { rubber: THREE.Texture; roughness: THREE.Texture; rear?: boolean }) {
  return (
    <group rotation={[0, Math.PI / 2, 0]}>
      <mesh castShadow receiveShadow>
        <torusGeometry args={[0.34, 0.072, 18, 48]} />
        <meshStandardMaterial map={rubber} roughnessMap={roughness} color="#777a7e" roughness={0.88} metalness={0.02} />
      </mesh>
      <mesh>
        <torusGeometry args={[0.265, 0.018, 10, 40]} />
        <meshStandardMaterial color="#68727e" roughness={0.2} metalness={0.94} />
      </mesh>
      <mesh>
        <torusGeometry args={[0.205, 0.012, 8, 36]} />
        <meshStandardMaterial color="#c0c8d0" roughness={0.18} metalness={0.96} />
      </mesh>
      <SpokeInstances />
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.074, 0.074, 0.022, 24]} />
        <meshStandardMaterial color="#7b8794" roughness={0.2} metalness={0.94} />
      </mesh>
      {rear && (
        <mesh position={[0, 0, 0.18]}>
          <torusGeometry args={[0.13, 0.012, 8, 32]} />
          <meshStandardMaterial color="#20252b" roughness={0.4} metalness={0.78} />
        </mesh>
      )}
    </group>
  );
}

const fairingShape = new THREE.Shape();
fairingShape.moveTo(0, 0.12);
fairingShape.quadraticCurveTo(0.16, 0.21, 0.36, 0.18);
fairingShape.quadraticCurveTo(0.68, 0.1, 0.92, -0.08);
fairingShape.lineTo(0.82, -0.18);
fairingShape.quadraticCurveTo(0.58, -0.14, 0.36, -0.08);
fairingShape.quadraticCurveTo(0.15, -0.09, 0, 0.12);

const chainCurve = new THREE.CatmullRomCurve3([
  new THREE.Vector3(0.18, 0.54, -0.3),
  new THREE.Vector3(0.18, 0.55, 0.58),
  new THREE.Vector3(0.18, 0.51, 0.84),
  new THREE.Vector3(0.18, 0.36, 0.94),
  new THREE.Vector3(0.18, 0.28, 0.78),
  new THREE.Vector3(0.18, 0.29, -0.25),
  new THREE.Vector3(0.18, 0.39, -0.39),
  new THREE.Vector3(0.18, 0.51, -0.34),
], true);

const headerCurves = [-0.15, -0.05, 0.05, 0.15].map((x) =>
  new THREE.CatmullRomCurve3([
    new THREE.Vector3(x, 0.47, -0.3),
    new THREE.Vector3(x * 0.82, 0.32, -0.08),
    new THREE.Vector3(0.13, 0.3, 0.14 + Math.abs(x) * 0.25),
    new THREE.Vector3(0.26, 0.36, 0.46),
  ])
);

const shockCoil = new THREE.CatmullRomCurve3(
  Array.from({ length: 57 }, (_, index) => {
    const t = index / 56;
    const angle = t * Math.PI * 2 * 7;
    return new THREE.Vector3(0.23 + Math.cos(angle) * 0.045, 0.43 + t * 0.3, 0.34 + Math.sin(angle) * 0.045);
  })
);

export function PanigaleSuperbikeModel({ motion }: { motion: SuperbikeMotion }) {
  const textures = useMemo(createTextures, []);
  const frontSteerRef = useRef<THREE.Group>(null);
  const frontWheelRef = useRef<THREE.Group>(null);
  const rearWheelRef = useRef<THREE.Group>(null);
  const steeringControlsRef = useRef<THREE.Group>(null);
  const headlightMaterialRefs = [useRef<THREE.MeshStandardMaterial>(null), useRef<THREE.MeshStandardMaterial>(null)];
  const brakeMaterialRef = useRef<THREE.MeshStandardMaterial>(null);
  const spotlightRef = useRef<THREE.SpotLight>(null);
  const spotlightTargetRef = useRef<THREE.Group>(null);
  const crankRef = useRef<THREE.Mesh>(null);

  useEffect(() => {
    if (spotlightRef.current && spotlightTargetRef.current) spotlightRef.current.target = spotlightTargetRef.current;
    return () => {
      textures.carbon.dispose();
      textures.carbonRoughness.dispose();
      textures.rubber.dispose();
      textures.rubberRoughness.dispose();
    };
  }, [textures]);

  useFrame((_, dt) => {
    if (frontSteerRef.current) frontSteerRef.current.rotation.y = motion.steering.current;
    if (steeringControlsRef.current) steeringControlsRef.current.rotation.y = motion.steering.current;
    if (frontWheelRef.current) frontWheelRef.current.rotation.x = motion.wheelRotation.current;
    if (rearWheelRef.current) rearWheelRef.current.rotation.x = motion.wheelRotation.current;
    if (spotlightRef.current) spotlightRef.current.intensity = motion.headlightsOn.current && motion.engineOn.current ? 26 : 0;
    for (const material of headlightMaterialRefs) {
      if (material.current) material.current.emissiveIntensity = motion.headlightsOn.current ? motion.engineOn.current ? 2 : 0.75 : 0.02;
    }
    if (brakeMaterialRef.current) brakeMaterialRef.current.emissiveIntensity = motion.brakeOn.current ? 4.5 : motion.engineOn.current ? 1.3 : 0.25;
    if (crankRef.current && motion.engineOn.current) crankRef.current.rotation.z += dt * 12;
  });

  const paint = '#c80727';
  return (
    <group>
      <group ref={frontSteerRef} position={[0, 0, -0.88]}>
        {[-0.13, 0.13].map((x) => (
          <group key={x}>
            <mesh position={[x, 0.69, 0.14]} rotation={[0.14, 0, 0]} castShadow>
              <cylinderGeometry args={[0.038, 0.038, 0.72, 20]} />
              <meshStandardMaterial color="#d0d7df" roughness={0.12} metalness={0.96} />
            </mesh>
            <mesh position={[x, 0.92, 0.1]} rotation={[0.14, 0, 0]}>
              <cylinderGeometry args={[0.052, 0.052, 0.12, 20]} />
              <meshStandardMaterial color="#262d35" roughness={0.19} metalness={0.88} />
            </mesh>
          </group>
        ))}
        <group ref={frontWheelRef}>
          <group position={[0, 0.36, 0]}>
            <Wheel rubber={textures.rubber} roughness={textures.rubberRoughness} />
          </group>
          {[-0.1, 0.1].map((x) => (
            <mesh key={x} position={[x, 0.36, 0]} rotation={[0, Math.PI / 2, 0]}>
              <torusGeometry args={[0.29, 0.02, 10, 48]} />
              <meshStandardMaterial color="#dfe6ed" metalness={0.98} roughness={0.18} />
            </mesh>
          ))}
        </group>
        <mesh position={[0.19, 0.51, 0]} rotation={[0.12, 0, -0.12]} castShadow>
          <boxGeometry args={[0.105, 0.18, 0.13]} />
          <meshStandardMaterial color="#cf1233" metalness={0.55} roughness={0.22} />
        </mesh>
      </group>

      <group ref={rearWheelRef} position={[0, 0.36, 0.82]}>
        <Wheel rear rubber={textures.rubber} roughness={textures.rubberRoughness} />
        <mesh position={[-0.1, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[0.2, 0.018, 10, 40]} />
          <meshStandardMaterial color="#b4bec8" metalness={0.96} roughness={0.18} />
        </mesh>
      </group>
      <mesh position={[-0.2, 0.47, 0.82]} castShadow>
        <boxGeometry args={[0.09, 0.15, 0.12]} />
        <meshStandardMaterial color="#cf1233" metalness={0.55} roughness={0.22} />
      </mesh>

      <mesh position={[0, 0.61, -0.02]} castShadow>
        <boxGeometry args={[0.34, 0.28, 1.18]} />
        <meshStandardMaterial color="#171b22" metalness={0.82} roughness={0.24} />
      </mesh>
      <mesh position={[0, 0.48, -0.02]} castShadow>
        <boxGeometry args={[0.48, 0.43, 0.48]} />
        <meshStandardMaterial color="#2a3038" metalness={0.88} roughness={0.24} />
      </mesh>
      <mesh ref={crankRef} position={[0, 0.58, -0.28]} castShadow>
        <cylinderGeometry args={[0.19, 0.19, 0.07, 32]} />
        <meshStandardMaterial color="#656f7b" metalness={0.92} roughness={0.18} />
      </mesh>
      {[-0.17, -0.055, 0.055, 0.17].map((x) => (
        <mesh key={x} position={[x, 0.51, -0.29]} castShadow>
          <cylinderGeometry args={[0.045, 0.045, 0.12, 16]} />
          <meshStandardMaterial color="#bec7d0" metalness={0.94} roughness={0.16} />
        </mesh>
      ))}
      {[-0.16, 0.16].map((x) => (
        <mesh key={x} position={[x, 0.54, -0.38]} rotation={[0, 0, Math.PI / 2]}>
          <torusGeometry args={[0.13, 0.018, 10, 24]} />
          <meshStandardMaterial color="#9aa4ae" metalness={0.92} roughness={0.19} />
        </mesh>
      ))}

      <mesh position={[0, 0.79, -0.26]} scale={[0.82, 0.62, 1.05]} rotation={[0.08, 0, 0]} castShadow>
        <sphereGeometry args={[0.36, 40, 28]} />
        <meshPhysicalMaterial color={paint} metalness={0.72} roughness={0.2} clearcoat={1} clearcoatRoughness={0.08} />
      </mesh>
      <mesh position={[0, 0.76, 0.34]} scale={[0.92, 0.42, 0.72]} rotation={[-0.06, 0, 0]} castShadow>
        <sphereGeometry args={[0.38, 36, 24]} />
        <meshPhysicalMaterial color="#d20c2d" metalness={0.68} roughness={0.22} clearcoat={1} clearcoatRoughness={0.09} />
      </mesh>
      <mesh position={[0, 0.992, -0.26]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.064, 0.009, 10, 32]} />
        <meshStandardMaterial color="#808890" roughness={0.22} metalness={0.94} />
      </mesh>
      <mesh position={[0, 0.992, -0.26]}>
        <cylinderGeometry args={[0.05, 0.05, 0.012, 32]} />
        <meshStandardMaterial color="#242a31" roughness={0.3} metalness={0.78} />
      </mesh>

      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[side * 0.25, 0.68, -0.54]} rotation={[0, side * Math.PI / 2, 0]} castShadow>
            <extrudeGeometry args={[fairingShape, { depth: 0.065, bevelEnabled: true, bevelSegments: 3, steps: 1, bevelSize: 0.014, bevelThickness: 0.012 }]} />
            <meshPhysicalMaterial color={paint} side={THREE.DoubleSide} metalness={0.68} roughness={0.22} clearcoat={0.9} clearcoatRoughness={0.1} />
          </mesh>
          <mesh position={[side * 0.31, 0.62, -0.14]} scale={[0.025, 0.065, 0.16]}>
            <sphereGeometry args={[1, 20, 12]} />
            <meshStandardMaterial color="#090c11" roughness={0.3} metalness={0.68} />
          </mesh>
          <mesh position={[side * 0.38, 0.82, -0.54]} scale={[0.38, 0.035, 0.15]} rotation={[0.08, side * 0.12, side * -0.08]} castShadow>
            <boxGeometry args={[1, 1, 1]} />
            <meshStandardMaterial map={textures.carbon} roughnessMap={textures.carbonRoughness} color="#62666b" roughness={0.42} metalness={0.38} />
          </mesh>
          <mesh position={[side * 0.33, 0.86, -0.55]} scale={[0.018, 0.11, 0.19]} rotation={[0.05, 0, side * -0.28]} castShadow>
            <boxGeometry args={[1, 1, 1]} />
            <meshPhysicalMaterial color={paint} roughness={0.14} metalness={0.82} clearcoat={1} />
          </mesh>
        </group>
      ))}

      <mesh position={[0, 0.84, 0.22]} rotation={[-0.13, 0, 0]} scale={[0.42, 0.08, 0.48]} castShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#090a0c" roughness={0.42} metalness={0.06} />
      </mesh>
      <mesh position={[0, 0.83, 0.55]} rotation={[-0.1, 0, 0]} scale={[0.42, 0.07, 0.28]} castShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#111318" roughness={0.38} metalness={0.08} />
      </mesh>
      <mesh position={[0, 0.98, 0.64]} scale={[0.08, 0.28, 0.04]} castShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#0b0d12" roughness={0.28} metalness={0.78} />
      </mesh>

      <mesh position={[0, 0.86, -0.67]} scale={[0.78, 0.82, 0.68]} rotation={[0.18, 0, 0]} castShadow>
        <sphereGeometry args={[0.38, 40, 26]} />
        <meshPhysicalMaterial color={paint} metalness={0.7} roughness={0.2} clearcoat={1} clearcoatRoughness={0.08} />
      </mesh>
      <mesh position={[0, 1.13, -0.69]} scale={[0.38, 0.27, 0.025]} rotation={[0.28, 0, 0]} castShadow>
        <sphereGeometry args={[1, 32, 18]} />
        <meshPhysicalMaterial color="#9dc4d6" transparent opacity={0.62} transmission={0.35} roughness={0.08} metalness={0.15} />
      </mesh>
      {[-1, 1].map((side, index) => (
        <group key={side} position={[side * 0.16, 0.93, -0.94]}>
          <mesh scale={[0.085, 0.045, 0.022]}>
            <sphereGeometry args={[1, 24, 16]} />
            <meshStandardMaterial ref={headlightMaterialRefs[index]} color="#dceeff" emissive="#95cfff" emissiveIntensity={0.75} roughness={0.12} metalness={0.08} />
          </mesh>
          <mesh position={[0, 0, 0.018]} scale={[0.105, 0.064, 0.018]}>
            <sphereGeometry args={[1, 24, 16]} />
            <meshPhysicalMaterial color="#10151c" roughness={0.16} metalness={0.68} />
          </mesh>
        </group>
      ))}
      <spotLight ref={spotlightRef} position={[0, 0.96, -1.08]} color="#b9e4ff" intensity={0} angle={0.28} penumbra={0.55} distance={26} decay={2} />
      <group ref={spotlightTargetRef} position={[0, 0.33, -14]} />

      <group ref={steeringControlsRef} position={[0, 1.02, -0.48]}>
        <mesh>
          <boxGeometry args={[0.48, 0.028, 0.032]} />
          <meshStandardMaterial color="#151921" roughness={0.18} metalness={0.92} />
        </mesh>
        {[-1, 1].map((side) => (
          <group key={side}>
            <mesh position={[side * 0.27, -0.01, 0]} rotation={[0, side * 0.08, Math.PI / 2]}>
              <cylinderGeometry args={[0.018, 0.018, 0.22, 12]} />
              <meshStandardMaterial color="#20242b" roughness={0.22} metalness={0.88} />
            </mesh>
            <mesh position={[side * 0.38, 0, 0]} rotation={[0, side * 0.08, Math.PI / 2]}>
              <cylinderGeometry args={[0.026, 0.026, 0.09, 12]} />
              <meshStandardMaterial color="#090b0f" roughness={0.72} metalness={0.08} />
            </mesh>
            <mesh position={[side * 0.38, 0.02, -0.08]} rotation={[0.12, side * 0.18, side * -0.38]} castShadow>
              <cylinderGeometry args={[0.012, 0.012, 0.2, 10]} />
              <meshStandardMaterial color="#202630" roughness={0.22} metalness={0.86} />
            </mesh>
            <mesh position={[side * 0.41, 0.11, -0.11]} scale={[0.075, 0.038, 0.06]} rotation={[0.1, side * 0.35, side * -0.12]}>
              <sphereGeometry args={[1, 20, 12]} />
              <meshPhysicalMaterial color="#11151b" roughness={0.16} metalness={0.72} clearcoat={0.5} />
            </mesh>
          </group>
        ))}
        <mesh position={[0, 0.02, 0.12]} scale={[0.09, 0.055, 0.025]}>
          <sphereGeometry args={[1, 16, 10]} />
          <meshStandardMaterial color="#20262d" emissive="#73b8ca" emissiveIntensity={0.38} roughness={0.12} metalness={0.6} />
        </mesh>
      </group>

      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * 0.42, 0.49, 0.18]} scale={[0.12, 0.025, 0.24]}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#7f8995" roughness={0.25} metalness={0.9} />
        </mesh>
      ))}

      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[side * 0.18, 0.46, 0.25]} rotation={[0.08, 0, 0]} castShadow>
            <boxGeometry args={[0.075, 0.095, 1.04]} />
            <meshStandardMaterial color="#7c8792" roughness={0.22} metalness={0.91} />
          </mesh>
          <mesh position={[side * 0.18, 0.46, 0.25]} rotation={[0.08, 0, 0]}>
            <boxGeometry args={[0.02, 0.12, 0.82]} />
            <meshStandardMaterial map={textures.carbon} roughnessMap={textures.carbonRoughness} color="#53575c" roughness={0.42} metalness={0.36} />
          </mesh>
        </group>
      ))}
      <mesh>
        <tubeGeometry args={[chainCurve, 64, 0.009, 8, false]} />
        <meshStandardMaterial color="#42484f" roughness={0.62} metalness={0.72} />
      </mesh>
      <mesh position={[0.23, 0.58, 0.34]} rotation={[0.46, 0, 0]}>
        <cylinderGeometry args={[0.035, 0.035, 0.42, 16]} />
        <meshStandardMaterial color="#262c33" roughness={0.22} metalness={0.88} />
      </mesh>
      <mesh castShadow>
        <tubeGeometry args={[shockCoil, 84, 0.006, 8, false]} />
        <meshStandardMaterial color="#c0c6ce" roughness={0.3} metalness={0.84} />
      </mesh>
      {headerCurves.map((curve, index) => (
        <mesh key={index} castShadow>
          <tubeGeometry args={[curve, 32, 0.018, 10, false]} />
          <meshStandardMaterial color="#9ba5af" roughness={0.2} metalness={0.96} />
        </mesh>
      ))}
      <mesh position={[0.34, 0.4, 0.52]} rotation={[0, Math.PI / 2, 0]} castShadow>
        <cylinderGeometry args={[0.065, 0.065, 0.66, 24]} />
        <meshStandardMaterial color="#737f8b" roughness={0.18} metalness={0.96} />
      </mesh>
      <mesh position={[0.68, 0.4, 0.52]} rotation={[0, Math.PI / 2, 0]} castShadow>
        <cylinderGeometry args={[0.085, 0.085, 0.26, 28]} />
        <meshStandardMaterial color="#b1bac4" roughness={0.14} metalness={0.96} />
      </mesh>
      <mesh position={[0.81, 0.4, 0.52]} rotation={[0, Math.PI / 2, 0]}>
        <cylinderGeometry args={[0.065, 0.065, 0.012, 24]} />
        <meshStandardMaterial color="#1a1e23" roughness={0.22} metalness={0.8} />
      </mesh>
      <mesh position={[0.35, 0.43, 0.22]} scale={[0.018, 0.13, 0.42]} castShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#b2bbc5" roughness={0.22} metalness={0.92} />
      </mesh>

      <mesh position={[0, 0.81, 0.63]} scale={[0.42, 0.16, 0.42]} rotation={[0.16, 0, 0]} castShadow>
        <sphereGeometry args={[0.5, 32, 20]} />
        <meshPhysicalMaterial color="#bf0925" metalness={0.68} roughness={0.22} clearcoat={1} />
      </mesh>
      <mesh position={[0, 0.91, 0.69]} scale={[0.23, 0.045, 0.035]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial ref={brakeMaterialRef} color="#ff1f38" emissive="#ff102d" emissiveIntensity={1.3} roughness={0.12} />
      </mesh>
      <mesh position={[0, 0.56, 0.78]} scale={[0.38, 0.035, 0.18]} castShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial map={textures.carbon} roughnessMap={textures.carbonRoughness} color="#53575c" roughness={0.42} metalness={0.36} />
      </mesh>
    </group>
  );
}
