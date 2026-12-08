/**
 * Regression tests for the pages/ post-processing (scripts/pages-postprocess.mjs):
 * the build version must be baked into the static HTML footer, and the entry
 * script must be pinned by an SRI attribute plus a meta tag with its SHA-256.
 */

import { describe, it, expect } from 'vitest';
import {
  ENTRY_SHA256_META_NAME,
  findEntryScriptSrc,
  postprocessIndexHtml,
  sha256Base64,
  sha256Hex,
} from './pages-postprocess.mjs';

const ENTRY_SRC = 'assets/main-B5ExQGNs.js';
const ENTRY_BYTES = 'console.log("entry of this build");\n';
const ENTRY_HEX = sha256Hex(ENTRY_BYTES);
const ENTRY_B64 = sha256Base64(ENTRY_BYTES);

const builtHtml = `<!doctype html>
<html lang="en" data-theme="cupcake">
  <head>
    <meta charset="UTF-8" />
    <title>Is It Worth Speeding It Up (Throughput)?</title>
    <script type="module" crossorigin src="./${ENTRY_SRC}"></script>
    <link rel="stylesheet" href="./assets/index-XXXX.css">
  </head>
  <body>
    <footer>
      <p class="mt-2 text-base-content/40 text-xs">
        <span id="app-version"></span>
      </p>
    </footer>
  </body>
</html>
`;

describe('findEntryScriptSrc', () => {
  it('finds the entry script of the built page', () => {
    expect(findEntryScriptSrc(builtHtml)).toBe(ENTRY_SRC);
  });

  it('returns null when no entry script is present', () => {
    expect(findEntryScriptSrc('<html><head></head><body></body></html>')).toBe(null);
  });
});

describe('sha256 helpers', () => {
  it('computes the well-known SHA-256 of empty input', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Base64('')).toBe('47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=');
  });
});

describe('postprocessIndexHtml', () => {
  const processed = postprocessIndexHtml(builtHtml, {
    version: 'build-unknown',
    entrySrc: ENTRY_SRC,
    entrySha256Hex: ENTRY_HEX,
    entrySha256Base64: ENTRY_B64,
  });

  it('bakes the version into the footer span so it shows before scripts run', () => {
    expect(processed).toContain('<span id="app-version">build-unknown</span>');
  });

  it('pins the entry script with an SRI integrity attribute', () => {
    expect(processed).toContain(
      `<script type="module" crossorigin src="./${ENTRY_SRC}" integrity="sha256-${ENTRY_B64}"></script>`
    );
  });

  it('adds a meta tag with the entry script SHA-256 for the runtime check', () => {
    expect(processed).toContain(`<meta name="${ENTRY_SHA256_META_NAME}" content="${ENTRY_HEX}" />`);
    // The meta tag must be inside <head>, i.e. before </head>.
    expect(processed.indexOf(`name="${ENTRY_SHA256_META_NAME}"`)).toBeLessThan(
      processed.indexOf('</head>')
    );
  });

  it('does not duplicate markers when applied twice', () => {
    const twice = postprocessIndexHtml(processed, {
      version: 'build-unknown',
      entrySrc: ENTRY_SRC,
      entrySha256Hex: ENTRY_HEX,
      entrySha256Base64: ENTRY_B64,
    });
    expect(twice.match(/integrity=/g)).toHaveLength(1);
    expect(twice.match(new RegExp(ENTRY_SHA256_META_NAME, 'g'))).toHaveLength(1);
    expect(twice).toContain('<span id="app-version">build-unknown</span>');
  });

  it('still bakes the version when the entry script is missing', () => {
    const withoutEntry = postprocessIndexHtml('<span id="app-version"></span>', {
      version: 'release-1234567',
      entrySrc: null,
    });
    expect(withoutEntry).toBe('<span id="app-version">release-1234567</span>');
  });
});
