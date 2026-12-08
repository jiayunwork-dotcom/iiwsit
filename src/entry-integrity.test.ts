/**
 * Regression tests for the runtime entry-script self-check.
 *
 * If the entry URL serves the bytes of a different production build, the
 * calculator must stay uninitialized (verifyEntryIntegrity returns false).
 * A cached copy with bytes identical to this build's entry script must
 * start the calculator as usual.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { bufferToHex, verifyEntryIntegrity } from './entry-integrity';

const encoder = new TextEncoder();

async function sha256HexOf(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return bufferToHex(digest);
}

function fetchReturning(body: string, init?: ResponseInit): typeof fetch {
  return (() => Promise.resolve(new Response(encoder.encode(body), init))) as typeof fetch;
}

function fetchThrowing(): typeof fetch {
  return (() => Promise.reject(new Error('network down'))) as typeof fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('bufferToHex', () => {
  it('converts bytes to lowercase hex', () => {
    expect(bufferToHex(new Uint8Array([0, 1, 15, 16, 255]).buffer)).toBe('00010f10ff');
  });
});

describe('verifyEntryIntegrity', () => {
  it('skips the check when no hash was pinned (dev server)', async () => {
    const result = await verifyEntryIntegrity({
      scriptUrl: 'http://localhost:5173/main.ts',
      expectedSha256Hex: null,
      fetchFn: fetchThrowing(), // must not even be called
    });
    expect(result).toBe(true);
  });

  it('accepts a cached copy whose bytes are identical to this build', async () => {
    const entryBytes = 'console.log("entry of this build");';
    const result = await verifyEntryIntegrity({
      scriptUrl: 'https://example.test/assets/main-AAA.js',
      expectedSha256Hex: await sha256HexOf(entryBytes),
      fetchFn: fetchReturning(entryBytes),
    });
    expect(result).toBe(true);
  });

  it('rejects an entry script served from a different production build', async () => {
    const thisBuild = 'console.log("entry of build A");';
    const otherBuild = 'console.log("entry of build B");';
    const result = await verifyEntryIntegrity({
      scriptUrl: 'https://example.test/assets/main-AAA.js',
      expectedSha256Hex: await sha256HexOf(thisBuild),
      fetchFn: fetchReturning(otherBuild),
    });
    expect(result).toBe(false);
  });

  it('does not block startup when the entry cannot be fetched', async () => {
    const result = await verifyEntryIntegrity({
      scriptUrl: 'https://example.test/assets/main-AAA.js',
      expectedSha256Hex: '0'.repeat(64),
      fetchFn: fetchThrowing(),
    });
    expect(result).toBe(true);
  });

  it('does not block startup on non-OK responses', async () => {
    const result = await verifyEntryIntegrity({
      scriptUrl: 'https://example.test/assets/main-AAA.js',
      expectedSha256Hex: '0'.repeat(64),
      fetchFn: fetchReturning('not found', { status: 404 }),
    });
    expect(result).toBe(true);
  });

  it('does not block startup when fetch is unavailable', async () => {
    vi.stubGlobal('fetch', undefined);
    const result = await verifyEntryIntegrity({
      scriptUrl: 'https://example.test/assets/main-AAA.js',
      expectedSha256Hex: '0'.repeat(64),
    });
    expect(result).toBe(true);
  });

  it('compares case-insensitively against the pinned hex hash', async () => {
    const entryBytes = 'some entry bytes';
    const expected = (await sha256HexOf(entryBytes)).toUpperCase();
    const result = await verifyEntryIntegrity({
      scriptUrl: 'https://example.test/assets/main-AAA.js',
      expectedSha256Hex: expected,
      fetchFn: fetchReturning(entryBytes),
    });
    expect(result).toBe(true);
  });
});
