// @vitest-environment node
import assert from 'node:assert/strict';
import fs from 'fs';
import { test, vi, beforeEach, afterEach } from 'vitest';

// env.js and firebaseAdmin.js are loaded fresh per case with a stubbed process.env.
// dotenv is stubbed so a local backend/.env cannot leak into these cases, and firebase-admin is a
// stand-in, so nothing here reaches Google or an emulator.
const mock = vi.hoisted(() => ({
  apps: [],
  initializeApp: null,
  cert: null,
}));

vi.mock('dotenv', () => ({ default: { config: () => ({}) } }));

vi.mock('firebase-admin', () => {
  mock.initializeApp = vi.fn(() => {
    mock.apps.push({ name: '[DEFAULT]' });
    return { name: '[DEFAULT]' };
  });
  mock.cert = vi.fn((sa) => sa);
  return {
    default: {
      apps: mock.apps,
      app: () => ({ name: '[DEFAULT]' }),
      initializeApp: (...args) => mock.initializeApp(...args),
      credential: { cert: (...args) => mock.cert(...args) },
    },
  };
});

const VARS = [
  'NODE_ENV',
  'FIREBASE_EMULATORS',
  'FIREBASE_AUTH_EMULATOR_HOST',
  'FIRESTORE_EMULATOR_HOST',
  'FIREBASE_EMULATOR_PROJECT_ID',
  'FIREBASE_SERVICE_ACCOUNT_KEY',
  'FIREBASE_SERVICE_ACCOUNT_JSON',
  'FIREBASE_SERVICE_ACCOUNT_PATH',
  'FIREBASE_PROJECT_ID',
  'FIREBASE_CLIENT_EMAIL',
  'FIREBASE_PRIVATE_KEY',
  'ALLOWED_ORIGINS',
];

const EMULATED = {
  NODE_ENV: 'development',
  FIREBASE_EMULATORS: 'true',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
  FIREBASE_EMULATOR_PROJECT_ID: 'demo-postl',
};

function stub(vars) {
  for (const name of VARS) vi.stubEnv(name, undefined);
  for (const [name, val] of Object.entries(vars)) vi.stubEnv(name, val);
}

async function loadEnv(vars) {
  stub(vars);
  return import('../src/config/env.js');
}

