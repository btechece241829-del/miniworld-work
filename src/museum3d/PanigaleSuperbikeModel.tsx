import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SUPERBIKE_RIDER_POINTS } from './superbikeRiderAttachments';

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
    <group
      name={rear ? 'rearWheel' : 'frontWheel'}
      rotation={[0, Math.PI / 2, 0]}
      scale={[1, 1, rear ? 1.28 : 1]}
    >
      <mesh name={rear ? 'rearTyre' : 'frontTyre'} castShadow receiveShadow>
        <torusGeometry args={[0.34, 0.072, 18, 48]} />
        <meshStandardMaterial map={rubber} roughnessMap={roughness} color="#777a7e" roughness={0.88} metalness={0.02} />
      </mesh>
      <group name={rear ? 'rearRim' : 'frontRim'}>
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
      </group>
      {rear && (
        <mesh name="rearSprocket" position={[0, 0, 0.18]}>
          <torusGeometry args={[0.13, 0.012, 8, 32]} />
          <meshStandardMaterial color="#20252b" roughness={0.4} metalness={0.78} />
        </mesh>
      )}
    </group>
  );
}

function WheelAxle({ length }: { length: number }) {
  return (
    <group name="wheelAxle">
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.035, 0.035, length, 20]} />
        <meshStandardMaterial color="#9aa5b0" roughness={0.2} metalness={0.95} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * length * 0.42, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.055, 0.055, 0.025, 20]} />
          <meshStandardMaterial color="#c0c8d0" roughness={0.18} metalness={0.96} />
        </mesh>
      ))}
    </group>
  );
}

function DiscBrake({ side }: { side: number }) {
  return (
    <group name="frontDiscBrake" position={[side * 0.12, 0, 0]}>
      <mesh rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[0.275, 0.014, 10, 48]} />
        <meshStandardMaterial color="#c4cbd2" roughness={0.24} metalness={0.94} />
      </mesh>
      <mesh rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[0.19, 0.009, 8, 40]} />
        <meshStandardMaterial color="#727d88" roughness={0.25} metalness={0.9} />
      </mesh>
    </group>
  );
}

function RearDiscBrake() {
  return (
    <group name="rearDiscBrake" position={[-0.12, 0, 0]}>
      <mesh rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[0.24, 0.014, 10, 44]} />
        <meshStandardMaterial color="#c4cbd2" roughness={0.24} metalness={0.94} />
      </mesh>
    </group>
  );
}

const fairingShape = new THREE.Shape();
fairingShape.moveTo(0, -0.1);
fairingShape.quadraticCurveTo(0.12, -0.02, 0.25, 0.1);
fairingShape.quadraticCurveTo(0.48, 0.18, 0.7, 0.12);
fairingShape.quadraticCurveTo(0.94, 0.07, 1.12, 0.13);
fairingShape.lineTo(1.1, -0.045);
fairingShape.quadraticCurveTo(0.94, -0.17, 0.76, -0.18);
fairingShape.quadraticCurveTo(0.48, -0.14, 0.22, -0.1);
fairingShape.quadraticCurveTo(0.08, -0.08, 0, -0.1);

type BodySection = readonly [z: number, centerY: number, halfWidth: number, halfHeight: number];

const tankSections: readonly BodySection[] = [
  [-0.75, 0.81, 0.004, 0.004],
  [-0.64, 0.84, 0.18, 0.1],
  [-0.5, 0.89, 0.25, 0.18],
  [-0.34, 0.91, 0.29, 0.21],
  [-0.17, 0.89, 0.27, 0.19],
  [-0.02, 0.85, 0.21, 0.12],
  [0.08, 0.83, 0.004, 0.004],
];

function createTankPinstripe(offsetX: number) {
  const points = tankSections.slice(1, -1).map(([z, centerY, halfWidth, halfHeight]) => {
    const widthRatio = offsetX / halfWidth;
    return new THREE.Vector3(
      offsetX,
      centerY + halfHeight * Math.sqrt(1 - widthRatio * widthRatio),
      z
    );
  });
  return new THREE.CatmullRomCurve3(points);
}

