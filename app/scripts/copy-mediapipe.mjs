/** Copy the installed MediaPipe WASM runtime and its required public notice. */
import { cp, copyFile, mkdir, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const target = resolve(root, 'public/mediapipe/wasm');

// Replace the directory as a unit so stale runtime variants are not shipped.
await rm(target, { recursive: true, force: true });
await mkdir(dirname(target), { recursive: true });
await cp(source, target, { recursive: true });
const licenseSource = resolve(root, 'licenses/MEDIAPIPE_LICENSE_NOTICE.txt');
const licenseTarget = resolve(root, 'public/licenses/mediapipe-tasks-vision.txt');
await mkdir(dirname(licenseTarget), { recursive: true });
await copyFile(licenseSource, licenseTarget);
