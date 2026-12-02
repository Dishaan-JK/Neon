/**
 * Build the bundled count/set phrase bank from Kokoro once at packaging time.
 * Runtime voice-client.js consumes this manifest plus concatenated PCM; users
 * do not download these weights or run synthesis when exercising.
 */
import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '@huggingface/transformers';
import { KokoroTTS } from 'kokoro-js';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDir = path.join(appRoot, 'public', 'voice-bank');
const cacheDir = process.env.KOKORO_CACHE_DIR || path.join(appRoot, '.cache', 'kokoro');
const modelId = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const voice = 'af_heart';
const speed = 1.02;
const defaultSampleRate = 24_000;
const phrases = [
  ...Array.from({ length: 100 }, (_, index) => `${index + 1}!`),
  'Set complete! Take a break for 30 seconds. Great work!',
  'Set complete! Workout complete. Great work!',
];

env.cacheDir = cacheDir;
env.allowRemoteModels = true;
env.allowLocalModels = true;
env.useFS = true;
env.useFSCache = true;
env.useBrowserCache = false;
env.backends.onnx.wasm.numThreads = 1;

console.log(`Loading ${modelId} q8 on CPU to create ${phrases.length} voice clips…`);
const model = await KokoroTTS.from_pretrained(modelId, {
  dtype: 'q8',
  device: 'cpu',
  progress_callback: (info) => {
    if (info.status === 'progress') {
      console.log(`Model ${info.file || ''} ${Math.round(info.progress || 0)}%`);
    }
  },
});

const clips = [];
const entries = {};
let offsetBytes = 0;
// Keep manifest ordering and byte offsets aligned with the concatenated PCM file.
for (let index = 0; index < phrases.length; index += 1) {
  const text = phrases[index];
  const result = await model.generate(text, { voice, speed });
  const samples = result?.audio;
  const sampleRate = Number(result?.sampling_rate) || defaultSampleRate;
  if (!samples?.length || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new Error(`Kokoro returned invalid audio for “${text}”.`);
  }

  const pcm = Buffer.allocUnsafe(samples.length * 2);
  let peak = 0;
  const fadeInSamples = Math.min(Math.floor(sampleRate * 0.008), Math.floor(samples.length / 3));
  const fadeOutSamples = Math.min(Math.floor(sampleRate * 0.018), Math.floor(samples.length / 3));
  // Convert float samples to bounded PCM16 and fade the edges to avoid clicks.
  for (let sampleIndex = 0; sampleIndex < samples.length; sampleIndex += 1) {
    const raw = Number.isFinite(samples[sampleIndex]) ? samples[sampleIndex] : 0;
    let gain = 1;
    if (sampleIndex < fadeInSamples) gain = Math.min(gain, sampleIndex / Math.max(1, fadeInSamples));
    const fromEnd = samples.length - 1 - sampleIndex;
    if (fromEnd < fadeOutSamples) gain = Math.min(gain, fromEnd / Math.max(1, fadeOutSamples));
    const sample = Math.max(-1, Math.min(1, raw * gain));
    peak = Math.max(peak, Math.abs(sample));
    pcm.writeInt16LE(Math.round(sample * 32767), sampleIndex * 2);
  }
  if (peak < 0.0001) throw new Error(`Kokoro produced a silent clip for “${text}”.`);

  const sampleRateForClip = Number(result?.sampling_rate) || defaultSampleRate;
  entries[text] = {
    offsetBytes,
    byteLength: pcm.length,
    sampleCount: samples.length,
    sampleRate: sampleRateForClip,
    peak: Number(peak.toFixed(4)),
  };
  clips.push(pcm);
  offsetBytes += pcm.length;

  if ((index + 1) % 10 === 0 || index === phrases.length - 1) {
    console.log(`Generated ${index + 1}/${phrases.length} clips (${(offsetBytes / 1_048_576).toFixed(2)} MiB).`);
  }
}

const manifest = {
  schemaVersion: 1,
  model: modelId,
  sourceDtype: 'q8',
  voice,
  speed,
  audioFormat: 'pcm_s16le',
  clips: entries,
};

await mkdir(outputDir, { recursive: true });
const audioTempPath = path.join(outputDir, 'clips.pcm16.tmp');
const manifestTempPath = path.join(outputDir, 'manifest.json.tmp');
await writeFile(audioTempPath, Buffer.concat(clips));
await writeFile(manifestTempPath, `${JSON.stringify(manifest, null, 2)}\n`);
await rename(audioTempPath, path.join(outputDir, 'clips.pcm16'));
await rename(manifestTempPath, path.join(outputDir, 'manifest.json'));
console.log(`Wrote ${(offsetBytes / 1_048_576).toFixed(2)} MiB of PCM16 voice clips to ${outputDir}.`);
