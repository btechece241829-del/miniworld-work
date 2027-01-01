import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { visitorSync } from '../lib/visitorSync';
import { FERRIS_WHEEL as W } from './ferrisWheelLayout';

const steel = '#435966', zinc = '#a2adb0', dark = '#26343d', brass = '#c99b59';
const up = new THREE.Vector3(0, 1, 0);
type Point = [number, number, number];

function rod(a: Point, b: Point, radius: number) {
  const start = new THREE.Vector3(...a), end = new THREE.Vector3(...b);
  const dir = end.clone().sub(start);
  const rotation = new THREE.Quaternion().setFromUnitVectors(up, dir.clone().normalize());
  return new THREE.CylinderGeometry(radius, radius, dir.length(), 8).applyMatrix4(
    new THREE.Matrix4().compose(start.add(end).multiplyScalar(0.5), rotation, new THREE.Vector3(1, 1, 1))
  );
}

function useMergedRods(make: () => THREE.BufferGeometry[]) {
  const geo = useMemo(() => {
    const pieces = make();
    const merged = mergeGeometries(pieces)!;
    pieces.forEach(p => p.dispose());
    return merged;
  }, []);
  useEffect(() => () => geo.dispose(), [geo]);
  return geo;
}

function StaticInstances({ geometry, matrices, color, metalness = 0.65 }: {
  geometry: THREE.BufferGeometry; matrices: THREE.Matrix4[]; color: string; metalness?: number;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    if (!ref.current) return;
    matrices.forEach((m, i) => ref.current!.setMatrixAt(i, m));
    ref.current.count = matrices.length;
    ref.current.instanceMatrix.needsUpdate = true;
  }, [matrices]);
  return <instancedMesh ref={ref} count={0} args={[geometry, undefined, matrices.length]} castShadow>
    <meshStandardMaterial color={color} metalness={metalness} roughness={0.37} />
  </instancedMesh>;
}

export function WheelFixedMachinery() {
  const bracing = useMergedRods(() => {
    const parts: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      for (const y of [1.5, 3.2, 5.1]) {
        const x = side * 6.2 * (1 - (y - 0.55) / (W.hubY - 0.55));
        const z = 2.4 - (y - 0.55) / (W.hubY - 0.55) * 0.9;
        parts.push(rod([x, y, -z], [x, y, z], 0.075));
        const nextY = y + 1.1;
        const nx = side * 6.2 * (1 - (nextY - 0.55) / (W.hubY - 0.55));
        const nz = 2.4 - (nextY - 0.55) / (W.hubY - 0.55) * 0.9;
        parts.push(rod([x, y, -z], [nx, nextY, nz], 0.045));
      }
    }
    return parts;
  });
  const bolts = useMemo(() => {
    const out: THREE.Matrix4[] = [];
    for (const x of [-6.2, 6.2]) for (const z of [-2.4, 2.4])
      for (const dx of [-0.32, 0.32]) for (const dz of [-0.28, 0.28])
        out.push(new THREE.Matrix4().makeTranslation(x + dx, 0.67, z + dz));
    return out;
  }, []);
  return <group>
    <mesh geometry={bracing} castShadow><meshStandardMaterial color={steel} metalness={0.65} roughness={0.36} /></mesh>
    <StaticInstances geometry={useMemo(() => new THREE.CylinderGeometry(0.075, 0.075, 0.085, 6), [])} matrices={bolts} color={zinc} />
    {/* Stationary bearing housings and the drive enclosure behind the wheel. */}
    {[-1, 1].map(side => <group key={side} position={[0, W.hubY, side * 1.53]}>
      <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
        <cylinderGeometry args={[0.56, 0.56, 0.32, 24]} /><meshStandardMaterial color={dark} metalness={0.7} roughness={0.34} />
      </mesh>
      <mesh position={[0, 0, side * 0.18]}><torusGeometry args={[0.43, 0.055, 8, 32]} />
        <meshStandardMaterial color={brass} metalness={0.7} roughness={0.3} /></mesh>
    </group>)}
    <mesh position={[0, 0.17, -3.6]} receiveShadow><boxGeometry args={[2.7, 0.3, 1.1]} />
      <meshStandardMaterial color="#60696d" roughness={0.85} /></mesh>
    <mesh position={[0, 0.78, -3.6]} castShadow><boxGeometry args={[2.3, 1.0, 0.85]} />
      <meshStandardMaterial color={dark} metalness={0.55} roughness={0.48} /></mesh>
    {Array.from({ length: 10 }, (_, i) => <mesh key={i} position={[-0.9 + i * 0.2, 0.8, -3.16]}>
      <boxGeometry args={[0.055, 0.56, 0.045]} /><meshStandardMaterial color={zinc} metalness={0.7} roughness={0.4} />
    </mesh>)}
    <mesh position={[0.95, 1.15, -3.15]}><sphereGeometry args={[0.075, 10, 8]} />
      <meshBasicMaterial color="#71f9a6" toneMapped={false} /></mesh>
  </group>;
}

