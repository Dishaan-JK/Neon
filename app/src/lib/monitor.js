import { assetPath } from './asset-path.js';

/**
 * Camera and frame scheduling boundary for the live workout. LiveSession.svelte
 * calls this function; it gets browser camera frames, sends transferable bitmaps
 * to pose.worker.js, draws returned landmarks, and reports worker state. It owns
 * teardown so aborts release the camera, worker, video element, and canvas.
 */
export async function startPoseMonitor(video, canvas, exerciseId, onState, onStatus, signal) {
  /** Start one camera session and resolve only after the worker is ready. */
  if (!navigator.mediaDevices?.getUserMedia) {
    const secureHint = !window.isSecureContext ? ' Open the app over HTTPS to enable the camera.' : '';
    throw new Error(`Camera access is unavailable in this browser.${secureHint}`);
  }
  onStatus('Requesting camera access');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } },
    });
  } catch (error) {
    if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') throw new Error('Camera permission was denied. Allow camera access in your browser settings and try again.');
    if (error?.name === 'NotFoundError') throw new Error('No camera was found on this device.');
    if (error?.name === 'NotReadableError') throw new Error('The camera is in use by another app. Close it and try again.');
    throw new Error(error?.message || 'Camera access could not start.');
  }
  if (signal?.aborted) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error('The camera session was ended.');
  }

  let worker;
  let frame = 0;
  let stopped = false;
  let initialized = false;
  let processing = false;
  let lastFrameAt = 0;
  let poseDelegate = 'CPU';
  let readyReject = () => {};
  const context = canvas.getContext('2d', { alpha: true });
  const stop = () => {
    // Stop is idempotent because abort, component teardown, and errors can race.
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    readyReject(new Error('The camera session was ended.'));
    worker?.postMessage({ type: 'close' });
    worker?.terminate();
    stream.getTracks().forEach((track) => track.stop());
    video.pause();
    video.srcObject = null;
    context.clearRect(0, 0, canvas.width, canvas.height);
  };
  const onAbort = () => stop();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    if (stopped) throw new Error('The camera session was ended.');

    onStatus('Loading on-device pose model');
    worker = new Worker(assetPath('workers/pose.worker.js'));
    let readyResolve;
    const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
    worker.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        initialized = true;
        poseDelegate = data.delegate === 'GPU' ? 'GPU' : 'CPU';
        readyResolve();
      } else if (data.type === 'pose') {
        processing = false;
        drawPose(context, canvas, video, data.landmarks, exerciseId);
        onState(data.state);
      } else if (data.type === 'status') {
        onStatus(data.message);
      } else if (data.type === 'error') {
        processing = false;
        onStatus(data.message);
        if (!initialized) readyReject(new Error(data.message));
      }
    };
    worker.onerror = (event) => {
      processing = false;
      const error = new Error(event.message || 'Pose tracking could not start.');
      if (!initialized) readyReject(error);
      else onStatus(error.message);
    };
    worker.postMessage({
      type: 'init', exerciseId,
      wasmPath: assetPath('mediapipe/wasm'),
      modelPath: assetPath('models/pose_landmarker_lite.task'),
    });
    await ready;
    if (stopped) throw new Error('The camera session was ended.');

    onStatus(`Monitoring on this device · Pose ${poseDelegate}`);
    const loop = (now) => {
      if (stopped) return;
      frame = requestAnimationFrame(loop);
      // Keep one inference in flight and cap work near 13 fps; otherwise queued
      // frames would make feedback lag behind the person exercising.
      if (processing || now - lastFrameAt < 75 || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
      processing = true;
      lastFrameAt = now;
      createImageBitmap(video).then((bitmap) => {
        if (stopped) { bitmap.close(); processing = false; return; }
        worker.postMessage({ type: 'frame', bitmap, timestamp: now }, [bitmap]);
      }).catch(() => {
        processing = false;
        if (!stopped) onStatus('Camera frame unavailable. Reposition your phone and try again.');
      });
    };
    frame = requestAnimationFrame(loop);
    return { stop: () => { signal?.removeEventListener('abort', onAbort); stop(); } };
  } catch (error) {
    signal?.removeEventListener('abort', onAbort);
    stop();
    if (signal?.aborted) throw new Error('The camera session was ended.');
    throw error;
  }
}

function drawPose(context, canvas, video, landmarks, exerciseId) {
  /** Mirror and paint the worker's landmarks over the corresponding camera frame. */
  const width = video.videoWidth || 640;
  const height = video.videoHeight || 480;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  context.clearRect(0, 0, width, height);
  if (!landmarks) return;
  context.save();
  context.translate(width, 0);
  context.scale(-1, 1);
  context.lineWidth = Math.max(2, width / 240);
  context.strokeStyle = 'rgba(202, 247, 113, .82)';
  const hiddenArmPoints = new Set();
  if (exerciseId === 'curl') {
    // Hide an arm's distal skeleton when its core chain is not confidently tracked.
    for (const [shoulder, elbow, wrist, handA, handB, handC] of [
      [11, 13, 15, 17, 19, 21],
      [12, 14, 16, 18, 20, 22],
    ]) {
      const armVisible = [shoulder, elbow, wrist].every((index) => visiblePosePoint(landmarks[index], 0.65));
      if (!armVisible) [elbow, wrist, handA, handB, handC].forEach((index) => hiddenArmPoints.add(index));
    }
  }
  // Draw only edges whose endpoints passed the confidence and range checks.
  for (const [from, to] of CONNECTIONS) {
    const a = landmarks[from];
    const b = landmarks[to];
    if (hiddenArmPoints.has(from) || hiddenArmPoints.has(to)
      || !visiblePosePoint(a) || !visiblePosePoint(b)) continue;
    context.beginPath();
    context.moveTo(a.x * width, a.y * height);
    context.lineTo(b.x * width, b.y * height);
    context.stroke();
  }
  context.fillStyle = '#e9ffb8';
  // Paint points after lines so joint markers remain visible at intersections.
  for (const [index, point] of landmarks.entries()) {
    if (hiddenArmPoints.has(index) || !visiblePosePoint(point)) continue;
    context.beginPath();
    context.arc(point.x * width, point.y * height, Math.max(3, width / 180), 0, Math.PI * 2);
    context.fill();
  }
  context.restore();
}

function visiblePosePoint(point, minimumConfidence = 0.35) {
  /** Reject off-frame and low-confidence points before canvas coordinate math. */
  return point
    && Number.isFinite(point.x) && point.x >= 0 && point.x <= 1
    && Number.isFinite(point.y) && point.y >= 0 && point.y <= 1
    && Number.isFinite(point.visibility) && point.visibility >= minimumConfidence;
}

const CONNECTIONS = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [27, 31], [24, 26], [26, 28], [28, 32], [15, 17], [15, 19], [15, 21], [16, 18], [16, 20], [16, 22],
];
