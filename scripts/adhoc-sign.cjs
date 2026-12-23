// electron-builder afterPack hook (macOS only).
// The app has no Apple Developer ID yet, so electron-builder skips signing.
// Without any signature, macOS on Apple Silicon reports a downloaded app as
// "damaged". An ad-hoc signature avoids that: macOS instead shows the usual
// "unidentified developer" prompt, which the user can approve in
// System Settings > Privacy & Security > Open Anyway.
const { execFileSync } = require('node:child_process');
const path = require('node:path');

exports.default = async function adhocSign(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app], { stdio: 'inherit' });
};