// Mounted in the rotating frame, centered on the axle.
export function WheelRotorDetails() {
  const lattice = useMergedRods(() => {
    const parts: THREE.BufferGeometry[] = [];
    const at = (r: number, a: number, z: number): Point => [Math.sin(a) * r, -Math.cos(a) * r, z];
    for (let i = 0; i < W.cabins; i++) {
      const a = i * Math.PI * 2 / W.cabins, b = (i + 1) * Math.PI * 2 / W.cabins;
      for (const z of [-0.55, 0.55]) {
        parts.push(rod(at(W.radius - 0.38, a, z), at(W.radius, b, z), 0.035));
        parts.push(rod(at(1.2, a, z), at(W.radius * 0.55, b, z), 0.027));
      }
      parts.push(rod(at(W.radius, a, -0.55), at(W.radius, b, 0.55), 0.04));
    }
    return parts;
  });
  const joints = useMemo(() => Array.from({ length: W.cabins }, (_, i) => {
    const a = i * Math.PI * 2 / W.cabins;
    return new THREE.Matrix4().makeTranslation(Math.sin(a) * W.radius, -Math.cos(a) * W.radius, 0.61);
  }), []);
  const bolts = useMemo(() => joints.flatMap(m => [-0.08, 0.08].map(dx =>
    m.clone().multiply(new THREE.Matrix4().makeTranslation(dx, 0, 0.09)))), [joints]);
  const plate = useMemo(() => new THREE.CylinderGeometry(0.19, 0.19, 0.10, 12).rotateX(Math.PI / 2), []);
  const bolt = useMemo(() => new THREE.CylinderGeometry(0.045, 0.045, 0.06, 6).rotateX(Math.PI / 2), []);
  return <group>
    <mesh geometry={lattice}><meshStandardMaterial color={steel} metalness={0.65} roughness={0.35} /></mesh>
    <StaticInstances geometry={plate} matrices={joints} color={brass} />
    <StaticInstances geometry={bolt} matrices={bolts} color={zinc} />
    <mesh position={[0, 0, 0.55]} rotation={[Math.PI / 2, 0, 0]}>
      <cylinderGeometry args={[0.95, 0.95, 0.28, 32]} /><meshStandardMaterial color={dark} metalness={0.7} roughness={0.32} />
    </mesh>
    <mesh position={[0, 0, 0.73]}><torusGeometry args={[0.72, 0.1, 8, 40]} />
      <meshStandardMaterial color={brass} metalness={0.7} roughness={0.3} /></mesh>
  </group>;
}

export function WheelLEDs() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const positions = useMemo(() => {
    const out: Point[] = [];
    for (let i = 0; i < 144; i++) {
      const a = i * Math.PI * 2 / 144;
      out.push([Math.sin(a) * W.radius, -Math.cos(a) * W.radius, 0.69]);
    }
    for (let i = 0; i < W.cabins; i++) for (let j = 1; j <= 3; j++) {
      const a = i * Math.PI * 2 / W.cabins, r = W.radius * j / 4;
      out.push([Math.sin(a) * r, -Math.cos(a) * r, 0.62]);
    }
    return out;
  }, []);
  const color = useMemo(() => new THREE.Color(), []);
  const matrix = useMemo(() => new THREE.Matrix4(), []);
  const last = useRef(-1);
  useEffect(() => {
    if (!ref.current) return;
    positions.forEach(([x, y, z], i) => ref.current!.setMatrixAt(i, matrix.makeTranslation(x, y, z)));
    ref.current.count = positions.length;
    ref.current.instanceMatrix.needsUpdate = true;
  }, [positions, matrix]);
  useFrame(() => {
    const now = visitorSync.getServerNowMs();
    if (!ref.current || now - last.current < 50) return;
    last.current = now;
    positions.forEach((_, i) => {
      color.setHSL((0.56 + i / 144 * 0.8 + now / 12000) % 1, 0.83, 0.64);
      ref.current!.setColorAt(i, color);
    });
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
  });
  return <instancedMesh ref={ref} count={0} args={[undefined, undefined, positions.length]}>
    <sphereGeometry args={[0.078, 8, 6]} /><meshBasicMaterial color="white" toneMapped={false} />
  </instancedMesh>;
}
