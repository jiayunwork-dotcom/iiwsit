/**
 * Post-processing of the built `pages/index.html` (production builds only).
 *
 *  - Bakes the build version into the `#app-version` footer span, so the
 *    version is part of the static HTML and visible before any script runs.
 *  - Pins the entry script with a Subresource Integrity (SRI) attribute and
 *    a matching `<meta name="app-entry-sha256">` tag. The browser refuses to
 *    execute an entry script whose bytes differ from this build, and the
 *    boot code in `src/entry-integrity.ts` re-checks the served bytes
 *    against the meta tag at runtime. Either way, a mismatched entry script
 *    leaves the calculator uninitialized and the footer keeps showing the
 *    version baked into the HTML.
 */

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Name of the meta tag carrying the expected entry script SHA-256 (hex).
 * Keep in sync with ENTRY_SHA256_META_NAME in src/entry-integrity.ts.
 */
export const ENTRY_SHA256_META_NAME = 'app-entry-sha256';

/**
 * @param {Buffer | string} bytes
 * @returns {string} SHA-256 digest as lowercase hex
 */
export function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * @param {Buffer | string} bytes
 * @returns {string} SHA-256 digest as base64 (for SRI attributes)
 */
export function sha256Base64(bytes) {
  return createHash('sha256').update(bytes).digest('base64');
}

/**
 * @param {string} text
 * @returns {string} text escaped for use in a RegExp
 */
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Locate the entry script of the built page.
 *
 * @param {string} html built index.html
 * @returns {string | null} e.g. "assets/main-AbCd1234.js", or null when absent
 */
export function findEntryScriptSrc(html) {
  const match = html.match(/<script\b[^>]*\bsrc="(?:\.\/)?(assets\/[^"?#]+\.js)"[^>]*>/i);
  return match ? match[1] : null;
}

/**
 * Inject the build version and the entry script integrity pin into the
 * built index.html.
 *
 * @param {string} html built index.html
 * @param {object} options
 * @param {string} options.version version text for the footer span
 * @param {string | null} [options.entrySrc] entry script path relative to the output dir
 * @param {string} [options.entrySha256Hex] SHA-256 of the entry script bytes, hex
 * @param {string} [options.entrySha256Base64] SHA-256 of the entry script bytes, base64
 * @returns {string} the updated HTML
 */
export function postprocessIndexHtml(
  html,
  { version, entrySrc = null, entrySha256Hex = '', entrySha256Base64 = '' }
) {
  let result = html;

  // 1. Bake the version into the footer span (visible before scripts run).
  result = result.replace(/(<span\s+id="app-version"[^>]*>)[^<]*(<\/span>)/, `$1${version}$2`);

  // 2. Pin the entry script so a foreign build's script cannot take over.
  if (entrySrc && entrySha256Hex && entrySha256Base64) {
    const tagPattern = new RegExp(
      `<script\\b[^>]*\\bsrc="(?:\\./)?${escapeRegExp(entrySrc)}"[^>]*>`,
      'i'
    );
    result = result.replace(tagPattern, (tag) => {
      if (/\bintegrity\s*=/.test(tag)) {
        return tag;
      }
      return `${tag.slice(0, -1)} integrity="sha256-${entrySha256Base64}">`;
    });

    if (!result.includes(`name="${ENTRY_SHA256_META_NAME}"`)) {
      result = result.replace(
        /<\/head>/i,
        `    <meta name="${ENTRY_SHA256_META_NAME}" content="${entrySha256Hex}" />\n  </head>`
      );
    }
  }

  return result;
}

/**
 * Vite plugin applying the post-processing to the written `pages/index.html`.
 * Runs in `closeBundle`, i.e. after every asset (including the hashed entry
 * script) has been finalized on disk.
 *
 * @param {string} appVersion the version text computed for this build
 */
export function pagesPostprocessPlugin(appVersion) {
  let outDir = null;

  return {
    name: 'iiwsit-pages-postprocess',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      if (!outDir) {
        return;
      }

      const htmlPath = join(outDir, 'index.html');
      let html;
      try {
        html = readFileSync(htmlPath, 'utf8');
      } catch {
        return; // no index.html written; nothing to do
      }

      const entrySrc = findEntryScriptSrc(html);
      let entrySha256Hex = '';
      let entrySha256Base64 = '';
      if (entrySrc) {
        try {
          const entryBytes = readFileSync(join(outDir, entrySrc));
          entrySha256Hex = sha256Hex(entryBytes);
          entrySha256Base64 = sha256Base64(entryBytes);
        } catch {
          // Entry file missing; skip integrity pinning for this build.
        }
      }

      const updated = postprocessIndexHtml(html, {
        version: appVersion,
        entrySrc,
        entrySha256Hex,
        entrySha256Base64,
      });

      if (updated !== html) {
        writeFileSync(htmlPath, updated);
      }
    },
  };
}
