import test from 'node:test';
import assert from 'node:assert/strict';
import { createExerciseTracker } from '../src/lib/exercise-tracker.js';

const makePose = () => Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));

function squatPose({ hipY = 0.5, kneeX = 0.5, kneeY = 0.7, ankleX = 0.5, ankleY = 0.9 } = {}) {
  const points = makePose();
  for (const index of [11, 12]) points[index] = { x: 0.5, y: 0.2, visibility: 1 };
  for (const index of [23, 24]) points[index] = { x: 0.5, y: hipY, visibility: 1 };
  points[25] = { x: kneeX, y: kneeY, visibility: 1 };
  points[27] = { x: ankleX, y: ankleY, visibility: 1 };
  // Hide the far side so the tracker uses one stable side-on leg chain.
  for (const index of [26, 28]) points[index] = { x: 0.5, y: 0.7, visibility: 0.1 };
  return points;
}

function curlPose({ flexed = false } = {}) {
  const points = makePose();
  points[11] = { x: 0.485, y: 0.3, visibility: 0.1 };
  points[12] = { x: 0.515, y: 0.3, visibility: 0.5 };
  points[23] = { x: 0.49, y: 0.6, visibility: 0.1 };
  points[24] = { x: 0.51, y: 0.6, visibility: 0.5 };
  points[13] = { x: 0.485, y: 0.45, visibility: 0.1 };
  points[15] = { x: 0.485, y: 0.62, visibility: 0.1 };
  points[14] = { x: 0.515, y: 0.45, visibility: 0.5 };
  points[16] = flexed
    ? { x: 0.645, y: 0.375, visibility: 0.5 }
    : { x: 0.515, y: 0.62, visibility: 0.5 };
  return points;
}

function tricepPose({ flexed = false, side = 'right', confidence = 1 } = {}) {
  const image = makePose();
  const world = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }));
  for (const index of [0, 2, 5, 7, 8]) image[index] = { x: 0.5, y: 0.2, visibility: 1 };
  const active = side === 'right' ? [12, 14, 16] : [11, 13, 15];
  const inactive = side === 'right' ? [11, 13, 15] : [12, 14, 16];
  image[inactive[0]] = { x: side === 'right' ? 0.4 : 0.6, y: 0.4, visibility: 1 };
  image[inactive[1]] = { x: side === 'right' ? 0.4 : 0.6, y: 0.5, visibility: 1 };
  image[inactive[2]] = { x: side === 'right' ? 0.4 : 0.6, y: 0.7, visibility: 1 };
  image[active[0]] = { x: side === 'right' ? 0.6 : 0.4, y: 0.4, visibility: confidence };
  image[active[1]] = { x: side === 'right' ? 0.6 : 0.4, y: 0.3, visibility: confidence };
  // Keep the projected image angle below the old 150° limit. World points
  // represent the actual arm extension/flexion despite this camera projection.
  image[active[2]] = {
    x: side === 'right' ? 0.72 : 0.28,
    y: 0.25,
    visibility: confidence,
  };
  world[active[0]] = { x: 0, y: 0, z: 0 };
  world[active[1]] = { x: 0, y: 1, z: 0 };
  world[active[2]] = flexed ? { x: 0.866, y: 0.5, z: 0 } : { x: 0, y: 2, z: 0 };
  return { image, world };
}

test('squat counts a hip drop, not a knee bend or hop', () => {
  const tracker = createExerciseTracker('squat');
  tracker.setFrameSize(480, 480);
  const stand = squatPose();
  tracker.update(stand);
  tracker.update(stand);

  // A one-leg bend with the hips held high must not establish the bottom.
  const legBend = squatPose({ kneeX: 0.3, kneeY: 0.7 });
  tracker.update(legBend);
  tracker.update(legBend);
  tracker.update(stand);
  tracker.update(stand);
  assert.equal(tracker.reps, 0);

  // A hop lifts the ankle, even if the tracked knee folds sharply.
  const hop = squatPose({ kneeX: 0.3, kneeY: 0.65, ankleY: 0.8 });
  tracker.update(hop);
  tracker.update(hop);
  tracker.update(stand);
  tracker.update(stand);
  assert.equal(tracker.reps, 0);

  // A real squat lowers the hip substantially while the ankle remains planted.
  const deepSquat = squatPose({ hipY: 0.65, kneeX: 0.3, kneeY: 0.75 });
  tracker.update(deepSquat);
  tracker.update(deepSquat);
  tracker.update(stand);
  tracker.update(stand);
  assert.equal(tracker.reps, 1);
});

test('squat does not confirm a one-frame knee-angle spike', () => {
  const tracker = createExerciseTracker('squat');
  tracker.setFrameSize(480, 480);
  const stand = squatPose();
  tracker.update(stand);
  tracker.update(stand);
  tracker.update(squatPose({ hipY: 0.65, kneeX: 0.3, kneeY: 0.75 }));
  tracker.update(stand);
  tracker.update(stand);
  assert.equal(tracker.reps, 0);
});

test('side-on curl counts one visible arm with moderate landmark confidence', () => {
  const tracker = createExerciseTracker('curl');
  tracker.setFrameSize(480, 480);
  const extended = curlPose();
  // The view classifier needs four frames, then the arm endpoint needs three
  // confirmed extension frames before a cycle can begin.
  for (let frame = 0; frame < 7; frame += 1) tracker.update(extended);
  const flexed = curlPose({ flexed: true });
  for (let frame = 0; frame < 3; frame += 1) tracker.update(flexed);
  let state;
  for (let frame = 0; frame < 3; frame += 1) state = tracker.update(extended);
  assert.equal(tracker.reps, 1);
  assert.equal(tracker.rightReps, 1);
  assert.doesNotMatch(state.cue, /both elbows|both arms/i);
});

test('overhead tricep extension uses world angle and locks the raised arm', () => {
  const tracker = createExerciseTracker('tricep');
  tracker.setFrameSize(480, 480);
  const extended = tricepPose();
  let state;
  for (let frame = 0; frame < 3; frame += 1) state = tracker.update(extended.image, extended.world);
  assert.equal(state.degrees, 180);

  const flexed = tricepPose({ flexed: true });
  for (let frame = 0; frame < 3; frame += 1) state = tracker.update(flexed.image, flexed.world);
  assert.equal(state.phase, 'Extend overhead');
  assert.equal(state.degrees, 60);

  for (let frame = 0; frame < 3; frame += 1) state = tracker.update(extended.image, extended.world);
  assert.equal(state.reps, 1);

  // A dropped side-view pose must release the side lock before the next cycle.
  tracker.update(null);
  const sideExtended = tricepPose({ side: 'left', confidence: 0.3 });
  for (let frame = 0; frame < 3; frame += 1) state = tracker.update(sideExtended.image, sideExtended.world);
  const sideFlexed = tricepPose({ flexed: true, side: 'left', confidence: 0.3 });
  for (let frame = 0; frame < 3; frame += 1) state = tracker.update(sideFlexed.image, sideFlexed.world);
  for (let frame = 0; frame < 3; frame += 1) state = tracker.update(sideExtended.image, sideExtended.world);
  assert.equal(state.reps, 2);
});
