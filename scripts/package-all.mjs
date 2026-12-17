import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { build, Platform } from 'electron-builder';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DIST_ROOT = path.join(REPO_ROOT, 'dist');
const STAGE_ROOT = path.join(DIST_ROOT, 'stage');
const BUILD_ROOT = path.join(DIST_ROOT, 'build');
const RELEASE_ROOT = path.join(DIST_ROOT, 'release');

const TARGETS = [
  { appId: 'host', productName: 'LibertyConnect-Host', description: 'Liberty Connect Host Studio' },
  { appId: 'phone', productName: 'LibertyConnect-Phone', description: 'Liberty Connect Phone' },
  { appId: 'tablet', productName: 'LibertyConnect-Tablet', description: 'Liberty Connect Tablet MDT' },
];

function sha256File(filePath) {
  const hash = createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

async function main() {
  fs.rmSync(DIST_ROOT, { recursive: true, force: true });
  fs.mkdirSync(STAGE_ROOT, { recursive: true });
  fs.mkdirSync(BUILD_ROOT, { recursive: true });
  fs.mkdirSync(RELEASE_ROOT, { recursive: true });

  const sumLines = [];

  for (const target of TARGETS) {
    const srcOut = path.join(REPO_ROOT, 'apps', target.appId, 'out');
    if (!fs.existsSync(path.join(srcOut, 'main', 'index.js'))) {
      throw new Error(`Missing built output for ${target.appId} at ${srcOut}. Run npm run build:apps first.`);
    }

    const stageDir = path.join(STAGE_ROOT, target.appId);
    const buildDir = path.join(BUILD_ROOT, target.appId);
    fs.mkdirSync(stageDir, { recursive: true });
    fs.mkdirSync(buildDir, { recursive: true });

    // Strict per-app allowlist staging: ONLY compiled out/** + minimal manifest (zero node_modules, zero Host code in Phone/Tablet)
    fs.cpSync(srcOut, path.join(stageDir, 'out'), { recursive: true });

    const iconIcoPath = path.join(REPO_ROOT, 'assets', 'icons', `${target.appId}.ico`);
    const iconPngPath = path.join(REPO_ROOT, 'assets', 'icons', `${target.appId}.png`);
    if (!fs.existsSync(iconIcoPath) || !fs.existsSync(iconPngPath)) {
      throw new Error(
        `Missing custom app icons for ${target.appId} in assets/icons/. Run node scripts/generate-icons.mjs first.`,
      );
    }
    fs.copyFileSync(iconPngPath, path.join(stageDir, 'out', 'icon.png'));

    fs.writeFileSync(
      path.join(stageDir, 'package.json'),
      JSON.stringify(
        {
          name: `liberty-connect-${target.appId}`,
          version: '0.1.0',
          description: target.description,
          author: 'Liberty Connect',
          license: 'UNLICENSED',
          type: 'module',
          main: './out/main/index.js',
        },
        null,
        2,
      ),
      'utf8',
    );

    console.log(`\nPackaging ${target.productName} (Windows x64 portable)...`);
    await build({
      targets: Platform.WINDOWS.createTarget(['portable'], 1), // Arch.x64 = 1
      publish: 'never',
      config: {
        appId: `com.libertyconnect.${target.appId}`,
        productName: target.productName,
        electronVersion: '45.8.1',
        asar: true,
        npmRebuild: false,
        buildDependenciesFromSource: false,
        nodeGypRebuild: false,
        publish: null,
        directories: {
          app: stageDir,
          output: buildDir,
        },
        files: ['out/**/*', 'package.json'],
        win: {
          icon: iconIcoPath,
          target: [{ target: 'portable', arch: ['x64'] }],
          signExecutable: false,
          artifactName: '${productName}.exe',
        },
        portable: {
          artifactName: '${productName}.exe',
        },
      },
    });

    const builtExe = path.join(buildDir, `${target.productName}.exe`);
    if (!fs.existsSync(builtExe)) {
      throw new Error(`Expected portable executable missing at ${builtExe}`);
    }
    const releaseExe = path.join(RELEASE_ROOT, `${target.productName}.exe`);
    fs.copyFileSync(builtExe, releaseExe);

    const digest = sha256File(releaseExe);
    const sizeBytes = fs.statSync(releaseExe).size;
    sumLines.push(`${digest}  ${target.productName}.exe`);
    console.log(`Built ${releaseExe} (${sizeBytes} bytes, sha256=${digest})`);
  }

  const manifestPath = path.join(RELEASE_ROOT, 'SHA256SUMS.txt');
  fs.writeFileSync(manifestPath, `${sumLines.join('\n')}\n`, 'utf8');
  console.log(`\nWrote ${manifestPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
