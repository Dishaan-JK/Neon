import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { createExerciseTracker } from './exercise-tracker.js';

let landmarker;
let tracker;

self.onmessage = async (event) => {
  const message = event.data;
  if (message.type === 'init') {
    try {
      const fileset = await FilesetResolver.forVisionTasks(message.wasmPath);
      const options = {
        runningMode: 'VIDEO', numPoses: 1,
        minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
      };
      try {
        landmarker = await PoseLandmarker.createFromOptions(fileset, {
          ...options,
          baseOptions: { modelAssetPath: message.modelPath, delegate: 'GPU' },
        });
      } catch {
        landmarker = await PoseLandmarker.createFromOptions(fileset, {
          ...options,
          baseOptions: { modelAssetPath: message.modelPath, delegate: 'CPU' },
        });
      }
      tracker = createExerciseTracker(message.exerciseId);
      self.postMessage({ type: 'ready' });
    } catch (error) {
      self.postMessage({ type: 'error', message: error?.message || 'The pose model could not be loaded.' });
    }
  } else if (message.type === 'frame' && landmarker && tracker) {
    const bitmap = message.bitmap;
    try {
      tracker.setFrameSize(bitmap.width, bitmap.height);
      const result = landmarker.detectForVideo(bitmap, message.timestamp);
      const landmarks = result.landmarks?.[0] ?? null;
      const state = landmarks
        ? tracker.update(landmarks)
        : { reps: tracker.reps ?? 0, phase: 'Find your position', cue: 'Step into the camera view', degrees: null };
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
