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

function angle(a, b, c, aspect) {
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

function center(a, b) {
  if (!valid(a) || !valid(b)) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function torso(landmarks, aspect) {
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
  return indexes.every((index) => valid(landmarks[index]) && confidence(landmarks[index]) >= limit);
}

function makeArm() {
  return { reps: 0, endpoint: null, active: false, bent: false, valid: true, origin: null, candidate: null, candidateFrames: 0 };
}

function observeArm(state, rawAngle, low, high, reference, confirm = 2, trackTorso = true) {
  const candidate = rawAngle <= low ? 'flexed' : rawAngle >= high ? 'extended' : null;
  if (candidate === state.candidate) state.candidateFrames += 1;
  else {
    state.candidate = candidate;
    state.candidateFrames = candidate ? 1 : 0;
  }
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
  const arms = { left: makeArm(), right: makeArm() };
  let squat = { endpoint: null, bent: false, reps: 0, candidate: null, frames: 0, side: null };
  let tricep = { endpoint: null, bent: false, reps: 0, candidate: null, candidateFrames: 0, side: null };
  let frameWidth = 640;
  let frameHeight = 480;
  let lastReps = 0;

  const output = (reps, phase, cue, degrees = null) => {
    lastReps = reps;
    return { reps, phase, cue, degrees: Number.isFinite(degrees) ? Math.round(degrees) : null };
  };

  return {
    get reps() { return lastReps; },
    setFrameSize(width, height) { frameWidth = width; frameHeight = height; },
    update(landmarks) {
      const aspect = frameWidth / Math.max(1, frameHeight);
      if (!landmarks?.length) {
        return output(lastReps, 'Find your position', 'Step fully into the camera view');
      }

      if (exerciseId === 'curl') {
        const base = torso(landmarks, aspect);
        let angleReadout = null;
        let counted = false;
        let rejected = false;
        for (const [side, ids] of Object.entries(ARMS)) {
          if (!visible(landmarks, [ids.shoulder, ids.elbow, ids.wrist], 0.35)) continue;
          const measured = angle(landmarks[ids.shoulder], landmarks[ids.elbow], landmarks[ids.wrist], aspect);
          if (measured === null) continue;
          angleReadout ??= measured;
          const result = observeArm(arms[side], measured, 75, 145, base);
          counted ||= result === 'counted';
          rejected ||= result === 'invalid-cycle';
        }
        const reps = arms.left.reps + arms.right.reps;
        const anyBent = arms.left.endpoint === 'flexed' || arms.right.endpoint === 'flexed';
        const phase = counted ? 'Rep complete' : anyBent ? 'Lower with control' : 'Ready';
        const cue = rejected ? 'Keep your torso steady' : anyBent ? 'Extend your arm smoothly' : 'Curl up without swinging';
        return output(reps, phase, cue, angleReadout);
      }

      if (exerciseId === 'tricep') {
        const headPoints = [0, 2, 5, 7, 8].map((i) => landmarks[i]).filter(valid);
        if (!headPoints.length) return output(tricep.reps, 'Find your position', 'Keep your head and arm in view');
        const headY = headPoints.map((p) => p.y).reduce((a, b) => Math.min(a, b), 1);
        let selected = null;
        for (const [side, ids] of Object.entries(ARMS)) {
          if (tricep.side && side !== tricep.side) continue;
          const chain = [ids.shoulder, ids.elbow, ids.wrist];
          if (!visible(landmarks, chain, 0.35)) continue;
          const score = Math.min(...chain.map((i) => confidence(landmarks[i])));
          if (!selected || score > selected.score) selected = { side, ids, score };
        }
        if (!selected) {
          if (tricep.active) tricep.valid = false;
          return output(tricep.reps, 'Find your position', 'Keep one arm visible above your head');
        }
        tricep.side ??= selected.side;
        const { ids } = selected;
        const elbow = landmarks[ids.elbow];
        if (elbow.y >= headY) {
          if (tricep.active) tricep.valid = false;
          return output(tricep.reps, 'Raise your elbow', 'Keep your elbow above your head');
        }
        const measured = angle(landmarks[ids.shoulder], elbow, landmarks[ids.wrist], aspect);
        if (measured === null) return output(tricep.reps, 'Find your position', 'Keep your elbow and wrist in view');
        const result = observeArm(tricep, measured, 100, 150, null, 3, false);
        const phase = result === 'counted' ? 'Rep complete' : tricep.endpoint === 'flexed' ? 'Extend overhead' : 'Ready';
        return output(tricep.reps, phase, tricep.endpoint === 'flexed' ? 'Straighten your arm overhead' : 'Bend your elbow with control', measured);
      }

      let selected = null;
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
        return output(squat.reps, 'Turn side-on', 'Keep your shoulder, hip and ankle in view');
      }
      squat.side ??= selected.side;
      const { ids } = selected;
      const kneeAngle = angle(landmarks[ids.hip], landmarks[ids.knee], landmarks[ids.ankle], aspect);
      const trunkTilt = angleFromVertical(landmarks[ids.shoulder], landmarks[ids.hip], aspect);
      if (kneeAngle === null) return output(squat.reps, 'Find your position', 'Keep your knees and ankles in view');
      if (trunkTilt !== null && trunkTilt > 55) return output(squat.reps, 'Keep your chest lifted', 'Stand tall and sit back into the squat', kneeAngle);
      const target = kneeAngle <= 105 ? 'bottom' : kneeAngle >= 155 ? 'standing' : null;
      if (target === squat.candidate) squat.frames += 1;
      else { squat.candidate = target; squat.frames = target ? 2 : 0; }
      if (target && squat.frames >= 2) {
        if (squat.endpoint === null && target === 'standing') squat.endpoint = 'standing';
        else if (squat.endpoint === 'standing' && target === 'bottom') { squat.endpoint = 'bottom'; squat.bent = true; }
        else if (squat.endpoint === 'bottom' && target === 'standing') {
          if (squat.bent) squat.reps += 1;
          squat.endpoint = 'standing';
          squat.bent = false;
        }
      }
      return output(squat.reps, squat.endpoint === 'bottom' ? 'Stand back up' : squat.endpoint ? 'Ready' : 'Stand tall to begin', squat.endpoint === 'bottom' ? 'Drive through your feet' : 'Sit back and lower with control', kneeAngle);
    },
  };
}

function angleFromVertical(a, b, aspect) {
  if (!valid(a) || !valid(b)) return null;
  return Math.abs(Math.atan2((a.x - b.x) * aspect, b.y - a.y) * 180 / Math.PI);
}
