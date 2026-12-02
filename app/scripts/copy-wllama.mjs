import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(root, 'node_modules/@wllama/wllama/esm/wasm/wllama.wasm');
const target = resolve(root, 'public/wllama/wasm/wllama.wasm');

await mkdir(dirname(target), { recursive: true });
await copyFile(source, target);
