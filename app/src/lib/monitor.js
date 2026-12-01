export async function startPoseMonitor(video, canvas, exerciseId, onState, onStatus) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is unavailable in this Android WebView.');
  onStatus('Requesting camera access');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } },
  });
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await video.play();

  onStatus('Loading on-device pose model');
  const worker = new Worker(new URL('./pose.worker.js', import.meta.url), { type: 'module' });
  let readyResolve;
  let readyReject;
  let initialized = false;
  let stopped = false;
  let processing = false;
  let frame = 0;
  let lastFrameAt = 0;
  const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
  const context = canvas.getContext('2d', { alpha: true });

  const drawPose = (landmarks) => {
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
    for (const [from, to] of CONNECTIONS) {
      const a = landmarks[from];
      const b = landmarks[to];
      if (!a || !b || (a.visibility ?? 1) < .35 || (b.visibility ?? 1) < .35) continue;
      context.beginPath();
      context.moveTo(a.x * width, a.y * height);
      context.lineTo(b.x * width, b.y * height);
      context.stroke();
    }
    context.fillStyle = '#e9ffb8';
    for (const point of landmarks) {
      if ((point.visibility ?? 1) < .35) continue;
      context.beginPath();
      context.arc(point.x * width, point.y * height, Math.max(3, width / 180), 0, Math.PI * 2);
      context.fill();
    }
    context.restore();
  };

  worker.onmessage = (event) => {
    const message = event.data;
    if (message.type === 'ready') {
      initialized = true;
      readyResolve();
    } else if (message.type === 'pose') {
      processing = false;
      drawPose(message.landmarks);
      onState(message.state);
    } else if (message.type === 'error') {
      processing = false;
      onStatus(message.message);
      if (!initialized) readyReject(new Error(message.message));
    }
  };
  worker.onerror = (event) => {
    processing = false;
    const error = new Error(event.message || 'Pose tracking could not start.');
    if (!initialized) readyReject(error);
    else onStatus(error.message);
  };
  worker.postMessage({ type: 'init', exerciseId, wasmPath: '/assets/www/mediapipe/wasm', modelPath: '/assets/www/models/pose_landmarker_lite.task' });

  try {
    await ready;
  } catch (error) {
    worker.terminate();
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    throw error;
  }

  onStatus('Monitoring on this device');
  const loop = (now) => {
    if (stopped) return;
    frame = requestAnimationFrame(loop);
    if (processing || now - lastFrameAt < 75 || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
    processing = true;
    lastFrameAt = now;
    createImageBitmap(video).then((bitmap) => {
      if (stopped) { bitmap.close(); processing = false; return; }
      worker.postMessage({ type: 'frame', bitmap, timestamp: now }, [bitmap]);
    }).catch(() => {
      processing = false;
      onStatus('Camera frame unavailable. Reposition your phone and try again.');
    });
  };
  frame = requestAnimationFrame(loop);

  return {
    stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      worker.postMessage({ type: 'close' });
      worker.terminate();
      stream.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
      context.clearRect(0, 0, canvas.width, canvas.height);
    },
  };
}

const CONNECTIONS = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [27, 31], [24, 26], [26, 28], [28, 32], [15, 17], [15, 19], [15, 21], [16, 18], [16, 20], [16, 22],
];
