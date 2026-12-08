import { defineConfig } from 'vite';
import { resolve } from 'path';
import { execSync } from 'child_process';
import { computeAppVersion } from './scripts/app-version.mjs';
import { pagesPostprocessPlugin } from './scripts/pages-postprocess.mjs';

// Dev-only git information: the local branch and short commit are shown in
// the footer during `npm run dev`, but must never end up in the published
// `pages/` output.
function getGitInfo() {
  try {
    const branch = execSync('git rev-parse --abbrev-ref HEAD').toString().trim();
    const commit = execSync('git rev-parse --short HEAD').toString().trim();
    return { branch, commit };
  } catch (error) {
    console.warn('Could not get git info:', error);
    return { branch: 'unknown', commit: 'unknown' };
  }
}

export default defineConfig(({ command }) => {
  const isProductionBuild = command === 'build';

  // Production builds derive the version solely from the verified GitHub
  // Actions release context (see scripts/app-version.mjs); everything else
  // is reported as "build-unknown". Dev builds keep showing the local
  // branch and short commit in the footer.
  let appVersion;
  if (isProductionBuild) {
    appVersion = computeAppVersion(process.env);
    console.log(`Build version: ${appVersion}`);
  } else {
    const gitInfo = getGitInfo();
    appVersion = `${gitInfo.branch}-${gitInfo.commit}`;
  }

  return {
    root: 'src',
    base: './',
    publicDir: 'public',
    plugins: isProductionBuild ? [pagesPostprocessPlugin(appVersion)] : [],
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
    },
    build: {
      outDir: '../pages',
      emptyOutDir: true,
      sourcemap: true, // Generate source maps for production
      cssCodeSplit: false,
      rollupOptions: {
        input: {
          main: resolve(__dirname, 'src/index.html'),
        },
      },
    },
    css: {
      lightningcss: {
        errorRecovery: false,
      },
    },
    logLevel: 'info',
  };
});
