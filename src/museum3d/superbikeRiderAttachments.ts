import * as THREE from 'three';

export const SUPERBIKE_RIDER_POINTS = {
  driverSeat: [0, 0.87, 0.22],
  passengerSeat: [0, 0.87, 0.48],
  hipFromSeat: [0, 0.03, 0],
  handlebar: [0, 1.02, -0.48],
  leftGrip: [-0.38, 0.04, 0],
  rightGrip: [0.38, 0.04, 0],
  leftFootrest: [-0.42, 0.49, 0.18],
  rightFootrest: [0.42, 0.49, 0.18],
  leftFootAnchor: [-0.42, 0.5775, 0.18],
  rightFootAnchor: [0.42, 0.5775, 0.18],
} as const;

export interface BikeWorldTransform {
  x: number;
  z: number;
  yaw: number;
}

export interface BikeRiderMotion {
  speed: number;
  steering: number;
  braking: boolean;
}

export function bikeLocalPointToWorld(
  transform: BikeWorldTransform,
  point: readonly [number, number, number]
): THREE.Vector3 {
  const cosYaw = Math.cos(transform.yaw);
  const sinYaw = Math.sin(transform.yaw);
  return new THREE.Vector3(
    transform.x + point[0] * cosYaw + point[2] * sinYaw,
    point[1],
    transform.z - point[0] * sinYaw + point[2] * cosYaw
  );
}

export function bikeDismountWorldPosition(
  transform: BikeWorldTransform,
  side: -1 | 1,
  distance = 1.35
): THREE.Vector3 {
  return bikeLocalPointToWorld(transform, [side * distance, 0, 0]);
}

const _down = new THREE.Vector3(0, -1, 0);
const _targetWorld = new THREE.Vector3();
const _targetLocal = new THREE.Vector3();
const _shoulder = new THREE.Vector3();
const _direction = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _elbow = new THREE.Vector3();
const _upperDirection = new THREE.Vector3();
const _forearmDirection = new THREE.Vector3();
const _inverseUpperRotation = new THREE.Quaternion();
const _targetRotation = new THREE.Quaternion();

export function aimTwoBoneLimb(
  upper: THREE.Group,
  lower: THREE.Group,
  target: THREE.Object3D,
  upperLength: number,
  lowerLength: number,
  bendSide: number,
  blend = 1
): boolean {
  const parent = upper.parent;
  if (!parent || lower.parent !== upper || upperLength <= 0 || lowerLength <= 0) return false;

  parent.updateWorldMatrix(true, true);
  target.updateWorldMatrix(true, false);
  _targetLocal.copy(parent.worldToLocal(target.getWorldPosition(_targetWorld)));
  _shoulder.copy(upper.position);
  _direction.subVectors(_targetLocal, _shoulder);

  const maxReach = upperLength + lowerLength - 1e-5;
  const minReach = Math.abs(upperLength - lowerLength) + 1e-5;
  const distance = THREE.MathUtils.clamp(_direction.length(), minReach, maxReach);
  if (distance <= 1e-5) return false;
  _direction.normalize();

  _pole.set(bendSide, 0, 0);
  _pole.addScaledVector(_direction, -_pole.dot(_direction));
  if (_pole.lengthSq() < 1e-6) {
    _pole.set(0, 0, -1);
    _pole.addScaledVector(_direction, -_pole.dot(_direction));
  }
  _pole.normalize();

  const along = (upperLength * upperLength + distance * distance - lowerLength * lowerLength) /
    (2 * distance);
  const across = Math.sqrt(Math.max(0, upperLength * upperLength - along * along));
  _elbow.copy(_shoulder)
    .addScaledVector(_direction, along)
    .addScaledVector(_pole, across);

  _upperDirection.subVectors(_elbow, _shoulder).normalize();
  _targetRotation.setFromUnitVectors(_down, _upperDirection);
  upper.quaternion.slerp(_targetRotation, THREE.MathUtils.clamp(blend, 0, 1));

  _forearmDirection.subVectors(_targetLocal, _elbow);
  _inverseUpperRotation.copy(upper.quaternion).invert();
  _forearmDirection.applyQuaternion(_inverseUpperRotation).normalize();
  _targetRotation.setFromUnitVectors(_down, _forearmDirection);
  lower.quaternion.slerp(_targetRotation, THREE.MathUtils.clamp(blend, 0, 1));
  return true;
}
