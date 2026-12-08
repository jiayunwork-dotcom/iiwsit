/**
 * Regression tests for the build version rules (scripts/app-version.mjs).
 *
 * The published `pages/` output must never carry the local branch name as
 * version or diagnostic information. Only a verified GitHub Actions release
 * context (push to refs/heads/main with GITHUB_SHA identical to HEAD) may
 * produce a `release-<sha7>` version; everything else is `build-unknown`.
 */

import { describe, it, expect } from 'vitest';
import { UNKNOWN_VERSION, computeAppVersion, getGitHead, isFullCommitSha } from './app-version.mjs';

const HEAD = '5b9128eccab3b78f9210f289480efe200c92367e';
const OTHER_SHA = 'a'.repeat(40);

/** HEAD resolver returning a fixed commit. */
const headOf = (sha) => () => sha;
/** HEAD resolver simulating missing git information (e.g. source archive). */
const noGit = () => null;

const releaseEnv = {
  GITHUB_EVENT_NAME: 'push',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_SHA: HEAD,
};

describe('isFullCommitSha', () => {
  it('accepts a 40-char lowercase hex string', () => {
    expect(isFullCommitSha(HEAD)).toBe(true);
    expect(isFullCommitSha('0123456789abcdef'.repeat(2) + '01234567')).toBe(true);
  });

  it('rejects malformed values', () => {
    expect(isFullCommitSha(undefined)).toBe(false);
    expect(isFullCommitSha(null)).toBe(false);
    expect(isFullCommitSha('')).toBe(false);
    expect(isFullCommitSha('5b9128e')).toBe(false); // short SHA
    expect(isFullCommitSha(HEAD.toUpperCase())).toBe(false); // uppercase
    expect(isFullCommitSha(HEAD + '0')).toBe(false); // too long
    expect(isFullCommitSha('g'.repeat(40))).toBe(false); // not hex
    expect(isFullCommitSha(` ${HEAD}`)).toBe(false); // whitespace
    expect(isFullCommitSha(`${HEAD}\n`)).toBe(false); // whitespace
  });
});

describe('computeAppVersion', () => {
  it('returns release-<sha7> for a verified push to refs/heads/main', () => {
    expect(computeAppVersion(releaseEnv, headOf(HEAD))).toBe('release-5b9128e');
  });

  it('applies to detached HEAD: only the commit of HEAD matters', () => {
    // getGitHead reads `git rev-parse HEAD`, which resolves the commit
    // regardless of branch state; a matching GITHUB_SHA is sufficient.
    expect(computeAppVersion(releaseEnv, headOf(HEAD))).toBe('release-5b9128e');
  });

  it('returns build-unknown for local builds without GitHub env, including local main', () => {
    expect(computeAppVersion({}, headOf(HEAD))).toBe(UNKNOWN_VERSION);
    expect(computeAppVersion({ GITHUB_REF: 'refs/heads/main' }, headOf(HEAD))).toBe(
      UNKNOWN_VERSION
    );
  });

  it('returns build-unknown when git information is unavailable (source archive)', () => {
    expect(computeAppVersion(releaseEnv, noGit)).toBe(UNKNOWN_VERSION);
  });

  it('returns build-unknown when GITHUB_SHA does not match the actual HEAD', () => {
    expect(computeAppVersion(releaseEnv, headOf(OTHER_SHA))).toBe(UNKNOWN_VERSION);
  });

  it('returns build-unknown when GITHUB_SHA is missing', () => {
    const env = { ...releaseEnv };
    delete env.GITHUB_SHA;
    expect(computeAppVersion(env, headOf(HEAD))).toBe(UNKNOWN_VERSION);
  });

  it('returns build-unknown for malformed GITHUB_SHA values', () => {
    const malformed = [
      '5b9128e', // short SHA
      HEAD.toUpperCase(), // uppercase
      HEAD.slice(0, 39), // too short
      HEAD + '0', // too long
      'g'.repeat(40), // not hex
      ` ${HEAD}`, // surrounding whitespace
    ];
    for (const sha of malformed) {
      expect(computeAppVersion({ ...releaseEnv, GITHUB_SHA: sha }, headOf(HEAD))).toBe(
        UNKNOWN_VERSION
      );
    }
  });

  it('returns build-unknown for events other than push', () => {
    for (const eventName of ['pull_request', 'workflow_dispatch', 'push ']) {
      expect(computeAppVersion({ ...releaseEnv, GITHUB_EVENT_NAME: eventName }, headOf(HEAD))).toBe(
        UNKNOWN_VERSION
      );
    }
  });

  it('returns build-unknown for refs other than exactly refs/heads/main', () => {
    for (const ref of [
      'refs/heads/feature',
      'refs/heads/main/extra',
      'refs/tags/v1.0.0',
      'main',
      'refs/heads/main ',
    ]) {
      expect(computeAppVersion({ ...releaseEnv, GITHUB_REF: ref }, headOf(HEAD))).toBe(
        UNKNOWN_VERSION
      );
    }
  });

  it('returns build-unknown when git reports a malformed HEAD', () => {
    expect(computeAppVersion(releaseEnv, () => 'not-a-sha')).toBe(UNKNOWN_VERSION);
  });

  it('never derives the version from a branch name', () => {
    // Even with git info available, no branch name may leak into the version.
    const version = computeAppVersion(
      { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/secret-branch' },
      headOf(HEAD)
    );
    expect(version).toBe(UNKNOWN_VERSION);
    expect(version).not.toContain('secret-branch');
  });
});

describe('getGitHead', () => {
  it('returns null for directories without git information', () => {
    expect(getGitHead('/nonexistent-path-should-not-exist')).toBe(null);
  });
});
