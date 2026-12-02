/**
 * Browser pose-to-repetition rules used only by pose.worker.js. The worker
 * supplies MediaPipe image/world landmarks and frame dimensions; this module
 * returns counters, phase, cue, and angle data to monitor.js, which reports it
 * to the Svelte session controller. It owns no camera, DOM, or persistence code.
 */
const ARMS = {
  left: { shoulder: 11, elbow: 13, wrist: 15, hip: 23 },
  right: { shoulder: 12, elbow: 14, wrist: 16, hip: 24 },
};

const SQUAT_SIDES = {
  left: { shoulder: 11, hip: 23, knee: 25, ankle: 27 },
  right: { shoulder: 12, hip: 24, knee: 26, ankle: 28 },
};

const valid = (point) => point && Number.isFinite(point.x) && Number.isFinite(point.y);
const confidence = (point) => point?.visibility ?? 1;
const strictConfidence = (point) => Number.isFinite(point?.visibility) ? point.visibility : 0;
const CURL_MIN_CONFIDENCE = 0.65;
const CURL_SIDE_MIN_CONFIDENCE = 0.45;
const TRICEP_MIN_CONFIDENCE = 0.25;
const CURL_FLEXED_DEGREES = 70;
const CURL_EXTENDED_DEGREES = 145;
// MediaPipe Pose exposes a wrist point rather than a palm-center landmark.
const CURL_START_BELOW_MARGIN = 0.015;
const SQUAT_MIN_HIP_DROP = 0.12;
const SQUAT_MAX_ANKLE_LIFT = 0.07;

function angle(a, b, c, aspect) {
  // Image-space angle corrects x for frame aspect ratio so joints are not
  // distorted by normalized coordinates; null signals unusable geometry.
  if (!valid(a) || !valid(b) || !valid(c)) return null;
  const ax = (a.x - b.x) * aspect;
  const ay = a.y - b.y;
  const cx = (c.x - b.x) * aspect;
  const cy = c.y - b.y;
  const denom = Math.hypot(ax, ay) * Math.hypot(cx, cy);
  if (!denom) return null;
  const cosine = Math.min(1, Math.max(-1, (ax * cx + ay * cy) / denom));
  return Math.acos(cosine) * 180 / Math.PI;
}

function valid3D(point) {
  /** World landmarks are preferred for side views only when all XYZ values exist. */
  return valid(point) && Number.isFinite(point.z);
}

function angle3D(a, b, c) {
  /** Measure the elbow in world space to reduce side-view projection errors. */
  if (!valid3D(a) || !valid3D(b) || !valid3D(c)) return null;
  const ax = a.x - b.x;
  const ay = a.y - b.y;
  const az = a.z - b.z;
  const cx = c.x - b.x;
  const cy = c.y - b.y;
  const cz = c.z - b.z;
  const denom = Math.hypot(ax, ay, az) * Math.hypot(cx, cy, cz);
  if (!denom) return null;
  const cosine = Math.min(1, Math.max(-1, (ax * cx + ay * cy + az * cz) / denom));
  return Math.acos(cosine) * 180 / Math.PI;
}

