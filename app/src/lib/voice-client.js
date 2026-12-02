import { assetPath } from './asset-path.js';

/**
 * Plays the pre-generated PCM phrase bank; it does not run a speech model.
 * LiveSession.svelte initializes/unmutes it in response to user interaction and
 * feeds workout-session.js events into say(). Asset URLs share assetPath.js's
 * deployment-prefix handling, and callbacks report loading/playback diagnostics.
 */
const MANIFEST_URL = 'voice-bank/manifest.json';
const AUDIO_URL = 'voice-bank/clips.pcm16';

export function createVoiceClient({ onProgress = () => {}, onError = () => {}, onBackend = () => {}, onPlayback = () => {} } = {}) {
  /** Create one queued audio player; callers dispose it when a session ends. */
  let context;
  let source;
  let muted = false;
  let disposed = false;
  let epoch = 0;
  let playbackQueue = [];
  let playing = false;
  let initialization;
  let backend = 'clips';
  const clips = new Map();

  function activateAudio() {
    /** Resume Web Audio within the browser's user-gesture audio policy. */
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
    /** Share one bank-load promise across repeated initialization requests. */
    if (initialization) return initialization;
    initialization = loadClipBank();
    return initialization;
  }

  async function loadClipBank() {
    /** Validate the manifest and PCM bytes, then decode every phrase into buffers. */
    onProgress({ progress: 0.05, stage: 'Loading local voice clips' });
    const [manifestResponse, audioResponse] = await Promise.all([
      fetch(assetPath(MANIFEST_URL)),
      fetch(assetPath(AUDIO_URL)),
    ]);
    if (!manifestResponse.ok) throw new Error(`Voice phrase list could not be loaded (${manifestResponse.status}).`);
    if (!audioResponse.ok) throw new Error(`Voice audio could not be loaded (${audioResponse.status}).`);
    const [manifest, pcm] = await Promise.all([manifestResponse.json(), audioResponse.arrayBuffer()]);
    if (disposed) throw new Error('Voice playback was stopped before the clips finished loading.');
    if (manifest?.schemaVersion !== 1 || manifest?.audioFormat !== 'pcm_s16le' || !manifest.clips) {
      throw new Error('The local voice clips have an unsupported format. Rebuild or reinstall the app.');
    }
    if (!context) throw new Error('Tap the voice control to enable audio playback.');

    const data = new DataView(pcm);
    const clipEntries = Object.entries(manifest.clips);
    if (clipEntries.length < 102) throw new Error('The local voice pack is missing workout phrases.');
    // Validate and decode each descriptor before making a phrase playable.
    for (let index = 0; index < clipEntries.length; index += 1) {
      const [phrase, descriptor] = clipEntries[index];
      const { offsetBytes, byteLength, sampleCount, sampleRate } = descriptor ?? {};
      if (!Number.isInteger(offsetBytes) || !Number.isInteger(byteLength) || !Number.isInteger(sampleCount) ||
          !Number.isFinite(sampleRate) || sampleRate <= 0 || byteLength !== sampleCount * 2 ||
          offsetBytes < 0 || offsetBytes + byteLength > pcm.byteLength) {
        throw new Error(`The local voice pack has invalid audio for “${phrase}”.`);
      }

      const buffer = context.createBuffer(1, sampleCount, sampleRate);
      const channel = buffer.getChannelData(0);
      let peak = 0;
      let squareSum = 0;
      // Convert little-endian signed PCM16 to Web Audio floats and measure levels.
      for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
        const sample = data.getInt16(offsetBytes + sampleIndex * 2, true) / 32768;
        channel[sampleIndex] = sample;
        peak = Math.max(peak, Math.abs(sample));
        squareSum += sample * sample;
      }
      if (peak < 0.0001) throw new Error(`The local voice pack contains silent audio for “${phrase}”.`);
      clips.set(phrase, {
        buffer,
        durationSeconds: sampleCount / sampleRate,
        peak: Number(peak.toFixed(4)),
        rms: Number(Math.sqrt(squareSum / sampleCount).toFixed(4)),
      });
      if (index % 16 === 15 || index === clipEntries.length - 1) {
        onProgress({ progress: 0.1 + (0.9 * (index + 1)) / clipEntries.length, stage: `Preparing voice clips · ${index + 1}/${clipEntries.length}` });
      }
    }

    const result = { backend, fallbackReason: '' };
    onBackend(result);
    onProgress({ progress: 1, stage: 'Local voice clips ready' });
    return result;
  }

  function say(text) {
    /** Queue only known phrases; unsupported text cannot trigger remote speech. */
    if (disposed || muted || !text) return;
    const phrase = String(text);
    const clip = clips.get(phrase);
    if (!clip) {
      onError(`There is no local voice clip for “${phrase}”.`);
      return;
    }
    playbackQueue.push({ ...clip, epoch });
    onPlayback({ stage: 'audio-ready', backend, durationSeconds: clip.durationSeconds, peak: clip.peak, rms: clip.rms });
    void playNext();
  }

  function setMuted(value) {
    /** Muting advances the epoch so queued/stale callbacks cannot restart sound. */
    muted = Boolean(value);
    if (!muted) return;
    epoch += 1;
    playbackQueue = [];
    if (source) {
      source.onended = null;
      try { source.stop(); } catch { /* source may already have ended */ }
      source.disconnect();
      source = null;
    }
    playing = false;
  }

  async function playNext() {
    /** Serialize queued clips and advance the queue on either success or error. */
    if (playing || muted || disposed || playbackQueue.length === 0) return;
    if (!context) {
      onError('Tap the voice control to enable audio playback.');
      return;
    }
    const item = playbackQueue.shift();
    if (item.epoch !== epoch) {
      void playNext();
      return;
    }
    playing = true;
    try {
      if (context.state === 'suspended') await context.resume();
      if (disposed || muted || item.epoch !== epoch) {
        playing = false;
        return;
      }
      if (context.state !== 'running') {
        throw new Error(`Audio output did not start (audio context is ${context.state}). Tap Test voice to retry.`);
      }
      source = context.createBufferSource();
      source.buffer = item.buffer;
      source.connect(context.destination);
      source.onended = () => {
        onPlayback({ stage: 'finished', backend });
        source?.disconnect();
        source = null;
        playing = false;
        void playNext();
      };
      source.start();
      onPlayback({ stage: 'started', backend, contextState: context.state, peak: item.peak, rms: item.rms });
    } catch (error) {
      source?.disconnect();
      source = null;
      playing = false;
      onError(error?.message || 'Generated speech could not be played.');
      void playNext();
    }
  }

  function dispose() {
    /** Release queued clips and audio resources when the owning session closes. */
    if (disposed) return;
    disposed = true;
    playbackQueue = [];
    clips.clear();
    if (source) {
      source.onended = null;
      try { source.stop(); } catch { /* source may already have ended */ }
      source.disconnect();
      source = null;
    }
    if (context && context.state !== 'closed') void context.close();
    context = undefined;
  }

  return { activateAudio, initialize, say, setMuted, dispose };
}
