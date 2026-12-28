// Forced-update gate for the installed Android app.
//
// OFF by default: the live manifest (app-version.json, generated in
// vite.config.ts) ships `mandatory: false` and `minSupportedVersion: null`,
// so nobody is ever blocked. Mostafa activates it for a big APK release by
// setting IS_MANDATORY_UPDATE = true and MIN_SUPPORTED_APP_VERSION to the
// oldest version still allowed (e.g. '3.4.0') in vite.config.ts and
// deploying; installed apps older than that then get a blocking screen
// whose only action opens the official download page.

export interface ForcedUpdateManifest {
  mandatory?: boolean;
  minSupportedVersion?: string | null;
  version?: string;
  downloadUrl?: string;
}

export const DOWNLOAD_PAGE_URL = 'https://dawaya.online/download';

/** Compare dotted numeric versions: -1 / 0 / 1. Non-numeric parts count as 0. */
export function compareVersions(a: string, b: string): number {
  const pa = String(a || '').split('.');
  const pb = String(b || '').split('.');
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = parseInt(pa[i] || '0', 10) || 0;
    const nb = parseInt(pb[i] || '0', 10) || 0;
    if (na !== nb) return na < nb ? -1 : 1;
  }
  return 0;
}

/** Installed APK version from the shell user agent (DawayaAndroid/3.3.8). */
export function installedAppVersion(userAgent: string): string | null {
  const m = /DawayaAndroid\/([0-9]+(?:\.[0-9]+)*)/.exec(userAgent || '');
  return m ? m[1] : null;
}

/**
 * True only when the owner activated a minimum version AND this installed
 * app is older than it. Missing/unknown data never blocks anyone.
 */
export function isForcedUpdate(
  manifest: ForcedUpdateManifest | null | undefined,
  installedVersion: string | null | undefined,
): boolean {
  if (!manifest || manifest.mandatory !== true) return false;
  const min = typeof manifest.minSupportedVersion === 'string'
    ? manifest.minSupportedVersion.trim()
    : '';
  if (!min || !installedVersion) return false;
  return compareVersions(installedVersion, min) < 0;
}
