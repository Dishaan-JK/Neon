/** Bundle pose.worker.js and its tracker dependencies into the static worker asset. */
import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outfile = resolve(root, 'public/workers/pose.worker.js');

await mkdir(dirname(outfile), { recursive: true });
// Keep MediaPipe worker imports self-contained; Vite serves this file by URL.
await build({
  entryPoints: [resolve(root, 'src/lib/pose.worker.js')],
  outfile,
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  minify: true,
  legalComments: 'none',
});