beforeEach(() => {
  vi.resetModules();
  mock.apps.length = 0;
  mock.initializeApp?.mockClear();
  mock.cert?.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

for (const [name, val] of [
  ['FIREBASE_EMULATORS', 'true'],
  ['FIREBASE_AUTH_EMULATOR_HOST', '127.0.0.1:9099'],
  ['FIRESTORE_EMULATOR_HOST', '127.0.0.1:8080'],
  // The SDKs treat any non-empty value as "emulator on" (no trim), so whitespace must be refused too.
  ['FIREBASE_AUTH_EMULATOR_HOST', ' '],
  ['FIRESTORE_EMULATOR_HOST', ' '],
]) {
  test(`production refuses to start with ${name}=${JSON.stringify(val)}, and names it`, async () => {
    await assert.rejects(
      loadEnv({ NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://postl.vercel.app', [name]: val }),
      (err) => err.message.includes('not allowed in production') && err.message.includes(name),
    );
  });
}

test('production with the full emulator set is refused', async () => {
  await assert.rejects(
    loadEnv({ ...EMULATED, NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://postl.vercel.app' }),
    /FIREBASE_EMULATORS, FIREBASE_AUTH_EMULATOR_HOST, FIRESTORE_EMULATOR_HOST/,
  );
});

test('a half-emulated backend is refused: the flag with one host missing', async () => {
  await assert.rejects(loadEnv({ ...EMULATED, FIRESTORE_EMULATOR_HOST: undefined }), /needs both emulator hosts.*FIRESTORE_EMULATOR_HOST/);
  vi.resetModules();
  await assert.rejects(loadEnv({ ...EMULATED, FIREBASE_AUTH_EMULATOR_HOST: undefined }), /needs both emulator hosts.*FIREBASE_AUTH_EMULATOR_HOST/);
});

test('a half-emulated backend is refused: a host without the flag', async () => {
  await assert.rejects(loadEnv({ FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' }), /FIREBASE_AUTH_EMULATOR_HOST is set without FIREBASE_EMULATORS=true/);
  vi.resetModules();
  await assert.rejects(loadEnv({ FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' }), /FIRESTORE_EMULATOR_HOST is set without FIREBASE_EMULATORS=true/);
  vi.resetModules();
  await assert.rejects(
    loadEnv({ ...EMULATED, FIREBASE_EMULATORS: 'false' }),
    /FIREBASE_AUTH_EMULATOR_HOST and FIRESTORE_EMULATOR_HOST are set without/,
  );
});

test('a project id that does not start with demo- is refused', async () => {
  await assert.rejects(loadEnv({ ...EMULATED, FIREBASE_EMULATOR_PROJECT_ID: 'postl-0' }), /FIREBASE_EMULATOR_PROJECT_ID must start with "demo-"/);
});

test('emulator mode initialises with no key, never reads the service-account file, and reports emulated', async () => {
  const readSpy = vi.spyOn(fs, 'readFileSync');
  const existsSpy = vi.spyOn(fs, 'existsSync');
  stub({ ...EMULATED, FIREBASE_SERVICE_ACCOUNT_PATH: 'C:/nowhere/service-account.json' });
  const { env } = await import('../src/config/env.js');
  assert.equal(env.firebaseEmulators, true);
  const { initializeFirebaseAdmin, getFirebaseAdminState } = await import('../src/config/firebaseAdmin.js');
  const state = initializeFirebaseAdmin();
  assert.deepEqual(state, { initialized: true, unavailableReason: '', projectId: 'demo-postl', emulated: true });
  assert.deepEqual(getFirebaseAdminState(), state);
  assert.equal(mock.initializeApp.mock.calls.length, 1);
  assert.deepEqual(mock.initializeApp.mock.calls[0][0], { projectId: 'demo-postl' });
  assert.equal(mock.cert.mock.calls.length, 0);
  const touchedKeyPath = [...readSpy.mock.calls, ...existsSpy.mock.calls].some(([p]) => /service-account/i.test(String(p)));
  assert.equal(touchedKeyPath, false);
  // Fresh imports of env.js and firebaseAdmin.js can exceed vitest's 5 s default under a loaded parallel run.
}, 30_000);

test('the emulated Firestore ok message mentions neither Google nor a key; the real one is unchanged', async () => {
  stub(EMULATED);
  const admin = await import('../src/config/firebaseAdmin.js');
  assert.doesNotMatch(admin.FIRESTORE_CHECK_OK_EMULATED, /Google|key/);
  assert.equal(admin.FIRESTORE_CHECK_OK_REAL, 'Firestore check ok: Google accepted the service-account key');

  const get = vi.fn(async () => ({ exists: false }));
  const firestore = { collection: () => ({ doc: () => ({ get }) }) };
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };

  const emulatedResult = await admin.runFirestoreCheck({ firestore, log, adminState: { initialized: true, unavailableReason: '', projectId: 'demo-postl', emulated: true } });
  assert.equal(emulatedResult.status, 'ok');
  assert.equal(log.info.mock.calls[0][0], 'Firestore check ok: the local Firestore emulator answered');
  assert.doesNotMatch(log.info.mock.calls[0][0], /Google|key/);

  const realResult = await admin.runFirestoreCheck({ firestore, log, adminState: { initialized: true, unavailableReason: '', projectId: 'postl-0', emulated: false } });
  assert.equal(realResult.status, 'ok');
  assert.equal(log.info.mock.calls[1][0], 'Firestore check ok: Google accepted the service-account key');
});

test('real mode is unchanged: no emulator variables means emulated is false and a key is required', async () => {
  stub({ NODE_ENV: 'development', FIREBASE_SERVICE_ACCOUNT_PATH: 'C:/nowhere/service-account.json' });
  const { env } = await import('../src/config/env.js');
  assert.equal(env.firebaseEmulators, false);
  const { initializeFirebaseAdmin } = await import('../src/config/firebaseAdmin.js');
  const state = initializeFirebaseAdmin();
  assert.deepEqual(state, { initialized: false, unavailableReason: 'firebase_admin_not_configured', projectId: '', emulated: false });
  assert.equal(mock.initializeApp.mock.calls.length, 0);
});

test('real mode with a key initialises with the certificate, not the emulator path', async () => {
  stub({
    NODE_ENV: 'development',
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({ project_id: 'postl-0', client_email: 'x@example.test', private_key: 'not-a-real-key' }),
  });
  const { initializeFirebaseAdmin } = await import('../src/config/firebaseAdmin.js');
  const state = initializeFirebaseAdmin();
  assert.deepEqual(state, { initialized: true, unavailableReason: '', projectId: 'postl-0', emulated: false });
  assert.equal(mock.cert.mock.calls.length, 1);
  assert.equal(mock.initializeApp.mock.calls[0][0].projectId, undefined);
});
