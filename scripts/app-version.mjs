/**
 * Build version computation for the published `pages/` output.
 *
 * The published pages must never carry the local branch name as version or
 * diagnostic information. Production builds therefore derive the displayed
 * version exclusively from a verified GitHub Actions release context:
 *
 *  - GITHUB_EVENT_NAME must be exactly "push"
 *  - GITHUB_REF must be exactly "refs/heads/main"
 *  - GITHUB_SHA must be a 40-character lowercase hex string that is identical
 *    to the actual `git rev-parse HEAD` (detached HEAD included)
 *
 * Only then is the version `release-<first 7 chars of the SHA>`.
 * Every other production build is reported as `build-unknown`: local builds
 * (including local `main`), source archives without git information, and
 * builds whose SHA is missing, malformed, or does not match HEAD.
 */

import { execSync } from 'node:child_process';

export const UNKNOWN_VERSION = 'build-unknown';
export const RELEASE_PREFIX = 'release-';

const FULL_SHA_PATTERN = /^[0-9a-f]{40}$/;

/**
 * @param {unknown} value
 * @returns {boolean} true when the value is a 40-char lowercase hex commit SHA
 */
export function isFullCommitSha(value) {
  return typeof value === 'string' && FULL_SHA_PATTERN.test(value);
}

/**
 * Resolve the commit SHA of HEAD, or null when git information is
 * unavailable (e.g. a source archive without `.git`) or malformed.
 * Works for detached HEAD as well, since only the commit is read.
 *
 * @param {string} [cwd]
 * @returns {string | null}
 */
export function getGitHead(cwd) {
  try {
    const head = execSync('git rev-parse HEAD', {
      cwd,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
    return isFullCommitSha(head) ? head : null;
  } catch {
    return null;
  }
}

/**
 * Compute the version text for a production build.
 *
 * @param {Record<string, string | undefined>} env environment variables
 * @param {(cwd?: string) => string | null} [getHead] HEAD resolver (injectable for tests)
 * @returns {string} `release-<sha7>` for verified release builds, else `build-unknown`
 */
export function computeAppVersion(env = {}, getHead = getGitHead) {
  const isReleaseContext = env.GITHUB_EVENT_NAME === 'push' && env.GITHUB_REF === 'refs/heads/main';

  if (isReleaseContext && isFullCommitSha(env.GITHUB_SHA)) {
    const head = getHead();
    if (head !== null && head === env.GITHUB_SHA) {
      return `${RELEASE_PREFIX}${env.GITHUB_SHA.slice(0, 7)}`;
    }
  }

  return UNKNOWN_VERSION;
}
