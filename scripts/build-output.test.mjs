/**
 * End-to-end regression tests for `npm run build` output (`pages/`).
 *
 * Covers the delivery contract of the published pages:
 *  - the footer version is baked into the static HTML before any script runs
 *    (`build-unknown` locally, `release-<sha7>` only for a verified push to
 *    refs/heads/main whose GITHUB_SHA matches the actual HEAD),
 *  - no local branch name or commit is published as version or diagnostic
 *    information in HTML, scripts, styles, or source maps,
 *  - the entry script is pinned by an SRI attribute and a meta tag carrying
 *    its SHA-256, so a foreign build's entry script cannot initialize the
 *    calculator,
 *  - source maps of the entry script still resolve calculator
 *    initialization and result display to their TypeScript sources.
 */

import { describe, it, expect } from 'vitest';
import { execFileSync, execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const pagesDir = join(repoRoot, 'pages');

const BUILD_TIMEOUT_MS = 300_000;

/** Run the real delivery build with a controlled environment. */
function runBuild(extraEnv = {}) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('GITHUB_')) {
      delete env[key];
    }
  }
  Object.assign(env, extraEnv);

  try {
    execFileSync('npm', ['run', 'build'], {
      cwd: repoRoot,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: BUILD_TIMEOUT_MS,
    });
  } catch (error) {
    throw new Error(
      `npm run build failed:\n${error.stdout ?? ''}\n${error.stderr ?? ''}\n${error.message}`
    );
  }
}

function tryGitHead() {
  try {
    const head = execSync('git rev-parse HEAD', {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return /^[0-9a-f]{40}$/.test(head) ? head : null;
  } catch {
    return null;
  }
}

function tryGitBranch() {
  try {
    return (
      execSync('git rev-parse --abbrev-ref HEAD', {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim() || null
    );
  } catch {
    return null;
  }
}

function listFilesRecursively(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listFilesRecursively(fullPath));
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

function readBuiltPage() {
  const html = readFileSync(join(pagesDir, 'index.html'), 'utf8');
  const srcMatch = html.match(/<script\b[^>]*\bsrc="(?:\.\/)?(assets\/[^"]+\.js)"/);
  expect(srcMatch, 'index.html references an entry script').not.toBe(null);
  const entrySrc = srcMatch[1];
  const entryBytes = readFileSync(join(pagesDir, entrySrc));
  const entryCode = entryBytes.toString('utf8');
  return { html, entrySrc, entryBytes, entryCode };
}

function expectIntegrityPin({ html, entrySrc, entryBytes }) {
  const hex = createHash('sha256').update(entryBytes).digest('hex');
  const base64 = createHash('sha256').update(entryBytes).digest('base64');

  // SRI: the browser refuses to execute a foreign build's entry script.
  const scriptTag = html.match(
    new RegExp(`<script\\b[^>]*${entrySrc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^>]*>`)
  );
  expect(scriptTag, 'entry script tag found').not.toBe(null);
  expect(scriptTag[0]).toContain(`integrity="sha256-${base64}"`);

  // Meta tag for the runtime self-check in src/entry-integrity.ts.
  expect(html).toContain(`<meta name="app-entry-sha256" content="${hex}" />`);
}

function expectNoLocalGitInfoLeaked() {
  const head = tryGitHead();
  const branch = tryGitBranch();
  // Branch names like HEAD/main/master also appear in library code and file
  // names, so only distinctive branch names make a reliable scan target.
  const branchIsDistinctive = branch && !['HEAD', 'main', 'master'].includes(branch);

  const files = listFilesRecursively(pagesDir);
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    if (head) {
      expect(content, `${file} must not contain the HEAD commit`).not.toContain(head);
      expect(content, `${file} must not contain the short HEAD commit`).not.toContain(
        head.slice(0, 7)
      );
    }
    if (branchIsDistinctive) {
      expect(content, `${file} must not contain the local branch name`).not.toContain(branch);
    }
  }
}

describe.sequential('npm run build output contract', () => {
  describe('release build (verified push to refs/heads/main)', () => {
    const head = tryGitHead();

    it.runIf(head !== null)(
      'publishes release-<sha7> and nothing else',
      { timeout: BUILD_TIMEOUT_MS },
      () => {
        runBuild({
          GITHUB_EVENT_NAME: 'push',
          GITHUB_REF: 'refs/heads/main',
          GITHUB_SHA: head,
        });

        const { html, entryCode } = readBuiltPage();
        const expectedVersion = `release-${head.slice(0, 7)}`;

        // Version is part of the static HTML, visible before scripts run.
        expect(html).toContain(`<span id="app-version">${expectedVersion}</span>`);
        // The runtime writes the same value, so the footer does not change.
        expect(entryCode).toContain(`"${expectedVersion}"`);
        expect(html).not.toContain('build-unknown');
        expect(entryCode).not.toContain('build-unknown');

        // Only the 7-char prefix is published, never the full SHA.
        expect(html).not.toContain(head);
        expect(entryCode).not.toContain(head);

        expectIntegrityPin(readBuiltPage());
      }
    );
  });

  describe('local build (no GitHub release context)', () => {
    it(
      'publishes build-unknown without leaking local git information',
      { timeout: BUILD_TIMEOUT_MS },
      () => {
        runBuild();

        const page = readBuiltPage();
        const { html, entrySrc, entryCode } = page;

        // Version is baked into the static HTML and matches the runtime value.
        expect(html).toContain('<span id="app-version">build-unknown</span>');
        expect(entryCode).toContain('"build-unknown"');
        expect(html).not.toContain('release-');
        expect(entryCode).not.toContain('release-');

        // The entry script is pinned against foreign builds.
        expectIntegrityPin(page);

        // No local branch name or commit anywhere in pages/ (HTML, scripts,
        // styles, source maps).
        expectNoLocalGitInfoLeaked();

        // The entry script keeps a source map that resolves calculator
        // initialization and result display to their TypeScript sources.
        expect(entryCode).toContain(`//# sourceMappingURL=${entrySrc.split('/').pop()}.map`);
        const mapPath = join(pagesDir, `${entrySrc}.map`);
        expect(existsSync(mapPath), 'entry source map exists').toBe(true);
        const map = JSON.parse(readFileSync(mapPath, 'utf8'));
        expect(map.mappings.length).toBeGreaterThan(0);

        const mainIndex = map.sources.findIndex((s) => s.endsWith('/src/main.ts'));
        const uiIndex = map.sources.findIndex((s) => s.endsWith('/src/ui.ts'));
        const calculatorIndex = map.sources.findIndex((s) => s.endsWith('/src/calculator.ts'));
        expect(mainIndex, 'main.ts in entry source map').toBeGreaterThanOrEqual(0);
        expect(uiIndex, 'ui.ts in entry source map').toBeGreaterThanOrEqual(0);
        expect(calculatorIndex, 'calculator.ts in entry source map').toBeGreaterThanOrEqual(0);
        // Calculator initialization stays locatable in src/main.ts ...
        expect(map.sourcesContent[mainIndex]).toContain('initApp');
        expect(map.sourcesContent[mainIndex]).toContain('DOMContentLoaded');
        // ... and result display in src/ui.ts.
        expect(map.sourcesContent[uiIndex]).toContain('displayResults');
      }
    );
  });
});
