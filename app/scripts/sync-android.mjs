/** Synchronize the built web bundle into the retained Android WebView wrapper. */
import { cp, mkdir, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(root, 'dist');
const target = resolve(root, 'android/app/src/main/assets/www');

// The target mirrors dist exactly; clearing first prevents removed web assets
// from surviving in a later Android package.
await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
await cp(source, target, { recursive: true });
