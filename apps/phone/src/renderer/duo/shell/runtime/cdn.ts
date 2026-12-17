export const CDN_ORIGIN = '';
export const STALL_MS = 10_000;

export function cdnMirror(path: string) {
  return path;
}

export function mirrorImageFallback() {
  // All assets are served locally from the bundled Electron renderer.
}

export function firstPartyMirror(_url: string) {
  return false;
}
