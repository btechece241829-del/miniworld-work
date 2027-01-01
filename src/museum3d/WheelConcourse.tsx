import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

const metal = '#354b58', trim = '#c99b59', wood = '#815538';

function Board({ text, sub, width = 2.1 }: { text: string; sub: string; width?: number }) {
  const map = useMemo(() => {
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 192;
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#122932'; c.fillRect(0, 0, 512, 192);
    c.strokeStyle = trim; c.lineWidth = 5; c.strokeRect(8, 8, 496, 176);
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#ffe4af';
    c.font = 'bold 42px Georgia'; c.fillText(text, 256, 70, 470);
    c.font = '23px sans-serif'; c.fillText(sub, 256, 131, 470);
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; return tex;
  }, [text, sub]);
  useEffect(() => () => map.dispose(), [map]);
  return <mesh><boxGeometry args={[width, 0.78, 0.1]} />
    <meshStandardMaterial map={map} emissiveMap={map} emissive="#ffffff" emissiveIntensity={0.2} />
  </mesh>;
}

function Rail({ a, b }: { a: [number, number]; b: [number, number] }) {
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
  return <group>
    {[a, b].map(([x, z], i) => <group key={i} position={[x, 0, z]}>
      <mesh position={[0, 0.09, 0]}><cylinderGeometry args={[0.18, 0.2, 0.12, 12]} /><meshStandardMaterial color={metal} metalness={0.6} /></mesh>
      <mesh position={[0, 0.56, 0]} castShadow><cylinderGeometry args={[0.045, 0.055, 0.88, 10]} /><meshStandardMaterial color={trim} metalness={0.7} /></mesh>
      <mesh position={[0, 1.02, 0]}><sphereGeometry args={[0.075, 10, 8]} /><meshStandardMaterial color={trim} metalness={0.7} /></mesh>
    </group>)}
    <mesh position={[(a[0] + b[0]) / 2, 0.93, (a[1] + b[1]) / 2]} rotation={[0, -Math.atan2(dz, dx), 0]}>
      <boxGeometry args={[len, 0.06, 0.06]} /><meshStandardMaterial color="#8e3448" roughness={0.9} />
    </mesh>
  </group>;
}

export function WheelConcourse() {
  return <group>
    {/* A level ticket terrace and two rope rails lead to the open boarding gate. */}
    <mesh position={[-5.6, 0.025, 6.85]} receiveShadow><boxGeometry args={[8.7, 0.05, 4.1]} />
      <meshStandardMaterial color="#53616a" roughness={0.8} /></mesh>
    {[6.7, 8.6].map(z => <Rail key={z} a={[-6.6, z]} b={[-4.2, z]} />)}
    <group position={[-8.2, 0, 6.5]}>
      <mesh position={[0, 0.12, 0]} receiveShadow><boxGeometry args={[2.4, 0.2, 1.65]} /><meshStandardMaterial color="#626b70" roughness={0.85} /></mesh>
      <mesh position={[0, 0.65, 0.48]} castShadow><boxGeometry args={[2.25, 1.08, 0.58]} /><meshStandardMaterial color={wood} roughness={0.72} /></mesh>
      <mesh position={[0, 1.21, 0.48]}><boxGeometry args={[2.4, 0.12, 0.78]} /><meshStandardMaterial color={trim} metalness={0.45} roughness={0.35} /></mesh>
      <mesh position={[0, 1.2, -0.7]}><boxGeometry args={[2.25, 2.2, 0.13]} /><meshStandardMaterial color={metal} metalness={0.45} /></mesh>
      {[-1.08, 1.08].flatMap(x => [-0.65, 0.65].map(z => <mesh key={`${x}-${z}`} position={[x, 1.4, z]} castShadow>
        <cylinderGeometry args={[0.055, 0.055, 2.55, 10]} /><meshStandardMaterial color={trim} metalness={0.6} /></mesh>))}
      <mesh position={[0, 2.65, 0]} castShadow><boxGeometry args={[2.65, 0.22, 1.9]} /><meshStandardMaterial color={metal} metalness={0.5} /></mesh>
      <mesh position={[0, 2.52, 0]}><boxGeometry args={[2.43, 0.035, 1.68]} /><meshBasicMaterial color="#ffdc91" toneMapped={false} /></mesh>
      <group position={[0, 2.13, 0.84]}><Board text="RIDE TICKETS" sub="Complimentary pass" width={2.35} /></group>
      <mesh position={[0.65, 1.32, 0.5]}><boxGeometry args={[0.3, 0.14, 0.26]} /><meshStandardMaterial color="#202a30" metalness={0.4} /></mesh>
    </group>
    <group position={[-7.2, 0, 9.1]}>
      <mesh position={[0, 0.65, 0]}><cylinderGeometry args={[0.055, 0.07, 1.2, 10]} /><meshStandardMaterial color={metal} metalness={0.6} /></mesh>
      <group position={[0, 1.38, 0]}><Board text="RIDE QUEUE" sub="Enter at the open end" width={1.7} /></group>
    </group>
    {/* Garden bench beside the photo area. */}
    <group position={[7.7, 0, 6.7]}>
      {[-0.78, 0.78].map(x => <mesh key={x} position={[x, 0.25, 0]}><boxGeometry args={[0.13, 0.48, 0.65]} /><meshStandardMaterial color={metal} metalness={0.6} /></mesh>)}
      {[-0.24, 0, 0.24].map(z => <mesh key={z} position={[0, 0.5, z]}><boxGeometry args={[2.15, 0.1, 0.19]} /><meshStandardMaterial color={wood} roughness={0.75} /></mesh>)}
      {[0.75, 0.96].map(y => <mesh key={y} position={[0, y, -0.32]}><boxGeometry args={[2.15, 0.16, 0.09]} /><meshStandardMaterial color={wood} roughness={0.75} /></mesh>)}
    </group>
    {[-1, 1].map(s => <group key={s} position={[s * 9.4, 0, 5.5]}>
      <mesh position={[0, 0.23, 0]}><boxGeometry args={[0.7, 0.44, 1.25]} /><meshStandardMaterial color="#626b70" roughness={0.8} /></mesh>
      {Array.from({ length: 5 }, (_, i) => <mesh key={i} position={[Math.sin(i * 2.4) * 0.18, 0.56 + (i % 2) * 0.07, -0.45 + i * 0.22]}>
        <icosahedronGeometry args={[0.26, 1]} /><meshStandardMaterial color={i % 2 ? '#476b39' : '#628b46'} roughness={0.9} />
      </mesh>)}
    </group>)}
  </group>;
}
