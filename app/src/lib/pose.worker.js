import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { createExerciseTracker } from './exercise-tracker.js';

let landmarker;
let tracker;
let fileset;
let landmarkerOptions;
let modelPath;
let delegate = 'CPU';
let recoveryAttempted = false;

self.onmessage = async (event) => {
  const message = event.data;
  if (message.type === 'init') {
    try {
      fileset = await FilesetResolver.forVisionTasks(message.wasmPath);
      landmarkerOptions = {
        runningMode: 'VIDEO', numPoses: 1,
        minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
      };
      modelPath = message.modelPath;
      recoveryAttempted = false;
      try {
        landmarker = await createLandmarker('GPU');
        delegate = 'GPU';
      } catch {
        landmarker = await createLandmarker('CPU');
        delegate = 'CPU';
      }
      tracker = createExerciseTracker(message.exerciseId);
      self.postMessage({ type: 'ready', delegate });
    } catch (error) {
      self.postMessage({ type: 'error', message: error?.message || 'The pose model could not be loaded.' });
    }
  } else if (message.type === 'frame' && landmarker && tracker) {
    const bitmap = message.bitmap;
    try {
      tracker.setFrameSize(bitmap.width, bitmap.height);
      let result;
      try {
        result = landmarker.detectForVideo(bitmap, message.timestamp);
      } catch (runtimeError) {
        if (recoveryAttempted) throw runtimeError;
        recoveryAttempted = true;
        const previousDelegate = delegate;
        console.warn('Pose inference failed; rebuilding the CPU landmarker.', runtimeError);
        try {
          try { landmarker.close(); } catch {}
          landmarker = await createLandmarker('CPU');
          delegate = 'CPU';
          const statusMessage = previousDelegate === 'GPU'
            ? 'GPU pose tracking failed; continuing on CPU.'
            : 'Pose tracking failed; rebuilt the CPU tracker.';
          self.postMessage({ type: 'status', message: statusMessage });
          result = landmarker.detectForVideo(bitmap, message.timestamp);
        } catch (cpuError) {
          const originalMessage = runtimeError?.message || 'Pose inference failed';
          const cpuMessage = cpuError?.message || 'CPU pose inference failed';
          throw new Error(`${originalMessage}; CPU retry failed: ${cpuMessage}`);
        }
      }
      const landmarks = result.landmarks?.[0] ?? null;
      const worldLandmarks = result.worldLandmarks?.[0] ?? null;
      const state = landmarks
        ? tracker.update(landmarks, worldLandmarks)
        : { reps: tracker.reps ?? 0, leftReps: tracker.leftReps ?? 0, rightReps: tracker.rightReps ?? 0, phase: 'Find your position', cue: 'Step into the camera view', degrees: null };
      self.postMessage({ type: 'pose', landmarks, state });
    } catch (error) {
      self.postMessage({ type: 'error', message: error?.message || 'Pose tracking paused.' });
    } finally {
      bitmap.close();
    }
  } else if (message.type === 'close') {
    landmarker?.close();
    landmarker = undefined;
    tracker = undefined;
    self.close();
  }
};

function createLandmarker(delegateName) {
  return PoseLandmarker.createFromOptions(fileset, {
    ...landmarkerOptions,
    baseOptions: { modelAssetPath: modelPath, delegate: delegateName },
  });
}
