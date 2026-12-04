// @vitest-environment node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'vitest';
import { checkSeedEnvironment, readSeedFile, seedEmulator } from './seed-emulator.mjs';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'seed-emulator.mjs');
const EMULATED = {
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
  FIREBASE_EMULATOR_PROJECT_ID: 'demo-postl',
};

function notFound() {
  return Object.assign(new Error('no user'), { code: 'auth/user-not-found' });
}

// In-memory stand-ins for the Admin SDK's auth and Firestore.
function fakeFirebase() {
  const users = new Map();
  const docs = new Map();
  const auth = {
    async getUser(uid) { if (!users.has(uid)) throw notFound(); return users.get(uid); },
    async getUserByEmail(email) {
      const user = [...users.values()].find((u) => u.email === email);
      if (!user) throw notFound();
      return user;
    },
    async createUser(u) { if (users.has(u.uid)) throw new Error('uid exists'); users.set(u.uid, { ...u }); },
    async updateUser(uid, patch) { users.set(uid, { ...users.get(uid), ...patch }); },
    async deleteUser(uid) { users.delete(uid); },
  };
  const firestore = {
    collection: (c) => ({ doc: (id) => ({ set: async (data) => { docs.set(`${c}/${id}`, data); } }) }),
  };
  return { users, docs, auth, firestore };
}

test('refuses without both emulator hosts, with a remote host, a non-demo project, or in production', () => {
  assert.equal(checkSeedEnvironment({}).ok, false);
  assert.equal(checkSeedEnvironment({ ...EMULATED, FIRESTORE_EMULATOR_HOST: '' }).ok, false);
  assert.equal(checkSeedEnvironment({ ...EMULATED, FIREBASE_AUTH_EMULATOR_HOST: undefined }).ok, false);
  assert.equal(checkSeedEnvironment({ ...EMULATED, FIRESTORE_EMULATOR_HOST: 'firestore.example.com:443' }).ok, false);
  assert.equal(checkSeedEnvironment({ ...EMULATED, FIREBASE_EMULATOR_PROJECT_ID: 'postl-0' }).ok, false);
  assert.equal(checkSeedEnvironment({ ...EMULATED, FIREBASE_EMULATOR_PROJECT_ID: '' }).ok, false);
  assert.equal(checkSeedEnvironment({ ...EMULATED, NODE_ENV: 'production' }).ok, false);
  assert.deepEqual(checkSeedEnvironment(EMULATED), { ok: true, projectId: 'demo-postl', authHost: '127.0.0.1:9099', firestoreHost: '127.0.0.1:8080' });
});

test('run with no emulator env, the script exits non-zero before loading the SDK', () => {
  const env = { ...process.env };
  for (const name of Object.keys(EMULATED)) delete env[name];
  const result = spawnSync(process.execPath, [script], { env, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /refusing to run/);
});

test('the seed file is emulator-only and complete', () => {
  const seed = readSeedFile();
  assert.equal(seed.uid, 'qa-seed-user');
  assert.equal(seed.email, 'qa@postl.test');
  assert.equal(seed.brandName, 'QA Seed Brand');
  assert.equal(seed.password.length >= 6, true);
});

test('seeding twice leaves exactly one seed user, one brand with a voice profile and one active campaign', async () => {
  const seed = readSeedFile();
  const fb = fakeFirebase();
  const serverTimestamp = () => 'server-time';
  const first = await seedEmulator({ auth: fb.auth, firestore: fb.firestore, seed, serverTimestamp });
  const second = await seedEmulator({ auth: fb.auth, firestore: fb.firestore, seed, serverTimestamp });
  assert.equal(first.user, 'created');
  assert.equal(second.user, 'updated');
  assert.deepEqual([...fb.users.keys()], ['qa-seed-user']);
  assert.deepEqual([...fb.docs.keys()].sort(), ['brands/qa-seed-brand', 'campaigns/qa-seed-campaign']);
  const brand = fb.docs.get('brands/qa-seed-brand');
  assert.equal(brand.userId, 'qa-seed-user');
  assert.equal(brand.brandName, 'QA Seed Brand');
  assert.ok(brand.voiceProfile, 'the brand has a voice profile');
  assert.equal(typeof brand.voiceProfileUpdatedAt, 'string');
  const campaign = fb.docs.get('campaigns/qa-seed-campaign');
  assert.equal(campaign.userId, 'qa-seed-user');
  assert.equal(campaign.status, 'active');
});

test('a throwaway user holding the seed email is replaced by the seed user', async () => {
  const seed = readSeedFile();
  const fb = fakeFirebase();
  fb.users.set('someone-else', { uid: 'someone-else', email: seed.email });
  await seedEmulator({ auth: fb.auth, firestore: fb.firestore, seed, serverTimestamp: () => 'now' });
  assert.deepEqual([...fb.users.keys()], ['qa-seed-user']);
});