const tankPinstripes = [-0.075, 0.075].map(createTankPinstripe);

const fairingSilverStripe = new THREE.Shape();
fairingSilverStripe.moveTo(0.24, -0.075);
fairingSilverStripe.lineTo(0.24, -0.045);
fairingSilverStripe.lineTo(0.98, 0.065);
fairingSilverStripe.lineTo(0.98, 0.035);
fairingSilverStripe.closePath();

const fairingCyanStripe = new THREE.Shape();
fairingCyanStripe.moveTo(0.26, -0.01);
fairingCyanStripe.lineTo(0.31, -0.01);
fairingCyanStripe.lineTo(0.72, 0.09);
fairingCyanStripe.lineTo(0.67, 0.09);
fairingCyanStripe.closePath();

function createBodyLoftGeometry(sections: readonly BodySection[]) {
  const centerCurve = new THREE.CatmullRomCurve3(
    sections.map(([z, centerY, halfWidth]) => new THREE.Vector3(z, centerY, halfWidth))
  );
  const heightCurve = new THREE.CatmullRomCurve3(
    sections.map(([z, , , halfHeight]) => new THREE.Vector3(z, halfHeight, 0))
  );
  const longitudinalSegments = Math.max(32, sections.length * 8);
  const radialSegments = 32;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let ring = 0; ring <= longitudinalSegments; ring += 1) {
    const t = ring / longitudinalSegments;
    const center = centerCurve.getPoint(t);
    const halfHeight = Math.max(0.003, heightCurve.getPoint(t).y);
    for (let radial = 0; radial <= radialSegments; radial += 1) {
      const angle = (radial / radialSegments) * Math.PI * 2;
      positions.push(
        center.z * Math.cos(angle),
        center.y + halfHeight * Math.sin(angle),
        center.x
      );
    }
  }

  const ringStride = radialSegments + 1;
  for (let ring = 0; ring < longitudinalSegments; ring += 1) {
    for (let radial = 0; radial < radialSegments; radial += 1) {
      const a = ring * ringStride + radial;
      const b = a + ringStride;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

const chassisRails = [-1, 1].flatMap((side) => [
  new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * 0.13, 0.91, -0.52),
    new THREE.Vector3(side * 0.16, 0.79, -0.3),
    new THREE.Vector3(side * 0.17, 0.65, -0.08),
    new THREE.Vector3(side * 0.17, 0.69, 0.22),
    new THREE.Vector3(side * 0.14, 0.82, 0.5),
  ]),
  new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * 0.13, 0.49, -0.2),
    new THREE.Vector3(side * 0.19, 0.4, -0.06),
    new THREE.Vector3(side * 0.2, 0.42, 0.29),
    new THREE.Vector3(side * 0.16, 0.54, 0.5),
  ]),
]);

const engineCaseShape = new THREE.Shape();
engineCaseShape.moveTo(0.06, 0.015);
engineCaseShape.quadraticCurveTo(0.02, 0.08, 0.055, 0.15);
engineCaseShape.lineTo(0.015, 0.23);
engineCaseShape.quadraticCurveTo(0.06, 0.32, 0.15, 0.34);
engineCaseShape.lineTo(0.3, 0.31);
engineCaseShape.quadraticCurveTo(0.39, 0.26, 0.36, 0.16);
engineCaseShape.lineTo(0.39, 0.08);
engineCaseShape.quadraticCurveTo(0.32, 0.015, 0.24, 0.005);
engineCaseShape.lineTo(0.06, 0.015);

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

