/** Resolve bundled asset URLs relative to Vite's configured deployment prefix.
 * Imported by camera/model/voice modules so subpath deployments use the same base.
 */
export function assetPath(path) {
  return new URL(path, new URL(import.meta.env.BASE_URL, location.origin)).href;
}
