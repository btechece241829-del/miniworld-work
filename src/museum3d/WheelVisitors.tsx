import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { visitorSync } from '../lib/visitorSync';
import { wheelGuests } from './wheelVisitorMotion';

const outfits = ['#446b83', '#a14e55', '#67815b', '#746495', '#bd8355', '#385664', '#b76e83', '#54887f', '#344757'];
const skins = ['#b97b54', '#e3ac83', '#805039', '#d79a71', '#9b6145', '#efbd98', '#bc805d', '#946044', '#d6a07a'];
const hair = ['#30241f', '#503125', '#24201f', '#68422a', '#30231e', '#302422', '#493029', '#231e1d', '#34302b'];
const trousers = ['#293746', '#3f4048', '#35433e', '#39334a'];
const UP = new THREE.Vector3(0, 1, 0);
type Part = 'body' | 'sphere' | 'hair' | 'limb' | 'box' | 'shadow';
const PARTS: Part[] = ['body', 'sphere', 'hair', 'limb', 'box', 'shadow'];
const CAPACITY = 320;

// Articulated, instanced guests keep the attraction inexpensive even on lower graphics tiers.
export function WheelVisitors() {
  const refs = useRef<Partial<Record<Part, THREE.InstancedMesh>>>({});
  const last = useRef(-1);
  const scratch = useMemo(() => {
    const palette = new Map<string, THREE.Color>();
    const color = (hex: string) => {
      if (!palette.has(hex)) palette.set(hex, new THREE.Color(hex));
      return palette.get(hex)!;
    };
    return {
      color, base: new THREE.Matrix4(), local: new THREE.Matrix4(), world: new THREE.Matrix4(),
      p: new THREE.Vector3(), s: new THREE.Vector3(), q: new THREE.Quaternion(),
      a: new THREE.Vector3(), b: new THREE.Vector3(), dir: new THREE.Vector3(),
      identity: new THREE.Quaternion(), shadowQ: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2),
      counts: { body: 0, sphere: 0, hair: 0, limb: 0, box: 0, shadow: 0 },
    };
  }, []);
  useFrame(() => {
    const now = visitorSync.getServerNowMs();
    if (now - last.current < 33) return;
    last.current = now;
    const s = scratch;
    PARTS.forEach(k => { s.counts[k] = 0; });
    const put = (part: Part, x: number, y: number, z: number, sx: number, sy: number, sz: number, tint: string, q = s.identity) => {
      const mesh = refs.current[part], i = s.counts[part]++;
      if (!mesh || i >= CAPACITY) return;
      s.local.compose(s.p.set(x, y, z), q, s.s.set(sx, sy, sz));
      s.world.multiplyMatrices(s.base, s.local);
      mesh.setMatrixAt(i, s.world); mesh.setColorAt(i, s.color(tint));
    };
    const limb = (a: number[], b: number[], radius: number, tint: string) => {
      s.a.set(a[0], a[1], a[2]); s.b.set(b[0], b[1], b[2]);
      s.dir.subVectors(s.b, s.a);
      const len = s.dir.length();
      s.q.setFromUnitVectors(UP, s.dir.normalize());
      put('limb', (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, radius, len, radius, tint, s.q);
    };
    wheelGuests(now).forEach((g, i) => {
      const seated = g.pose === 'sit', walking = g.pose === 'walk';
      const stride = walking ? Math.sin(g.phase * 5.6) * 0.28 : 0;
      const bob = walking ? Math.abs(Math.sin(g.phase * 5.6)) * 0.025 : Math.sin(g.phase * 1.8) * 0.006;
      const scale = 0.94 + (i % 3) * 0.035;
      s.base.compose(s.p.set(g.x, g.y, g.z), s.q.setFromAxisAngle(UP, g.yaw), s.s.setScalar(scale));
      const hip = seated ? 0.52 : 0.88, torso = hip + 0.25 + bob, head = hip + 0.66 + bob;
      const shirt = outfits[i % outfits.length], skin = skins[i % skins.length], h = hair[i % hair.length];
      const pants = trousers[i % trousers.length];
      put('body', 0, torso, 0, 0.205, 0.46, 0.135, shirt);
      put('sphere', 0, hip, 0, 0.165, 0.115, 0.12, pants);
      put('sphere', 0, head, 0, 0.119, 0.157, 0.123, skin);
      put('hair', 0, head + 0.015, -0.012, 0.127, 0.16, 0.132, h);
      for (const side of [-1, 1]) {
        put('sphere', side * 0.046, head + 0.015, 0.11, 0.018, 0.013, 0.012, '#302821');
        const swing = stride * side;
        const knee = seated ? [side * 0.085, 0.49, 0.34] : [side * 0.085, 0.47, swing * 0.6];
        const foot = seated ? [side * 0.085, 0.08, 0.37] : [side * 0.085, 0.08 + Math.max(0, swing) * 0.08, swing];
        limb([side * 0.085, hip, 0], knee, 0.068, pants);
        limb(knee, foot, 0.055, pants);
        put('box', foot[0], foot[1] - 0.025, foot[2] + 0.045, 0.12, 0.09, 0.24, '#302b29');
        const shoulder = [side * 0.18, torso + 0.15, 0];
        let elbow = [side * 0.24, torso - 0.12, -swing * 0.55];
        let hand = [side * 0.22, torso - 0.34, -swing];
        if (seated) { elbow = [side * 0.23, torso - 0.12, 0.12]; hand = [side * 0.13, hip + 0.08, 0.27]; }
        if (g.pose === 'photo') { elbow = [side * 0.23, torso + 0.05, 0.22]; hand = [side * 0.08, head - 0.11, 0.34]; }
        if (g.pose === 'wave' && side === 1) {
          elbow = [0.29, torso + 0.37, 0.02]; hand = [0.27 + Math.sin(g.phase * 5) * 0.08, head + 0.17, 0.08];
        }
        limb(shoulder, elbow, 0.057, shirt); limb(elbow, hand, 0.045, skin);
        put('sphere', hand[0], hand[1], hand[2], 0.05, 0.068, 0.045, skin);
      }
      if (g.pose === 'photo') put('box', 0, head - 0.1, 0.37, 0.17, 0.10, 0.035, '#202a32');
      if (!seated) put('shadow', 0, 0.012, 0, 0.34, 0.26, 1, '#182024', s.shadowQ);
    });
    PARTS.forEach(k => {
      const mesh = refs.current[k];
      if (!mesh) return;
      mesh.count = Math.min(CAPACITY, s.counts[k]);
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
  });
  return <group>
    {PARTS.map(part => <instancedMesh key={part} ref={el => { if (el) { refs.current[part] = el; el.count = 0; } }}
      args={[undefined, undefined, CAPACITY]} frustumCulled={false}>
      {part === 'body' ? <cylinderGeometry args={[1, 0.75, 1, 10]} />
        : part === 'sphere' ? <sphereGeometry args={[1, 10, 8]} />
        : part === 'hair' ? <sphereGeometry args={[1, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.57]} />
        : part === 'limb' ? <cylinderGeometry args={[1, 1, 1, 8]} />
        : part === 'shadow' ? <circleGeometry args={[1, 16]} /> : <boxGeometry args={[1, 1, 1]} />}
      {part === 'shadow' ? <meshBasicMaterial color="white" transparent opacity={0.22} depthWrite={false} side={THREE.DoubleSide} />
        : <meshStandardMaterial color="white" roughness={0.78} />}
    </instancedMesh>)}
  </group>;
}