function createMudguardGeometry(
  innerRadius: number,
  outerRadius: number,
  halfWidth: number,
  startAngle: number,
  endAngle: number
) {
  const segments = 48;
  const positions: number[] = [];
  const indices: number[] = [];

  const point = (x: number, radius: number, angle: number) =>
    [x, radius * Math.cos(angle), radius * Math.sin(angle)] as const;
  const addQuad = (points: readonly (readonly [number, number, number])[]) => {
    const base = positions.length / 3;
    for (const vertex of points) positions.push(...vertex);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const addArchSurface = (radius: number, reverse: boolean) => {
    const base = positions.length / 3;
    for (let index = 0; index <= segments; index += 1) {
      const angle = startAngle + ((endAngle - startAngle) * index) / segments;
      positions.push(...point(-halfWidth, radius, angle), ...point(halfWidth, radius, angle));
    }
    for (let index = 0; index < segments; index += 1) {
      const left = base + index * 2;
      const right = left + 1;
      const nextLeft = left + 2;
      const nextRight = left + 3;
      if (reverse) indices.push(left, nextLeft, right, right, nextLeft, nextRight);
      else indices.push(left, right, nextLeft, right, nextRight, nextLeft);
    }
  };

  addArchSurface(outerRadius, true);
  addArchSurface(innerRadius, false);
  for (let index = 0; index < segments; index += 1) {
    const angle0 = startAngle + ((endAngle - startAngle) * index) / segments;
    const angle1 = startAngle + ((endAngle - startAngle) * (index + 1)) / segments;
    const outerLeft0 = point(-halfWidth, outerRadius, angle0);
    const outerLeft1 = point(-halfWidth, outerRadius, angle1);
    const innerLeft0 = point(-halfWidth, innerRadius, angle0);
    const innerLeft1 = point(-halfWidth, innerRadius, angle1);
    const outerRight0 = point(halfWidth, outerRadius, angle0);
    const outerRight1 = point(halfWidth, outerRadius, angle1);
    const innerRight0 = point(halfWidth, innerRadius, angle0);
    const innerRight1 = point(halfWidth, innerRadius, angle1);
    addQuad([outerLeft0, outerLeft1, innerLeft1, innerLeft0]);
    addQuad([outerRight0, innerRight0, innerRight1, outerRight1]);
  }
  for (const angle of [startAngle, endAngle]) {
    addQuad([
      point(-halfWidth, outerRadius, angle),
      point(halfWidth, outerRadius, angle),
      point(halfWidth, innerRadius, angle),
      point(-halfWidth, innerRadius, angle),
    ]);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

export function PanigaleSuperbikeModel({ motion }: { motion: SuperbikeMotion }) {
  const textures = useMemo(createTextures, []);
  const frontMudguardGeometry = useMemo(
    () => createMudguardGeometry(0.434, 0.461, 0.096, -1.18, 1.18),
    []
  );
  const rearMudguardGeometry = useMemo(
    () => createMudguardGeometry(0.434, 0.461, 0.096, -1.18, 1.18),
    []
  );
  const tankGeometry = useMemo(() => createBodyLoftGeometry(tankSections), []);
  const tailGeometry = useMemo(() => createBodyLoftGeometry([
    [0.2, 0.78, 0.004, 0.004],
    [0.3, 0.77, 0.18, 0.065],
    [0.48, 0.78, 0.19, 0.075],
    [0.66, 0.78, 0.16, 0.08],
    [0.82, 0.76, 0.12, 0.07],
    [0.96, 0.73, 0.004, 0.004],
  ]), []);
  const seatGeometry = useMemo(() => createBodyLoftGeometry([
    [0.06, 0.85, 0.004, 0.004],
    [0.17, 0.85, 0.16, 0.024],
    [0.36, 0.85, 0.18, 0.03],
    [0.53, 0.845, 0.15, 0.027],
    [0.64, 0.83, 0.004, 0.004],
  ]), []);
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
      frontMudguardGeometry.dispose();
      rearMudguardGeometry.dispose();
      tankGeometry.dispose();
      tailGeometry.dispose();
      seatGeometry.dispose();
    };
  }, [frontMudguardGeometry, rearMudguardGeometry, seatGeometry, tailGeometry, tankGeometry, textures]);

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

  const paint = '#123f8c';
  const paintAccent = '#1f59b5';
  return (
    <group>
      <group ref={frontSteerRef} position={[0, 0, -0.88]}>
        {[-0.13, 0.13].map((x) => (
          <group key={x}>
            <mesh name="frontForkStanchion" position={[x, 0.85, 0.11]} rotation={[0.18, 0, 0]} castShadow>
              <cylinderGeometry args={[0.034, 0.037, 0.52, 24]} />
              <meshStandardMaterial color="#aab4be" roughness={0.36} metalness={0.72} />
            </mesh>
            <mesh name="frontForkLower" position={[x, 0.51, 0.04]} rotation={[0.18, 0, 0]} castShadow>
              <cylinderGeometry args={[0.047, 0.058, 0.34, 24]} />
              <meshStandardMaterial color="#68737e" roughness={0.38} metalness={0.7} />
            </mesh>
          </group>
        ))}
        <mesh name="frontTripleClamp" position={[0, 1.03, 0.12]} castShadow>
          <boxGeometry args={[0.37, 0.055, 0.09]} />
          <meshStandardMaterial color="#454e58" roughness={0.34} metalness={0.72} />
        </mesh>
        <mesh
          name="frontMudguard"
          geometry={frontMudguardGeometry}
          position={[0, 0.412, 0]}
          castShadow
          receiveShadow
        >
          <meshPhysicalMaterial
            color={paint}
            side={THREE.DoubleSide}
            metalness={0.76}
            roughness={0.18}
            clearcoat={1}
            clearcoatRoughness={0.08}
          />
        </mesh>
        <group ref={frontWheelRef} name="frontWheelAssembly" position={[0, 0.412, 0]}>
          <Wheel rubber={textures.rubber} roughness={textures.rubberRoughness} />
          <WheelAxle length={0.36} />
          {[-1, 1].map((side) => <DiscBrake key={side} side={side} />)}
        </group>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * 0.19, 0.49, 0.02]} rotation={[0.06, 0, side * -0.08]} castShadow>
            <boxGeometry args={[0.11, 0.15, 0.12]} />
            <meshStandardMaterial color={paintAccent} metalness={0.68} roughness={0.2} />
          </mesh>
        ))}
      </group>

      <group ref={rearWheelRef} name="rearWheelAssembly" position={[0, 0.412, 0.82]}>
        <Wheel rear rubber={textures.rubber} roughness={textures.rubberRoughness} />
        <WheelAxle length={0.38} />
        <RearDiscBrake />
      </group>
      <group name="rearMudguardMount" position={[0, 0.412, 0.82]}>
        <mesh name="rearMudguard" geometry={rearMudguardGeometry} castShadow receiveShadow>
          <meshPhysicalMaterial
            color={paint}
            side={THREE.DoubleSide}
            metalness={0.72}
            roughness={0.2}
            clearcoat={1}
            clearcoatRoughness={0.08}
          />
        </mesh>
      </group>
      <mesh position={[-0.28, 0.49, 0.82]} castShadow>
        <boxGeometry args={[0.11, 0.16, 0.12]} />
        <meshStandardMaterial color={paintAccent} metalness={0.68} roughness={0.2} />
      </mesh>

      {chassisRails.map((curve, index) => (
        <mesh key={index} castShadow>
          <tubeGeometry args={[curve, 32, 0.024, 10, false]} />
          <meshStandardMaterial color="#242a31" metalness={0.82} roughness={0.28} />
        </mesh>
      ))}
      <mesh
        name="v4EngineCase"
        position={[-0.195, 0.31, -0.23]}
        castShadow
        receiveShadow
      >
        <extrudeGeometry args={[engineCaseShape, {
          depth: 0.46,
          bevelEnabled: true,
          bevelSegments: 3,
          steps: 1,
          bevelSize: 0.018,
          bevelThickness: 0.018,
        }]} />
        <meshStandardMaterial color="#333a42" metalness={0.84} roughness={0.27} />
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

      <mesh name="fuelTank" geometry={tankGeometry} castShadow receiveShadow>
        <meshPhysicalMaterial color={paint} metalness={0.72} roughness={0.2} clearcoat={1} clearcoatRoughness={0.08} />
      </mesh>
      <mesh position={[0, 0.76, 0.34]} scale={[0.92, 0.42, 0.72]} rotation={[-0.06, 0, 0]} castShadow>
        <sphereGeometry args={[0.38, 36, 24]} />
        <meshPhysicalMaterial color={paintAccent} metalness={0.72} roughness={0.18} clearcoat={1} clearcoatRoughness={0.08} />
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
          <mesh
            name={side < 0 ? 'leftSideFairing' : 'rightSideFairing'}
            position={[side * 0.25, 0.68, 0.26]}
            rotation={[0, side * Math.PI / 2, 0]}
            scale={[side, 1, 1]}
            castShadow
            receiveShadow
          >
            <extrudeGeometry args={[fairingShape, { depth: 0.065, bevelEnabled: true, bevelSegments: 3, steps: 1, bevelSize: 0.014, bevelThickness: 0.012 }]} />
            <meshPhysicalMaterial color={paint} side={THREE.DoubleSide} metalness={0.68} roughness={0.22} clearcoat={0.9} clearcoatRoughness={0.1} />
            <mesh position={[0, 0, 0.079]} renderOrder={1}>
              <shapeGeometry args={[fairingSilverStripe]} />
              <meshStandardMaterial color="#e4f2ff" metalness={0.72} roughness={0.22} side={THREE.DoubleSide} />
            </mesh>
            <mesh position={[0, 0, 0.08]} renderOrder={2}>
              <shapeGeometry args={[fairingCyanStripe]} />
              <meshStandardMaterial color="#66e4ff" metalness={0.58} roughness={0.2} emissive="#0b3145" emissiveIntensity={0.2} side={THREE.DoubleSide} />
            </mesh>
          </mesh>
          <mesh position={[side * 0.31, 0.62, -0.14]} scale={[0.025, 0.065, 0.16]}>
            <sphereGeometry args={[1, 20, 12]} />
            <meshStandardMaterial color="#090c11" roughness={0.3} metalness={0.68} />
          </mesh>
        </group>
      ))}

      <mesh name="riderSeat" geometry={seatGeometry} castShadow receiveShadow>
        <meshPhysicalMaterial color="#111318" roughness={0.66} metalness={0.04} clearcoat={0.18} clearcoatRoughness={0.52} />
      </mesh>

      {tankPinstripes.map((curve, index) => (
        <mesh key={index} renderOrder={1}>
          <tubeGeometry args={[curve, 48, 0.005, 6, false]} />
          <meshStandardMaterial color="#e4f2ff" metalness={0.72} roughness={0.22} />
        </mesh>
      ))}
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

      <group ref={steeringControlsRef} position={SUPERBIKE_RIDER_POINTS.handlebar}>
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

      {[SUPERBIKE_RIDER_POINTS.leftFootrest, SUPERBIKE_RIDER_POINTS.rightFootrest].map((point) => (
        <mesh key={point[0]} position={point} scale={[0.12, 0.025, 0.24]}>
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

      <mesh name="rearTailFairing" geometry={tailGeometry} castShadow receiveShadow>
        <meshPhysicalMaterial color={paint} metalness={0.72} roughness={0.18} clearcoat={1} clearcoatRoughness={0.08} />
      </mesh>
      <mesh position={[0, 0.91, 0.69]} scale={[0.23, 0.045, 0.035]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial ref={brakeMaterialRef} color="#ff1f38" emissive="#ff102d" emissiveIntensity={1.3} roughness={0.12} />
      </mesh>
    </group>
  );
}
