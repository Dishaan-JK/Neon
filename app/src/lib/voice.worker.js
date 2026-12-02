import { env } from '@huggingface/transformers';
import { KokoroTTS } from 'kokoro-js';

const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const VOICE_ID = 'af_heart';
const SPEAKING_SPEED = 1.02;
const SAMPLE_RATE = 24_000;
const GPU_DTYPE = 'fp16';
const CPU_DTYPE = 'q8';

env.allowRemoteModels = true;
env.allowLocalModels = false;
env.useFS = false;
env.useFSCache = false;
env.useBrowserCache = true;
env.backends.onnx.wasm.numThreads = 1;

let engine;
let epoch = 0;
let pending = [];
let working = false;
let backend = 'wasm';
let engineDevice = 'wasm';
const generated = new Map();

self.onmessage = ({ data }) => {
  if (data.type === 'init') {
    void initialize(data);
  } else if (data.type === 'speak') {
    pending.push({ ...data, epoch });
    void processQueue();
  } else if (data.type === 'cancel') {
    epoch = data.epoch;
    pending = [];
  }
};

async function initialize({ systemSpeechAvailable = false } = {}) {
  try {
    self.postMessage({ type: 'progress', progress: 0, stage: 'Checking GPU support' });
    const gpu = await fp16WebGpuStatus();
    let fallbackReason = gpu.reason;
    if (gpu.available) {
      try {
        await loadAndWarm('webgpu', GPU_DTYPE);
        backend = 'webgpu';
        self.postMessage({ type: 'ready', backend });
        return;
      } catch (gpuError) {
        fallbackReason = `GPU model setup failed: ${gpuError?.message || 'unknown error'}`;
        console.warn('Kokoro WebGPU initialization failed.', gpuError);
        engine = undefined;
        generated.clear();
      }
    }

    if (!gpu.available && systemSpeechAvailable) {
      backend = 'system';
      self.postMessage({ type: 'ready', backend, fallbackReason });
      return;
    }

    self.postMessage({ type: 'progress', progress: 0, stage: 'Using q8 CPU fallback' });
    try {
      await loadAndWarm('wasm', CPU_DTYPE);
      backend = 'wasm';
      self.postMessage({ type: 'ready', backend, fallbackReason: `${fallbackReason} Using the q8 CPU voice model.` });
      return;
    } catch (cpuError) {
      if (systemSpeechAvailable) {
        backend = 'system';
        engine = undefined;
        generated.clear();
        self.postMessage({ type: 'ready', backend, fallbackReason: `${fallbackReason} CPU voice setup failed: ${cpuError?.message || 'unknown error'}` });
        return;
      }
      throw new Error(`${fallbackReason} CPU voice setup failed: ${cpuError?.message || 'unknown error'}`);
    }
  } catch (error) {
    self.postMessage({ type: 'error', message: error?.message || 'Kokoro could not load. Check your connection and try again.' });
  }
}

async function loadAndWarm(device, dtype) {
  engine = await loadEngine(device, dtype);
  engineDevice = device;
  for (const phrase of [
    '3!', '2!', '1!',
    'Set complete! Take a break for 30 seconds. Great work!',
    'Set complete! Workout complete. Great work!',
  ]) {
    generated.set(phrase, await synthesize(phrase));
  }
}

async function fp16WebGpuStatus() {
  if (!self.navigator?.gpu) return { available: false, reason: 'WebGPU is unavailable in the speech worker.' };
  try {
    const adapter = await self.navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) return { available: false, reason: 'The browser found no WebGPU adapter.' };
    if (!adapter.features.has('shader-f16')) return { available: false, reason: 'The GPU does not expose FP16 shader support.' };
    return { available: true, reason: '' };
  } catch (error) {
    return { available: false, reason: `WebGPU adapter check failed: ${error?.message || 'unknown error'}` };
  }
}

function loadEngine(device, dtype) {
  return KokoroTTS.from_pretrained(MODEL_ID, {
    dtype,
    device,
    progress_callback: (info) => {
      const progress = info.status === 'progress' ? info.progress / 100 : info.status === 'done' ? 1 : 0;
      const runtime = device === 'webgpu' ? 'GPU WebGPU' : 'CPU WASM';
      self.postMessage({ type: 'progress', progress, stage: `${runtime} · ${info.file || info.status || 'Loading speech model'}` });
    },
  });
}

async function synthesize(text) {
  const result = await engine.generate(text, { voice: VOICE_ID, speed: SPEAKING_SPEED });
  const samples = result?.audio;
  if (!samples?.length) throw new Error(`${engineDevice} speech returned no audio samples.`);
  let peak = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const value = samples[index];
    if (Number.isFinite(value)) peak = Math.max(peak, Math.abs(value));
  }
  if (peak < 0.0001) {
    throw new Error(`${engineDevice} speech returned silent audio (${samples.length} samples, peak ${peak.toFixed(6)}).`);
  }
  return { samples, sampleRate: result.sampling_rate || SAMPLE_RATE };
}

async function processQueue() {
  if (working || !engine) return;
  working = true;
  try {
    while (pending.length) {
      const request = pending.shift();
      if (request.epoch !== epoch) continue;
      try {
        const audio = generated.get(request.text) ?? await synthesize(request.text);
        generated.set(request.text, audio);
        if (request.epoch !== epoch) continue;
        const samples = new Float32Array(audio.samples);
        cleanClipEdges(samples, audio.sampleRate);
        self.postMessage({ type: 'audio', id: request.id, epoch: request.epoch, samples: samples.buffer, sampleRate: audio.sampleRate }, [samples.buffer]);
      } catch (error) {
        self.postMessage({ type: 'speech-error', id: request.id, epoch: request.epoch, message: error?.message || 'Speech could not be generated.' });
      }
    }
  } finally {
    working = false;
    if (pending.length) void processQueue();
  }
}

function cleanClipEdges(samples, sampleRate) {
  const fadeInSamples = Math.min(Math.floor(sampleRate * 0.008), Math.floor(samples.length / 3));
  const fadeOutSamples = Math.min(Math.floor(sampleRate * 0.018), Math.floor(samples.length / 3));
  for (let index = 0; index < samples.length; index += 1) {
    const value = Number.isFinite(samples[index]) ? Math.max(-1, Math.min(1, samples[index])) : 0;
    let gain = 1;
    if (index < fadeInSamples) gain = Math.min(gain, index / Math.max(1, fadeInSamples));
    const fromEnd = samples.length - 1 - index;
    if (fromEnd < fadeOutSamples) gain = Math.min(gain, fromEnd / Math.max(1, fadeOutSamples));
    samples[index] = value * gain;
  }
}
