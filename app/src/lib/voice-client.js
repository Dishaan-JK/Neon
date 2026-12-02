export function createVoiceClient({ onProgress = () => {}, onError = () => {}, onBackend = () => {}, onPlayback = () => {} } = {}) {
  let worker;
  let context;
  let source;
  let muted = false;
  let disposed = false;
  let epoch = 0;
  let nextId = 1;
  let playbackQueue = [];
  let playing = false;
  let initialization;
  let backend = 'wasm';

  function activateAudio() {
    try {
      if (!context) {
        const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!AudioContextClass) throw new Error('Audio playback is not supported in this browser.');
        context = new AudioContextClass();
      }
      return context.resume().then(() => context.state === 'running').catch((error) => {
        onError(error?.message || 'Audio playback could not start.');
        return false;
      });
    } catch (error) {
      onError(error?.message || 'Audio playback is not supported in this browser.');
      return Promise.resolve(false);
    }
  }

  function initialize() {
    if (initialization) return initialization;
    initialization = new Promise((resolve, reject) => {
      try {
        worker = new Worker(new URL('./voice.worker.js', import.meta.url), { type: 'module' });
      } catch (error) {
        reject(error);
        return;
      }
      worker.onmessage = ({ data }) => {
        if (disposed) return;
        if (data.type === 'progress') {
          onProgress({ progress: data.progress, stage: data.stage });
        } else if (data.type === 'ready') {
          backend = data.backend || 'wasm';
          const result = { backend, fallbackReason: String(data.fallbackReason || '').slice(0, 180) };
          onBackend(result);
          resolve(result);
        } else if (data.type === 'error') {
          reject(new Error(data.message));
        } else if (data.type === 'speech-error') {
          if (data.epoch === epoch) onError(data.message);
        } else if (data.type === 'audio') {
          if (data.epoch !== epoch || muted) return;
          const samples = new Float32Array(data.samples);
          const metrics = measureAudio(samples);
          if (!samples.length) {
            onError('The voice model returned no audio samples.');
            return;
          }
          if (!Number.isFinite(data.sampleRate) || data.sampleRate <= 0) {
            onError(`The voice model returned an invalid sample rate (${data.sampleRate}).`);
            return;
          }
          if (metrics.peak < 0.0001) {
            onError(`The voice model returned ${samples.length} silent audio samples (peak ${metrics.peak.toFixed(4)}).`);
            return;
          }
          playbackQueue.push({ samples, sampleRate: data.sampleRate, metrics });
          onPlayback({ stage: 'audio-ready', backend, durationSeconds: samples.length / data.sampleRate, ...metrics });
          void playNext();
        }
      };
      worker.onerror = (event) => reject(new Error(event.message || 'Voice model worker failed.'));
      worker.postMessage({ type: 'init', systemSpeechAvailable: hasLocalSystemSpeech() });
    });
    return initialization;
  }

  function say(text) {
    if (!worker || disposed || muted || !text) return;
    const phrase = String(text);
    if (backend !== 'webgpu' && speakOnDevice(phrase, onPlayback, onError)) {
      if (backend !== 'system') {
        backend = 'system';
        onBackend({ backend, fallbackReason: '' });
      }
      return;
    }
    if (backend === 'system') {
      onError('The local device speech voice is unavailable.');
      return;
    }
    worker.postMessage({ type: 'speak', id: nextId++, epoch, text: phrase });
  }

  function setMuted(value) {
    muted = Boolean(value);
    if (!muted) return;
    stopDeviceSpeech();
    epoch += 1;
    playbackQueue = [];
    if (source) {
      source.onended = null;
      try { source.stop(); } catch { /* source may already have ended */ }
      source.disconnect();
      source = null;
    }
    playing = false;
    worker?.postMessage({ type: 'cancel', epoch });
  }

  async function playNext() {
    if (playing || muted || disposed || playbackQueue.length === 0) return;
    if (!context) {
      onError('Tap the voice control to enable audio playback.');
      return;
    }
    const item = playbackQueue.shift();
    playing = true;
    try {
      if (context.state === 'suspended') await context.resume();
      if (context.state !== 'running') {
        throw new Error(`Audio output did not start (audio context is ${context.state}). Tap Test voice to retry.`);
      }
      const buffer = context.createBuffer(1, item.samples.length, item.sampleRate);
      buffer.copyToChannel(item.samples, 0);
      source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      source.onended = () => {
        onPlayback({ stage: 'finished', backend });
        source?.disconnect();
        source = null;
        playing = false;
        void playNext();
      };
      source.start();
      onPlayback({ stage: 'started', backend, contextState: context.state, ...item.metrics });
    } catch (error) {
      source?.disconnect();
      source = null;
      playing = false;
      onError(error?.message || 'Generated speech could not be played.');
      void playNext();
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopDeviceSpeech();
    playbackQueue = [];
    if (source) {
      source.onended = null;
      try { source.stop(); } catch { /* source may already have ended */ }
      source.disconnect();
      source = null;
    }
    worker?.terminate();
    worker = undefined;
    if (context && context.state !== 'closed') void context.close();
    context = undefined;
  }

  return { activateAudio, initialize, say, setMuted, dispose };
}

function measureAudio(samples) {
  let peak = 0;
  let squareSum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const value = Number.isFinite(samples[i]) ? samples[i] : 0;
    peak = Math.max(peak, Math.abs(value));
    squareSum += value * value;
  }
  return { peak: Number(peak.toFixed(4)), rms: samples.length ? Number(Math.sqrt(squareSum / samples.length).toFixed(4)) : 0 };
}

function hasLocalSystemSpeech() {
  const native = globalThis.NeonNative;
  if (typeof native?.localSpeechAvailable === 'function') {
    try { if (native.localSpeechAvailable()) return true; } catch { /* use browser voice fallback */ }
  }
  const synthesis = globalThis.speechSynthesis;
  if (!synthesis || typeof globalThis.SpeechSynthesisUtterance !== 'function') return false;
  return synthesis.getVoices().some((voice) => voice.localService && /^en(?:[-_]|$)/i.test(voice.lang));
}

function speakOnDevice(text, onPlayback, onError) {
  const native = globalThis.NeonNative;
  if (typeof native?.speakLocal === 'function') {
    try {
      if (native.speakLocal(text)) {
        onPlayback({ stage: 'system-requested', backend: 'system' });
        return true;
      }
    } catch { /* use browser voice fallback */ }
  }
  const synthesis = globalThis.speechSynthesis;
  if (!synthesis || typeof globalThis.SpeechSynthesisUtterance !== 'function') return false;
  const voice = synthesis.getVoices().find((item) => item.localService && /^en(?:[-_]|$)/i.test(item.lang));
  if (!voice) return false;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.lang = voice.lang;
  utterance.rate = 1.03;
  utterance.pitch = 1.08;
  utterance.onstart = () => onPlayback({ stage: 'started', backend: 'system' });
  utterance.onend = () => onPlayback({ stage: 'finished', backend: 'system' });
  utterance.onerror = (event) => onError(event.error || 'Device speech could not be played.');
  synthesis.speak(utterance);
  return true;
}

function stopDeviceSpeech() {
  try { globalThis.NeonNative?.stopLocalSpeech?.(); } catch { /* bridge may be closing */ }
  try { globalThis.speechSynthesis?.cancel(); } catch { /* browser voice API may be unavailable */ }
}
