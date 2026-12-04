// `npm run dev:emulated`: the local app on the Firebase emulators (project demo-postl).
// Starts the Auth and Firestore emulators, the backend (which waits for them and seeds the QA user),
// and the frontend in emulator mode. Stops all three when one exits or on Ctrl+C.
// Same ports as the real stack (3005, 4000), so stop the real stack first.
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWindows = process.platform === 'win32';
const PORTS = [
  { port: 3005, what: 'frontend' },
  { port: 4000, what: 'backend' },
  { port: 8080, what: 'Firestore emulator' },
  { port: 9099, what: 'Auth emulator' },
];

// One command string with shell: true, because firebase and npm are .cmd files on Windows.
function hasTool(commandLine) {
  const result = spawnSync(commandLine, { shell: true, stdio: 'ignore' });
  return result.status === 0;
}

function portInUse(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    socket.setTimeout(1000);
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('timeout', () => { socket.destroy(); resolve(false); });
    socket.once('error', () => resolve(false));
  });
}

const missing = [];
if (!hasTool('firebase --version')) missing.push('Firebase CLI: npm install -g firebase-tools');
if (!hasTool('java -version')) missing.push('Java 11 or newer (the Firestore emulator needs it): https://adoptium.net');
if (missing.length > 0) {
  console.error('dev:emulated needs:');
  for (const item of missing) console.error(`  - ${item}`);
  process.exit(1);
}

const busy = [];
for (const { port, what } of PORTS) {
  if (await portInUse(port)) busy.push(`${port} (${what})`);
}
if (busy.length > 0) {
  console.error(`dev:emulated: ${busy.length > 1 ? 'ports' : 'port'} ${busy.join(', ')} ${busy.length > 1 ? 'are' : 'is'} already in use. Stop the real stack first.`);
  process.exit(1);
}

const children = [];
let stopping = false;

function stopAll(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode !== null || !child.pid) continue;
    if (isWindows) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else {
      try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGTERM'); }
    }
  }
  process.exit(code);
}

function prefixLines(stream, label, out) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) out.write(`[${label}] ${line}\n`);
  });
  stream.on('end', () => { if (buffer) out.write(`[${label}] ${buffer}\n`); });
}

function start(label, script) {
  const child = spawn(`npm run ${script}`, { cwd: root, shell: true, detached: !isWindows, stdio: ['ignore', 'pipe', 'pipe'] });
  prefixLines(child.stdout, label, process.stdout);
  prefixLines(child.stderr, label, process.stderr);
  child.on('exit', (code) => {
    if (stopping) return;
    console.error(`[${label}] exited with code ${code}. Stopping the emulated stack.`);
    stopAll(code || 1);
  });
  children.push(child);
}

process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));

start('emulators', 'emulators');
start('api', 'dev:emulated:api');
start('web', 'dev:emulated:web');
console.log('dev:emulated: starting the emulators (9099, 8080), backend (4000) and frontend (3005) on project demo-postl. Ctrl+C stops all three.');
