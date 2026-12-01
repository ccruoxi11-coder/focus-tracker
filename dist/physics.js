export const DEFAULT_BOUNDS = Object.freeze({
  halfWidth: 5.6,
  halfHeight: 3.1,
  halfDepth: 2.35,
  radius: 0.42
});

const FIXED_STEP = 1 / 120;
const UNITS_PER_SPEED = 2.2;

export function validateSpeed(speed) {
  if (!Number.isFinite(speed) || speed < 0.1 || speed > 4) {
    throw new RangeError('Speed must be between 0.1 and 4.0.');
  }
  return speed;
}

export function createRandom(seed) {
  if (!Number.isSafeInteger(seed)) throw new TypeError('The random seed must be an integer.');
  let state = seed >>> 0;
  return function random() {
    state += 0x6D2B79F5;
    let value = state;
    value = Math.imul(value ^ value >>> 15, value | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

export function createWorld({ seed = 1, count = 8, speed = 1 } = {}) {
  if (!Number.isInteger(count) || count < 1 || count > 16) {
    throw new RangeError('Choose a whole number of spheres between 1 and 16.');
  }
  validateSpeed(speed);
  const random = createRandom(seed);
  const bounds = { ...DEFAULT_BOUNDS };
  const objects = [];
  const minimumDistance = bounds.radius * 2.8;
  for (let id = 0; id < count; id += 1) {
    let candidate = null;
    for (let attempt = 0; attempt < 500; attempt += 1) {
      const x = (random() * 2 - 1) * (bounds.halfWidth - bounds.radius - 0.35);
      const y = (random() * 2 - 1) * (bounds.halfHeight - bounds.radius - 0.25);
      const z = (random() * 2 - 1) * (bounds.halfDepth - bounds.radius - 0.15);
      const separated = objects.every(object => {
        const distance = Math.hypot(object.x - x, object.y - y, object.z - z);
        const projectedDistance = Math.hypot(object.x - x, object.y - y);
        return distance > minimumDistance && projectedDistance > bounds.radius * 2.3;
      });
      if (separated) { candidate = { x, y, z }; break; }
    }
    if (!candidate) throw new Error('Unable to place spheres without overlap. Restart this round.');
    const azimuth = random() * Math.PI * 2;
    const height = random() * 1.4 - 0.7;
    const horizontal = Math.sqrt(1 - height * height);
    const magnitude = speed * UNITS_PER_SPEED;
    objects.push({
      id,
      ...candidate,
      vx: Math.cos(azimuth) * horizontal * magnitude,
      vy: Math.sin(azimuth) * horizontal * magnitude,
      vz: height * magnitude
    });
  }
  return { bounds, objects, speed, accumulator: 0, elapsed: 0 };
}

export function setWorldSpeed(world, speed) {
  validateSpeed(speed);
  const factor = speed / world.speed;
  for (const object of world.objects) {
    object.vx *= factor;
    object.vy *= factor;
    object.vz *= factor;
  }
  world.speed = speed;
}

function reflectBoundary(object, positionKey, velocityKey, limit) {
  if (object[positionKey] > limit) {
    object[positionKey] = limit - (object[positionKey] - limit);
    object[velocityKey] = -Math.abs(object[velocityKey]);
  } else if (object[positionKey] < -limit) {
    object[positionKey] = -limit + (-limit - object[positionKey]);
    object[velocityKey] = Math.abs(object[velocityKey]);
  }
}

function constrain(object, bounds) {
  reflectBoundary(object, 'x', 'vx', bounds.halfWidth - bounds.radius);
  reflectBoundary(object, 'y', 'vy', bounds.halfHeight - bounds.radius);
  reflectBoundary(object, 'z', 'vz', bounds.halfDepth - bounds.radius);
}

function collide(left, right, diameter) {
  const dx = right.x - left.x;
  const dy = right.y - left.y;
  const dz = right.z - left.z;
  const squaredDistance = dx * dx + dy * dy + dz * dz;
  if (squaredDistance >= diameter * diameter) return;
  const distance = Math.sqrt(squaredDistance);
  const nx = distance > 0.000001 ? dx / distance : 1;
  const ny = distance > 0.000001 ? dy / distance : 0;
  const nz = distance > 0.000001 ? dz / distance : 0;
  const correction = (diameter - distance + 0.00001) / 2;
  left.x -= nx * correction;
  left.y -= ny * correction;
  left.z -= nz * correction;
  right.x += nx * correction;
  right.y += ny * correction;
  right.z += nz * correction;
  const approach = (right.vx - left.vx) * nx + (right.vy - left.vy) * ny + (right.vz - left.vz) * nz;
  if (approach >= 0) return;
  left.vx += approach * nx;
  left.vy += approach * ny;
  left.vz += approach * nz;
  right.vx -= approach * nx;
  right.vy -= approach * ny;
  right.vz -= approach * nz;
}

function fixedStep(world) {
  const { objects, bounds } = world;
  for (const object of objects) {
    object.x += object.vx * FIXED_STEP;
    object.y += object.vy * FIXED_STEP;
    object.z += object.vz * FIXED_STEP;
    constrain(object, bounds);
  }
  for (let pass = 0; pass < 3; pass += 1) {
    for (let left = 0; left < objects.length - 1; left += 1) {
      for (let right = left + 1; right < objects.length; right += 1) {
        collide(objects[left], objects[right], bounds.radius * 2);
      }
    }
    for (const object of objects) constrain(object, bounds);
  }
  world.elapsed += FIXED_STEP;
}

export function advanceWorld(world, seconds) {
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > 60) {
    throw new RangeError('Animation time must be a number between 0 and 60 seconds.');
  }
  world.accumulator += seconds;
  while (world.accumulator + 0.0000000001 >= FIXED_STEP) {
    fixedStep(world);
    world.accumulator -= FIXED_STEP;
  }
  world.accumulator = Math.max(0, world.accumulator);
  return world;
}

export function worldSnapshot(world) {
  return {
    speed: world.speed,
    elapsed: world.elapsed,
    objects: world.objects.map(object => ({ ...object }))
  };
}
