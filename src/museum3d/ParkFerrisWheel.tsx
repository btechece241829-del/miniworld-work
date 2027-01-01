import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { visitorSync } from '../lib/visitorSync';
import { cabinPosition, FERRIS_WHEEL as W, wheelAngle } from './ferrisWheelLayout';
import { WheelFixedMachinery, WheelLEDs, WheelRotorDetails } from './WheelMechanicalDetails';
import { WheelConcourse } from './WheelConcourse';
import { WheelVisitors } from './WheelVisitors';

const steel = '#263c4b';
const gold = '#d1a561';
const colors = ['#25dbea', '#fb5bbd', '#ab86ff', '#ffd282'];
const indices = Array.from({ length: W.cabins }, (_, i) => i);

function Beam({ a, b, radius = 0.07, color = steel }: {
  a: [number, number, number]; b: [number, number, number]; radius?: number; color?: string;
}) {
  const { position, rotation, length } = useMemo(() => {
    const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
    const direction = end.clone().sub(start);
    return {
      position: start.add(end).multiplyScalar(0.5),
      rotation: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize()),
      length: direction.length(),
    };
  }, [a[0], a[1], a[2], b[0], b[1], b[2]]);
  return <mesh position={position} quaternion={rotation} castShadow>
    <cylinderGeometry args={[radius, radius, length, 8]} />
    <meshStandardMaterial color={color} metalness={0.55} roughness={0.38} />
  </mesh>;
}

function WheelCabins() {
  const meshes = useRef<(THREE.InstancedMesh | null)[]>([]);
  const geometries = useMemo(() => {
    const box = (size: [number, number, number], y: number) => new THREE.BoxGeometry(...size).translate(0, y, 0);
    const rod = (a: [number, number, number], b: [number, number, number], r: number) => {
      const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
      const direction = end.clone().sub(start);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize());
      const matrix = new THREE.Matrix4().compose(start.add(end).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
      return new THREE.CylinderGeometry(r, r, direction.length(), 6).applyMatrix4(matrix);
    };
    const panels = [box([1.18, 0.13, 1.2], -0.30), box([1.12, 0.16, 1.1], -1.59)];
    const frame = [rod([0, 0, 0], [0, -0.28, 0], 0.055)];
    for (const x of [-0.51, 0.51]) for (const z of [-0.49, 0.49]) frame.push(rod([x, -1.52, z], [x, -0.34, z], 0.027));
    for (const z of [-0.5, 0.5]) frame.push(rod([-0.51, -0.91, z], [0.51, -0.91, z], 0.035));
    for (const x of [-0.51, 0.51]) frame.push(rod([x, -0.91, -0.49], [x, -0.91, 0.49], 0.035));
    const coupleSeats = [
      box([0.38, 0.09, 0.7], -1.15).translate(-0.24, 0, 0),
      box([0.38, 0.09, 0.7], -1.15).translate(0.24, 0, 0),
      box([0.055, 0.11, 0.72], -1.09),
    ];
    const result = [mergeGeometries(panels)!, mergeGeometries(frame)!, mergeGeometries(coupleSeats)!];
    [...panels, ...frame, ...coupleSeats].forEach(g => g.dispose());
    return result;
  }, []);
  useEffect(() => () => geometries.forEach(g => g.dispose()), [geometries]);
  const matrix = useMemo(() => new THREE.Matrix4(), []);
  useFrame(() => {
    const angle = wheelAngle(visitorSync.getServerNowMs());
    const counts = [0, 0, 0, 0];
    for (const i of indices) {
      const p = cabinPosition(i, angle), color = i % colors.length;
      matrix.makeTranslation(p.x, p.y, 0);
      meshes.current[color]?.setMatrixAt(counts[color]++, matrix);
      meshes.current[4]?.setMatrixAt(i, matrix);
      meshes.current[5]?.setMatrixAt(i, matrix);
    }
    meshes.current.forEach((mesh, i) => {
      if (!mesh) return;
      mesh.count = i < colors.length ? counts[i] : W.cabins;
      mesh.instanceMatrix.needsUpdate = true;
    });
  });
  return <group>
    {colors.map((color, i) => <instancedMesh key={color} ref={el => { meshes.current[i] = el; }} count={0}
      args={[geometries[0], undefined, W.cabins / colors.length]} frustumCulled={false}>
      <meshStandardMaterial color={color} metalness={0.35} roughness={0.4} />
    </instancedMesh>)}
    <instancedMesh ref={el => { meshes.current[4] = el; }} count={0} args={[geometries[1], undefined, W.cabins]} frustumCulled={false}>
      <meshStandardMaterial color={gold} metalness={0.55} roughness={0.38} />
    </instancedMesh>
    <instancedMesh ref={el => { meshes.current[5] = el; }} count={0} args={[geometries[2], undefined, W.cabins]} frustumCulled={false}>
      <meshStandardMaterial color="#38283f" roughness={0.85} />
    </instancedMesh>
  </group>;
}

