import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWorld, createWorld, DEFAULT_BOUNDS, setWorldSpeed, validateSpeed, worldSnapshot } from '../dist/physics.js';

function assertInside(world) {
  const { bounds } = world;
  for (const object of world.objects) {
    assert.ok(Math.abs(object.x) <= bounds.halfWidth - bounds.radius + 0.0001);
    assert.ok(Math.abs(object.y) <= bounds.halfHeight - bounds.radius + 0.0001);
    assert.ok(Math.abs(object.z) <= bounds.halfDepth - bounds.radius + 0.0001);
    assert.ok(Object.values(object).every(Number.isFinite));
  }
}

test('initial layouts are deterministic and separated in world and screen coordinates', () => {
  const first = createWorld({ seed: 12345 });
  assert.deepEqual(first, createWorld({ seed: 12345 }));
  assert.equal(first.objects.length, 8);
  for (let left = 0; left < 7; left += 1) {
    for (let right = left + 1; right < 8; right += 1) {
      const a = first.objects[left];
      const b = first.objects[right];
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > DEFAULT_BOUNDS.radius * 2.8);
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > DEFAULT_BOUNDS.radius * 2.3);
    }
  }
});

test('fixed simulation produces equivalent positions at 30 and 120 display frames per second', () => {
  const slow = createWorld({ seed: 325, speed: 2 });
  const fast = createWorld({ seed: 325, speed: 2 });
  for (let frame = 0; frame < 30 * 20; frame += 1) advanceWorld(slow, 1 / 30);
  for (let frame = 0; frame < 120 * 20; frame += 1) advanceWorld(fast, 1 / 120);
  assert.deepEqual(slow.objects, fast.objects);
  assert.equal(slow.elapsed, fast.elapsed);
});

test('high speed simulation keeps every sphere inside bounds without overlaps', () => {
  const world = createWorld({ seed: 98235, speed: 4 });
  for (let frame = 0; frame < 60 * 60; frame += 1) {
    advanceWorld(world, 1 / 60);
    assertInside(world);
    for (let left = 0; left < 7; left += 1) {
      for (let right = left + 1; right < 8; right += 1) {
        const a = world.objects[left];
        const b = world.objects[right];
        assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) >= world.bounds.radius * 2 - 0.003);
      }
    }
  }
});

test('head-on equal-mass spheres exchange velocity without passing through each other', () => {
  const world = createWorld({ count: 2 });
  world.objects = [
    { id: 0, x: -0.43, y: 0, z: 0, vx: 1, vy: 0, vz: 0 },
    { id: 1, x: 0.43, y: 0, z: 0, vx: -1, vy: 0, vz: 0 }
  ];
  advanceWorld(world, 0.1);
  assert.ok(world.objects[0].vx < 0);
  assert.ok(world.objects[1].vx > 0);
  assert.ok(world.objects[0].x < world.objects[1].x);
});

test('a sphere reflects from a wall and speed adjustments preserve direction', () => {
  const world = createWorld({ count: 1, speed: 1 });
  world.objects[0] = { id: 0, x: 5.17, y: 0, z: 0, vx: 2.2, vy: 0, vz: 0 };
  advanceWorld(world, 0.1);
  assert.ok(world.objects[0].vx < 0);
  const before = world.objects[0].vx;
  setWorldSpeed(world, 2);
  assert.equal(world.objects[0].vx, before * 2);
  assert.equal(world.speed, 2);
  assertInside(world);
});

test('snapshots are copies and invalid controls never alter the world', () => {
  const world = createWorld();
  const before = worldSnapshot(world);
  const snapshot = worldSnapshot(world);
  snapshot.objects[0].x = 999;
  assert.deepEqual(worldSnapshot(world), before);
  for (const speed of [0, 4.1, NaN, Infinity, '1']) {
    assert.throws(() => validateSpeed(speed));
    assert.throws(() => setWorldSpeed(world, speed));
  }
  for (const duration of [-1, NaN, Infinity, 61, '1']) assert.throws(() => advanceWorld(world, duration));
  assert.deepEqual(worldSnapshot(world), before);
  assert.throws(() => createWorld({ count: 0 }));
  assert.throws(() => createWorld({ count: 8.5 }));
  assert.throws(() => createWorld({ seed: NaN }));
});
