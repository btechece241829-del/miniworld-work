export interface SuperbikePhysicsState {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  steering: number;
  wheelRotation: number;
  brakeOn: boolean;
}

export interface SuperbikeControls {
  accelerate: boolean;
  reverse: boolean;
  steer: number;
  emergencyBrake: boolean;
  boost: boolean;
  engineOn: boolean;
}

export const SUPERBIKE_WHEEL_RADIUS = 0.412;

const MAX_FORWARD_SPEED = 16;
const MAX_BOOST_SPEED = 22;
const MAX_REVERSE_SPEED = 5;
const WHEELBASE = 1.7;

function moveTowards(value: number, target: number, maxDelta: number) {
  if (Math.abs(target - value) <= maxDelta) return target;
  return value + Math.sign(target - value) * maxDelta;
}

export function stepSuperbikePhysics(
  state: SuperbikePhysicsState,
  controls: SuperbikeControls,
  deltaSeconds: number,
  isBlocked: (x: number, z: number) => boolean
): SuperbikePhysicsState {
  const dt = Number.isFinite(deltaSeconds)
    ? Math.max(0, Math.min(0.05, deltaSeconds))
    : 0;
  if (dt === 0) return { ...state };

  let speed = state.speed;
  let brakeOn = false;
  const conflictingThrottle = controls.accelerate && controls.reverse;
  const accelerating = controls.engineOn && controls.accelerate && !controls.reverse;
  const reversing = controls.engineOn && controls.reverse && !controls.accelerate;

  if (controls.emergencyBrake || conflictingThrottle) {
    brakeOn = Math.abs(speed) > 0.08;
    speed = moveTowards(speed, 0, (controls.emergencyBrake ? 20 : 13) * dt);
  } else if (accelerating) {
    if (speed < -0.08) {
      brakeOn = true;
      speed = moveTowards(speed, 0, 12 * dt);
    } else {
      const target = controls.boost ? MAX_BOOST_SPEED : MAX_FORWARD_SPEED;
      speed = moveTowards(speed, target, (controls.boost ? 8.5 : 5.5) * dt);
    }
  } else if (reversing) {
    if (speed > 0.08) {
      brakeOn = true;
      speed = moveTowards(speed, 0, 12 * dt);
    } else {
      speed = moveTowards(speed, -MAX_REVERSE_SPEED, 3.8 * dt);
    }
  } else {
    speed = moveTowards(speed, 0, 1.35 * dt);
  }

  const speedFraction = Math.min(1, Math.abs(speed) / MAX_BOOST_SPEED);
  const maxSteerAngle = 0.48 * (1 - speedFraction * 0.38);
  const steerInput = controls.engineOn
    ? Math.max(-1, Math.min(1, controls.steer))
    : 0;
  const targetSteer = steerInput * maxSteerAngle;
  const steerAlpha = 1 - Math.exp(-8.5 * dt);
  const steering = state.steering + (targetSteer - state.steering) * steerAlpha;
  const yawRate = (speed / WHEELBASE) * Math.tan(steering) * 0.64;
  const yaw = state.yaw + yawRate * dt;
  const targetX = state.x - Math.sin(yaw) * speed * dt;
  const targetZ = state.z - Math.cos(yaw) * speed * dt;
  const distance = Math.hypot(targetX - state.x, targetZ - state.z);
  const steps = Math.max(1, Math.min(10, Math.ceil(distance / 0.24)));
  let x = state.x;
  let z = state.z;
  let blocked = false;

  for (let step = 0; step < steps; step += 1) {
    const nextX = state.x + ((targetX - state.x) * (step + 1)) / steps;
    const nextZ = state.z + ((targetZ - state.z) * (step + 1)) / steps;
    if (isBlocked(nextX, nextZ)) {
      blocked = true;
      break;
    }
    x = nextX;
    z = nextZ;
  }

  if (blocked) {
    speed = moveTowards(speed, 0, 16 * dt);
    brakeOn = true;
  }

  const travelled = Math.hypot(x - state.x, z - state.z);
  const turnFraction = distance > 1e-5 ? travelled / distance : 0;
  return {
    x,
    z,
    yaw: state.yaw + yawRate * dt * turnFraction,
    speed,
    steering,
    wheelRotation:
      state.wheelRotation +
      (travelled * Math.sign(state.speed || speed || 1)) / SUPERBIKE_WHEEL_RADIUS,
    brakeOn,
  };
}
