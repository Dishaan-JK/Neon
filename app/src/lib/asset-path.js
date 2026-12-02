export function assetPath(path) {
  return new URL(path, new URL(import.meta.env.BASE_URL, location.origin)).href;
}