function distance3D(a, b) {
  /** Used to compare anatomical shoulder-to-elbow pairings in 3D. */
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function updateCameraView(state, landmarks, aspect) {
  /** Hysteresis avoids switching front/side measurement mode on one noisy frame. */
  const visibleTorsoSides = [
    { shoulder: 11, hip: 23 },
    { shoulder: 12, hip: 24 },
  ].filter(({ shoulder, hip }) => visible(landmarks, [shoulder, hip], 0.35));
  if (!visibleTorsoSides.length) return state.mode;
  const shoulders = visible(landmarks, [11, 12], 0.35)
    ? center(landmarks[11], landmarks[12])
    : landmarks[visibleTorsoSides[0].shoulder];
  const hips = visible(landmarks, [23, 24], 0.35)
    ? center(landmarks[23], landmarks[24])
    : landmarks[visibleTorsoSides[0].hip];
  // An occluded far shoulder is common in profile. Treat the single visible
  // shoulder/hip line as a side view instead of staying stuck in front mode.
  const shoulderSpan = visible(landmarks, [11, 12], 0.35)
    ? Math.hypot(
      (landmarks[11].x - landmarks[12].x) * aspect,
      landmarks[11].y - landmarks[12].y,
    )
    : 0;
  const torsoLength = Math.hypot(
    (shoulders.x - hips.x) * aspect,
    hips.y - shoulders.y,
  );
  if (torsoLength < 0.05) return state.mode;

  const widthRatio = shoulderSpan / torsoLength;
  const candidate = widthRatio < 0.25 ? 'side' : widthRatio > 0.38 ? 'front' : null;
  if (!candidate) {
    state.candidate = null;
    state.candidateFrames = 0;
    return state.mode;
  }
  if (candidate === state.candidate) state.candidateFrames += 1;
  else {
    state.candidate = candidate;
    state.candidateFrames = 1;
  }
  // Require four consistent observations before changing the current view.
  if (state.candidateFrames >= 4) state.mode = candidate;
  return state.mode;
}

function updateArmPairing(state, imageLandmarks, worldLandmarks, aspect, cameraView) {
  /** Detect crossed landmark identity in side views and debounce the correction. */
  if (cameraView !== 'side') {
    state.mode = 'direct';
    state.candidate = null;
    state.candidateFrames = 0;
    return state.mode;
  }
  if (!visible(imageLandmarks, [11, 12, 13, 14], 0.45)) {
    state.candidate = null;
    state.candidateFrames = 0;
    return state.mode;
  }

  const useWorld = [11, 12, 13, 14].every((index) => valid3D(worldLandmarks?.[index]));
  const point = (index) => useWorld
    ? worldLandmarks[index]
    : { x: imageLandmarks[index].x * aspect, y: imageLandmarks[index].y, z: 0 };
  const leftShoulder = point(11);
  const rightShoulder = point(12);
  const leftElbow = point(13);
  const rightElbow = point(14);
  const sameCost = distance3D(leftShoulder, leftElbow) + distance3D(rightShoulder, rightElbow);
  const crossedCost = distance3D(leftShoulder, rightElbow) + distance3D(rightShoulder, leftElbow);
  const shoulderSeparation = distance3D(leftShoulder, rightShoulder);
  const advantage = Math.max(0.025, shoulderSeparation * 0.15);
  const candidate = crossedCost + advantage < sameCost
    ? 'swapped'
    : sameCost + advantage < crossedCost ? 'direct' : null;

  if (!candidate) {
    state.candidate = null;
    state.candidateFrames = 0;
    return state.mode;
  }
  if (candidate === state.candidate) state.candidateFrames += 1;
  else {
    state.candidate = candidate;
    state.candidateFrames = 1;
  }
  // A three-frame confirmation prevents one bad pose from swapping the arms.
  if (state.candidateFrames >= 3) state.mode = candidate;
  return state.mode;
}

function center(a, b) {
  /** Midpoint helper for the torso reference used by curl sway checks. */
  if (!valid(a) || !valid(b)) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function torso(landmarks, aspect) {
  /** Build a hip-anchored torso baseline; arm movement should not move its origin. */
  const shoulders = center(landmarks[11], landmarks[12]);
  const hips = center(landmarks[23], landmarks[24]);
  if (!shoulders || !hips) return null;
  const dx = (shoulders.x - hips.x) * aspect;
  const dy = hips.y - shoulders.y;
  return {
    center: { x: hips.x * aspect, y: hips.y },
    length: Math.hypot(dx, dy),
    tilt: Math.atan2(dx, dy) * 180 / Math.PI,
  };
}

function visible(landmarks, indexes, limit = 0.35) {
  /** Require every landmark in a body chain to be valid and above confidence. */
  return indexes.every((index) => valid(landmarks[index]) && confidence(landmarks[index]) >= limit);
}

function visibleCurlChain(landmarks, indexes, minimumConfidence = CURL_MIN_CONFIDENCE) {
  /** Curl tracking uses stricter confidence and in-frame bounds than drawing. */
  return indexes.every((index) => {
    const point = landmarks[index];
    return valid(point)
      && strictConfidence(point) >= minimumConfidence
      && point.x >= 0 && point.x <= 1
      && point.y >= 0 && point.y <= 1;
  });
}

function makeArm() {
  /** Initialize one arm's independent repetition cycle and debounce state. */
  return { reps: 0, endpoint: null, active: false, bent: false, valid: true, origin: null, candidate: null, candidateFrames: 0 };
}

function resetArmCycle(state) {
  /** Forget an incomplete cycle after occlusion without erasing its rep count. */
  state.endpoint = null;
  state.active = false;
  state.bent = false;
  state.valid = false;
  state.origin = null;
  state.candidate = null;
  state.candidateFrames = 0;
}

function observeArm(state, rawAngle, low, high, reference, confirm = 2, trackTorso = true) {
  /** Advance a confirmed high-flex-high cycle and optionally gate it on torso stability. */
  const candidate = rawAngle <= low ? 'flexed' : rawAngle >= high ? 'extended' : null;
  if (candidate === state.candidate) state.candidateFrames += 1;
  else {
    state.candidate = candidate;
    state.candidateFrames = candidate ? 1 : 0;
  }
  // Intermediate angles reset endpoint confirmation, filtering landmark jitter.
  if (!candidate || state.candidateFrames < confirm) return null;

  if (state.endpoint === null) {
    if (candidate === 'extended') {
      state.endpoint = 'extended';
      state.active = true;
      state.bent = false;
      state.valid = !trackTorso || Boolean(reference?.length > 0);
      state.origin = trackTorso ? reference : null;
    }
    return null;
  }

  // Once a cycle begins, any excessive drift invalidates only that cycle.
  if (trackTorso && state.active && state.origin && reference) {
    const dx = (reference.center.x - state.origin.center.x) * 1;
    const dy = reference.center.y - state.origin.center.y;
    const drift = Math.hypot(dx, dy);
    if (drift > 0.25 * state.origin.length || Math.abs(reference.tilt - state.origin.tilt) > 20) {
      state.valid = false;
    }
  } else if (trackTorso && state.active) {
    state.valid = false;
  }

  if (state.endpoint === 'extended' && candidate === 'flexed') {
    state.endpoint = 'flexed';
    state.bent = true;
    return null;
  }
  if (state.endpoint === 'flexed' && candidate === 'extended') {
    const completed = state.bent && state.valid;
    if (completed) state.reps += 1;
    state.endpoint = 'extended';
    state.bent = false;
    state.active = true;
    state.valid = !trackTorso || Boolean(reference?.length > 0);
    state.origin = trackTorso ? reference : null;
    return completed ? 'counted' : state.valid ? 'invalid-cycle' : null;
  }
  return null;
}

export function createExerciseTracker(exerciseId) {
  /**
   * Create state for one exercise. update() is called once per worker frame;
   * it selects exercise-specific rules and returns a UI-neutral status object.
   * Curl counts arms independently, tricep locks one visible raised arm, and
   * squat locks one side through a stable bottom-to-standing cycle.
   */
  const arms = { left: makeArm(), right: makeArm() };
  let squat = {
    endpoint: null, bent: false, reps: 0, candidate: null, frames: 0, side: null,
    standingHipY: null, standingAnkleY: null, standingLegLength: null,
  };
  let tricep = { endpoint: null, bent: false, reps: 0, candidate: null, candidateFrames: 0, side: null };
  let frameWidth = 640;
  let frameHeight = 480;
  let lastReps = 0;
  const armPairing = { mode: 'direct', candidate: null, candidateFrames: 0 };
  const cameraView = { mode: 'front', candidate: null, candidateFrames: 0 };

  const output = (reps, phase, cue, degrees = null, extra = {}) => {
    lastReps = reps;
    return { reps, phase, cue, degrees: Number.isFinite(degrees) ? Math.round(degrees) : null, ...extra };
  };

  return {
    get reps() { return lastReps; },
    get leftReps() { return arms.left.reps; },
    get rightReps() { return arms.right.reps; },
    setFrameSize(width, height) { frameWidth = width; frameHeight = height; },
    update(landmarks, worldLandmarks = null) {
      // Convert normalized x distances to frame proportions before geometry.
      const aspect = frameWidth / Math.max(1, frameHeight);
      if (!landmarks?.length) {
        if (exerciseId === 'curl') Object.values(arms).forEach(resetArmCycle);
        if (exerciseId === 'squat') {
          squat.endpoint = null;
          squat.bent = false;
          squat.candidate = null;
          squat.frames = 0;
          squat.side = null;
          squat.standingHipY = null;
          squat.standingAnkleY = null;
          squat.standingLegLength = null;
        }
        if (exerciseId === 'tricep') {
          tricep.endpoint = null;
          tricep.bent = false;
          tricep.active = false;
          tricep.valid = true;
          tricep.candidate = null;
          tricep.candidateFrames = 0;
          tricep.side = null;
        }
        return output(lastReps, 'Find your position', 'Step fully into the camera view');
      }

      if (exerciseId === 'curl') {
        const base = torso(landmarks, aspect);
        const view = updateCameraView(cameraView, landmarks, aspect);
        const pairing = updateArmPairing(armPairing, landmarks, worldLandmarks, aspect, view);
        let angleReadout = null;
        let counted = false;
        let rejected = false;
        let visibleArms = 0;
        let waitingForLoweredStart = false;
        let palmAboveElbow = false;
        // Evaluate left/right separately so each arm can complete its own cycle.
        for (const [side, ids] of Object.entries(ARMS)) {
          const otherIds = ARMS[side === 'left' ? 'right' : 'left'];
          const elbowIndex = pairing === 'swapped' ? otherIds.elbow : ids.elbow;
          const wristIndex = pairing === 'swapped' ? otherIds.wrist : ids.wrist;
          const chain = [ids.shoulder, elbowIndex, wristIndex];
          const arm = arms[side];
          const confidenceLimit = view === 'side' ? CURL_SIDE_MIN_CONFIDENCE : CURL_MIN_CONFIDENCE;
          if (!visibleCurlChain(landmarks, chain, confidenceLimit)) {
            resetArmCycle(arm);
            continue;
          }
          visibleArms += 1;
          const imageAngle = angle(landmarks[ids.shoulder], landmarks[elbowIndex], landmarks[wristIndex], aspect);
          const spatialAngle = angle3D(worldLandmarks?.[ids.shoulder], worldLandmarks?.[elbowIndex], worldLandmarks?.[wristIndex]);
          const measured = view === 'side' ? spatialAngle ?? imageAngle : imageAngle ?? spatialAngle;
          if (measured === null) {
            resetArmCycle(arm);
            continue;
          }
          // Alternating curls often leave one arm extended while the other
          // moves. Show the more-flexed visible arm so the UI angle follows
          // the active curl instead of whichever side was iterated first.
          angleReadout = angleReadout === null ? measured : Math.min(angleReadout, measured);
          const wristBelowElbow = landmarks[wristIndex].y >= landmarks[elbowIndex].y + CURL_START_BELOW_MARGIN;
          if (arm.endpoint === 'extended' && measured > CURL_FLEXED_DEGREES && !wristBelowElbow) {
            arm.valid = false;
            palmAboveElbow = true;
          }
          if (measured >= CURL_EXTENDED_DEGREES && !wristBelowElbow) {
            if (arm.endpoint === null) waitingForLoweredStart = true;
            else palmAboveElbow = true;
            arm.candidate = null;
            arm.candidateFrames = 0;
            continue;
          }
          const result = observeArm(arm, measured, CURL_FLEXED_DEGREES, CURL_EXTENDED_DEGREES, base, 3);
          counted ||= result === 'counted';
          rejected ||= result === 'invalid-cycle';
        }
        const reps = arms.left.reps + arms.right.reps;
        const anyBent = arms.left.endpoint === 'flexed' || arms.right.endpoint === 'flexed';
        const phase = counted ? 'Rep complete' : anyBent ? 'Lower with control' : 'Ready';
        const cue = rejected
          ? 'Keep your torso steady'
          : visibleArms === 0 ? 'Keep one shoulder, elbow, and wrist visible to the camera'
            : waitingForLoweredStart ? 'Start with your hands below your elbows and arms extended'
              : palmAboveElbow ? 'Keep your palm below your elbow until the curl reaches 70°'
                : anyBent ? 'Lower with control; finish at 145° extension'
                  : 'Curl to 70° or less, then extend fully';
        return output(reps, phase, cue, angleReadout, { leftReps: arms.left.reps, rightReps: arms.right.reps });
      }

      if (exerciseId === 'tricep') {
        const headPoints = [0, 2, 5, 7, 8].map((i) => landmarks[i]).filter(valid);
        if (!headPoints.length) return output(tricep.reps, 'Find your position', 'Keep your head and arm in view');
        let selected = null;
        // Before a cycle starts, prefer the arm actually raised overhead. Once
        // it reaches extension, lock that side so the other arm cannot steal it.
        for (const [side, ids] of Object.entries(ARMS)) {
          if (tricep.side && side !== tricep.side) continue;
          const chain = [ids.shoulder, ids.elbow, ids.wrist];
          if (!visible(landmarks, chain, TRICEP_MIN_CONFIDENCE)) continue;
          const score = Math.min(...chain.map((i) => confidence(landmarks[i])));
          const raised = landmarks[ids.elbow].y <= landmarks[ids.shoulder].y + 0.02;
          if (!selected || (raised && !selected.raised) || (raised === selected.raised && score > selected.score)) {
            selected = { side, ids, score, raised };
          }
        }
        if (!selected) {
          if (tricep.active) tricep.valid = false;
          return output(tricep.reps, 'Find your position', 'Keep one arm visible above your head');
        }
        const { ids } = selected;
        if (!selected.raised) {
          if (tricep.active) tricep.valid = false;
          return output(tricep.reps, 'Raise your elbow', 'Keep your elbow above your shoulder');
        }
        const measured = angle3D(
          worldLandmarks?.[ids.shoulder],
          worldLandmarks?.[ids.elbow],
          worldLandmarks?.[ids.wrist],
        ) ?? angle(landmarks[ids.shoulder], landmarks[ids.elbow], landmarks[ids.wrist], aspect);
        if (measured === null) return output(tricep.reps, 'Find your position', 'Keep your elbow and wrist in view');
        const result = observeArm(tricep, measured, 100, 150, null, 3, false);
        if (!tricep.side && tricep.endpoint === 'extended') tricep.side = selected.side;
        const phase = result === 'counted' ? 'Rep complete' : tricep.endpoint === 'flexed' ? 'Extend overhead' : 'Ready';
        return output(tricep.reps, phase, tricep.endpoint === 'flexed' ? 'Straighten your arm overhead' : 'Bend your elbow with control', measured);
      }

      let selected = null;
      // Select the more visible side once, then retain it until the cycle ends.
      for (const [side, ids] of Object.entries(SQUAT_SIDES)) {
        if (squat.side && side !== squat.side) continue;
        const chain = [ids.shoulder, ids.hip, ids.knee, ids.ankle];
        if (!visible(landmarks, chain, 0.35)) continue;
        const score = Math.min(...chain.map((i) => confidence(landmarks[i])));
        if (!selected || score > selected.score) selected = { side, ids, score };
      }
      if (!selected) {
        squat.endpoint = null;
        squat.bent = false;
        squat.candidate = null;
        squat.frames = 0;
        squat.side = null;
        squat.standingHipY = null;
        squat.standingAnkleY = null;
        squat.standingLegLength = null;
        return output(squat.reps, 'Turn side-on', 'Keep your shoulder, hip and ankle in view');
      }
      squat.side ??= selected.side;
      const { ids } = selected;
      const kneeAngle = angle(landmarks[ids.hip], landmarks[ids.knee], landmarks[ids.ankle], aspect);
      const trunkTilt = angleFromVertical(landmarks[ids.shoulder], landmarks[ids.hip], aspect);
      if (kneeAngle === null) {
        squat.candidate = null;
        squat.frames = 0;
        return output(squat.reps, 'Find your position', 'Keep your knees and ankles in view');
      }
      if (trunkTilt !== null && trunkTilt > 55) {
        squat.candidate = null;
        squat.frames = 0;
        return output(squat.reps, 'Keep your chest lifted', 'Stand tall and sit back into the squat', kneeAngle);
      }
      let target = kneeAngle <= 105 ? 'bottom' : kneeAngle >= 155 ? 'standing' : null;
      const legLength = Math.hypot((landmarks[ids.hip].x - landmarks[ids.ankle].x) * aspect, landmarks[ids.hip].y - landmarks[ids.ankle].y);
      if (target === 'bottom') {
        const hipDrop = squat.standingLegLength
          ? (landmarks[ids.hip].y - squat.standingHipY) / squat.standingLegLength
          : 0;
        const ankleLift = squat.standingLegLength
          ? (squat.standingAnkleY - landmarks[ids.ankle].y) / squat.standingLegLength
          : Infinity;
        // A bent knee alone can come from hopping or lifting one leg. A squat
        // must lower the hips while the tracked ankle stays near its baseline.
        if (hipDrop < SQUAT_MIN_HIP_DROP || ankleLift > SQUAT_MAX_ANKLE_LIFT) target = null;
      }
      if (target === squat.candidate) squat.frames += 1;
      else { squat.candidate = target; squat.frames = target ? 1 : 0; }
      if (target && squat.frames >= 2) {
        if (squat.endpoint === null && target === 'standing') {
          squat.endpoint = 'standing';
          squat.standingHipY = landmarks[ids.hip].y;
          squat.standingAnkleY = landmarks[ids.ankle].y;
          squat.standingLegLength = legLength;
        }
        else if (squat.endpoint === 'standing' && target === 'bottom') { squat.endpoint = 'bottom'; squat.bent = true; }
        else if (squat.endpoint === 'bottom' && target === 'standing') {
          if (squat.bent) squat.reps += 1;
          squat.endpoint = 'standing';
          squat.bent = false;
          squat.standingHipY = landmarks[ids.hip].y;
          squat.standingAnkleY = landmarks[ids.ankle].y;
          squat.standingLegLength = legLength;
        }
      }
      return output(squat.reps, squat.endpoint === 'bottom' ? 'Stand back up' : squat.endpoint ? 'Ready' : 'Stand tall to begin', squat.endpoint === 'bottom' ? 'Drive through your feet' : 'Sit back and lower with control', kneeAngle);
    },
  };
}

function angleFromVertical(a, b, aspect) {
  /** Return absolute trunk inclination for the squat recline guard. */
  if (!valid(a) || !valid(b)) return null;
  return Math.abs(Math.atan2((a.x - b.x) * aspect, b.y - a.y) * 180 / Math.PI);
}
