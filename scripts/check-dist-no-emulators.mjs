// Runs after `vite build` in `npm run build`. Fails the build if dist/ carries any trace of the local
// Firebase emulator path: the emulator host, the dev-only log line, or the emulator flag baked in as on.
// The bare flag name is allowed: the production config validator names it when it refuses the flag.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.resolve(process.argv[2] || path.join(root, 'dist'));

const FORBIDDEN = [
  { label: 'emulator host 127.0.0.1:9099', pattern: /127\.0\.0\.1:9099/ },
  { label: 'emulator log line', pattern: /POSTL: using Firebase emulators/ },
  { label: 'VITE_USE_FIREBASE_EMULATORS set to true', pattern: /VITE_USE_FIREBASE_EMULATORS["'`]?\s*:\s*["'`]?true/ },
];

function listFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(full);
    return /\.(js|mjs|cjs|html|css|json|map|txt)$/i.test(entry.name) ? [full] : [];
  });
}

if (!fs.existsSync(distDir)) {
  console.error(`check-dist-no-emulators: ${distDir} does not exist. Run vite build first.`);
  process.exit(1);
}

const findings = [];
for (const file of listFiles(distDir)) {
  const text = fs.readFileSync(file, 'utf8');
  for (const { label, pattern } of FORBIDDEN) {
    if (pattern.test(text)) findings.push(`${path.relative(root, file)}: ${label}`);
  }
}

if (findings.length > 0) {
  console.error('check-dist-no-emulators: the build contains the local Firebase emulator path:');
  for (const finding of findings) console.error(`  ${finding}`);
  process.exit(1);
}
console.log('check-dist-no-emulators: ok, no emulator host, flag or log line in dist/');