function WheelSign() {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 768; canvas.height = 160;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#10232e'; ctx.fillRect(0, 0, 768, 160);
    ctx.strokeStyle = gold; ctx.lineWidth = 6; ctx.strokeRect(9, 9, 750, 142);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffe1a3'; ctx.font = 'bold 51px Georgia';
    ctx.fillText('OBSERVATION WHEEL', 384, 82);
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }, []);
  return <mesh position={[6, 2.35, 4.15]}>
    <boxGeometry args={[4.6, 0.96, 0.12]} />
    <meshStandardMaterial map={texture} emissiveMap={texture} emissive="#ffffff" emissiveIntensity={0.28} />
  </mesh>;
}

export function ParkFerrisWheel() {
  const rotor = useRef<THREE.Group>(null);
  useFrame(() => {
    const angle = wheelAngle(visitorSync.getServerNowMs());
    if (rotor.current) rotor.current.rotation.z = angle;
  });
  return <group position={[W.x, 0, W.z]} rotation={[0, Math.PI / 2, 0]}>
    {/* Flush plaza, with an open entrance facing the garden. */}
    <mesh position={[0, 0.025, 0]} receiveShadow>
      <boxGeometry args={[20, 0.05, 9]} /><meshStandardMaterial color="#53616a" roughness={0.72} />
    </mesh>
    {[-1, 1].map(side => <group key={side}>
      {[-1, 1].map(front => <group key={front}>
        <mesh position={[side * 6.2, 0.34, front * 2.4]} castShadow>
          <boxGeometry args={[0.95, 0.62, 0.85]} /><meshStandardMaterial color="#59646b" roughness={0.85} />
        </mesh>
        <Beam a={[side * 6.2, 0.55, front * 2.4]} b={[0, W.hubY, front * 1.5]} radius={0.19} color={steel} />
      </group>)}
      <Beam a={[side * 4.8, 2.8, -2.25]} b={[side * 4.8, 2.8, 2.25]} radius={0.08} color={gold} />
    </group>)}
    <Beam a={[0, W.hubY, -1.8]} b={[0, W.hubY, 1.8]} radius={0.38} color={gold} />
    <WheelFixedMachinery />
    <group ref={rotor} position={[0, W.hubY, 0]}>
      {[-0.55, 0.55].map(z => <mesh key={z} position={[0, 0, z]}>
        <torusGeometry args={[W.radius, 0.105, 8, 96]} />
        <meshStandardMaterial color={gold} metalness={0.7} roughness={0.3} />
      </mesh>)}
      {indices.map(i => {
        const t = i * Math.PI * 2 / W.cabins;
        const x = W.radius * Math.sin(t), y = -W.radius * Math.cos(t);
        return <group key={i}>
          <Beam a={[0, 0, 0.55]} b={[x, y, 0.55]} radius={0.047} color={gold} />
          <Beam a={[x, y, -0.55]} b={[x, y, 0.55]} radius={0.07} color={steel} />
        </group>;
      })}
      <WheelRotorDetails />
      <WheelLEDs />
    </group>
    <WheelCabins />
    {/* Low perimeter rails leave the central approach unobstructed. */}
    {[-1, 1].map(side => <group key={side}>
      <Beam a={[side * 2.5, 1.05, 4.15]} b={[side * 9.5, 1.05, 4.15]} radius={0.045} color={gold} />
      <Beam a={[side * 9.5, 1.05, 4.15]} b={[side * 9.5, 1.05, -4.15]} radius={0.045} color={gold} />
      {[2.5, 6, 9.5].map(x => <Beam key={x} a={[side * x, 0.05, 4.15]} b={[side * x, 1.05, 4.15]} radius={0.045} />)}
      {[-4.15, 0].map(z => <Beam key={z} a={[side * 9.5, 0.05, z]} b={[side * 9.5, 1.05, z]} radius={0.045} />)}
    </group>)}
    {[3.8, 8.2].map(x => <Beam key={x} a={[x, 0.05, 4.15]} b={[x, 2.85, 4.15]} radius={0.075} color={gold} />)}
    <WheelSign />
    <WheelConcourse />
    <WheelVisitors />
  </group>;
}
