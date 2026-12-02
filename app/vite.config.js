// Vite build configuration for the browser app. BASE_PATH feeds asset-path.js,
// the Svelte plugin compiles .svelte UI modules, and build options keep output
// compatible with the worker/WebView/Windows packaging paths.
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [svelte()],
  build: {
    target: 'es2020',
    sourcemap: false,
    assetsInlineLimit: 4096,
  },
});
