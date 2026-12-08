/**
 * Runtime self-check for the production entry script.
 *
 * The built `pages/index.html` pins the SHA-256 of its entry script (see
 * scripts/pages-postprocess.mjs). If the entry URL serves the bytes of a
 * different production build (different version text and different bytes),
 * the calculator must stay uninitialized and the footer must keep showing
 * the version baked into the HTML. A cached copy whose bytes are identical
 * to this build's entry script starts the calculator as usual.
 */

/**
 * Name of the meta tag carrying the expected entry script SHA-256 (hex).
 * Keep in sync with ENTRY_SHA256_META_NAME in scripts/pages-postprocess.mjs.
 */
export const ENTRY_SHA256_META_NAME = 'app-entry-sha256';

export interface EntryIntegrityCheckOptions {
  /** URL of the running entry script (typically import.meta.url). */
  scriptUrl: string;
  /**
   * Expected SHA-256 of the entry script as a lowercase hex string,
   * or null/empty when the build did not pin one (e.g. the dev server).
   */
  expectedSha256Hex: string | null;
  /** Injectable for tests. Defaults to the global fetch. */
  fetchFn?: typeof fetch;
  /** Injectable for tests. Defaults to the global SubtleCrypto. */
  subtleCrypto?: SubtleCrypto;
}

/**
 * Convert an ArrayBuffer to a lowercase hex string.
 */
export function bufferToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Verify that the bytes served at the entry script URL match the hash pinned
 * by the HTML document of this build.
 *
 * Returns true when the check passes or cannot be performed (no pinned hash,
 * no fetch/crypto available, network failure) — availability must not depend
 * on this best-effort self-check, since the SRI attribute on the script tag
 * already guards the page in supporting browsers. Returns false only when
 * the served bytes were fetched successfully and provably differ from the
 * pinned build.
 */
export async function verifyEntryIntegrity({
  scriptUrl,
  expectedSha256Hex,
  fetchFn,
  subtleCrypto,
}: EntryIntegrityCheckOptions): Promise<boolean> {
  if (!expectedSha256Hex) {
    // No pinned hash (e.g. dev server): nothing to verify against.
    return true;
  }

  const doFetch = fetchFn ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined);
  const subtle = subtleCrypto ?? globalThis.crypto?.subtle;
  if (!doFetch || !subtle) {
    // This environment cannot perform the check; do not block startup.
    return true;
  }

  let bytes: ArrayBuffer;
  try {
    const response = await doFetch(scriptUrl);
    if (!response.ok) {
      return true;
    }
    bytes = await response.arrayBuffer();
  } catch {
    // Network errors must not break the app.
    return true;
  }

  const digest = await subtle.digest('SHA-256', bytes);
  return bufferToHex(digest) === expectedSha256Hex.toLowerCase();
}
