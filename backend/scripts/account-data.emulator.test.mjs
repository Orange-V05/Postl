// Spec 012 emulator integration test: export and delete through the real Express app, against the
// Firebase Auth and Firestore emulators. Not part of `npm run test:unit`; run it with
// `npm run test:emulator`, which starts its own emulators (firebase.account-test.json,
// project demo-postl-account, ports 9199/8282) so it never touches the dev stack or a real project.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
if (!authHost || !firestoreHost) {
  throw new Error('Run this through `npm run test:emulator`: FIREBASE_AUTH_EMULATOR_HOST and FIRESTORE_EMULATOR_HOST must be set by the emulators.');
}

const PROJECT_ID = 'demo-postl-account';
// Set before the app (and env.js) load. Node env vars win over backend/.env (dotenv never overrides).
Object.assign(process.env, {
  NODE_ENV: 'test',
  FIREBASE_EMULATORS: 'true',
  FIREBASE_EMULATOR_PROJECT_ID: PROJECT_ID,
  FLAG_DATA_CONTROLS: 'true',
});

const { createApp } = await import('../src/app.js');
const { getFirebaseAdmin, getFirebaseFirestore } = await import('../src/config/firebaseAdmin.js');
const { setFlag } = await import('../src/config/flags.js');
const { Timestamp } = await import('firebase-admin/firestore');

const admin = getFirebaseAdmin();
assert.ok(admin, 'Firebase Admin initialised against the emulators');
const auth = admin.auth();
const db = getFirebaseFirestore();

const PASSWORD = 'throwaway-emulator-only';
const ALICE_POSTS = 405; // more than one delete batch of 400

let server;
let base;
const tokens = {};

async function clearEmulators() {
  await fetch(`http://${firestoreHost}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://${authHost}/emulator/v1/projects/${PROJECT_ID}/accounts`, { method: 'DELETE' });
}

async function mintIdToken(email) {
  const res = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=emulator-key`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
  });
  const body = await res.json();
  assert.equal(res.status, 200, `sign-in for ${email}: ${JSON.stringify(body.error || {})}`);
  return body.idToken;
}

async function seed(uid, postCount) {
  const created = Timestamp.fromDate(new Date('2026-11-01T10:00:00Z'));
  for (let start = 0; start < postCount; start += 400) {
    const batch = db.batch();
    for (let i = start; i < Math.min(postCount, start + 400); i += 1) {
      batch.set(db.collection('posts').doc(`${uid}-post-${i}`), { userId: uid, content: `${uid} draft ${i}`, createdAt: created });
    }
    await batch.commit();
  }
  const batch = db.batch();
  batch.set(db.collection('brands').doc(`${uid}-brand`), { userId: uid, name: `${uid} voice`, voiceProfile: { version: 'v1', signatureWords: ['roast'] } });
  batch.set(db.collection('campaigns').doc(`${uid}-campaign`), { userId: uid, name: `${uid} launch` });
  batch.set(db.collection('feedback').doc(`${uid}-fb-server`), { uid, type: 'like', createdAt: '2026-12-01T00:00:00.000Z' });
  batch.set(db.collection('feedback').doc(`${uid}-fb-client`), { userId: uid, type: 'idea', message: 'client fallback' });
  batch.set(db.collection('usageQuotas').doc(`${uid}_generation_2026-12-04`), { uid, used: 2, limit: 10 });
  batch.set(db.collection('users').doc(uid), { createdAt: created });
  await batch.commit();
}

async function countOwned(uid) {
  const count = async (name, field) => (await db.collection(name).where(field, '==', uid).get()).size;
  return {
    posts: await count('posts', 'userId'),
    brands: await count('brands', 'userId'),
    campaigns: await count('campaigns', 'userId'),
    feedback: (await count('feedback', 'userId')) + (await count('feedback', 'uid')),
    usageQuotas: await count('usageQuotas', 'uid'),
    users: (await db.collection('users').doc(uid).get()).exists ? 1 : 0,
  };
}

const request = (path, { token, method = 'GET', body } = {}) => fetch(`${base}${path}`, {
  method,
  headers: {
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(body ? { 'content-type': 'application/json' } : {}),
  },
  body: body ? JSON.stringify(body) : undefined,
});
const CONFIRM = { confirm: 'DELETE MY ACCOUNT' };

before(async () => {
  await clearEmulators();
  for (const uid of ['alice', 'bob']) {
    await auth.createUser({ uid, email: `${uid}@postl.test`, password: PASSWORD });
  }
  await seed('alice', ALICE_POSTS);
  await seed('bob', 3);
  tokens.alice = await mintIdToken('alice@postl.test');
  tokens.bob = await mintIdToken('bob@postl.test');

  const app = createApp();
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await clearEmulators();
  await admin.app().delete();
});

describe('account export and delete against the emulators', () => {
  test('a request without a token gets 401', async () => {
    assert.equal((await request('/account/export')).status, 401);
    assert.equal((await request('/account/delete', { method: 'POST', body: CONFIRM })).status, 401);
  });

  test('with the flag off, both routes are 404', async () => {
    setFlag('dataControls', false);
    try {
      assert.equal((await request('/account/export', { token: tokens.alice })).status, 404);
      assert.equal((await request('/account/delete', { token: tokens.alice, method: 'POST', body: CONFIRM })).status, 404);
    } finally {
      setFlag('dataControls', true);
    }
    assert.equal((await countOwned('alice')).posts, ALICE_POSTS);
  });

  test("export returns alice's seeded documents with correct counts, and none of bob's", async () => {
    const res = await request('/account/export?uid=bob', { token: tokens.alice });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /attachment; filename="postl-data-\d{4}-\d{2}-\d{2}\.json"/);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const data = await res.json();
    assert.equal(data.format, 'postl-export');
    assert.equal(data.account.uid, 'alice');
    assert.equal(data.account.email, 'alice@postl.test');
    assert.equal(data.posts.length, ALICE_POSTS);
    assert.equal(data.brands.length, 1);
    assert.deepEqual(data.brands[0].voiceProfile, { version: 'v1', signatureWords: ['roast'] });
    assert.equal(data.campaigns.length, 1);
    assert.deepEqual(data.feedback.map((f) => f.id).sort(), ['alice-fb-client', 'alice-fb-server']);
    assert.equal(data.usageQuotas.length, 1);
    assert.equal(data.users.length, 1);
    assert.equal(data.posts[0].createdAt, '2026-11-01T10:00:00.000Z');
    assert.ok(!JSON.stringify(data).includes('bob'), "no trace of bob's data");
  });

  test("delete removes all of alice's data and her auth user; bob is untouched; a second delete returns zeros", async () => {
    const bobBefore = await countOwned('bob');
    const res = await request('/account/delete', { token: tokens.alice, method: 'POST', body: CONFIRM });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.data, { deleted: { posts: ALICE_POSTS, brands: 1, campaigns: 1, feedback: 2, usageQuotas: 1, users: 1 }, authDeleted: true });

    assert.deepEqual(await countOwned('alice'), { posts: 0, brands: 0, campaigns: 0, feedback: 0, usageQuotas: 0, users: 0 });
    await assert.rejects(() => auth.getUser('alice'), (err) => err.code === 'auth/user-not-found');

    assert.deepEqual(await countOwned('bob'), bobBefore);
    assert.deepEqual(bobBefore, { posts: 3, brands: 1, campaigns: 1, feedback: 2, usageQuotas: 1, users: 1 });
    assert.equal((await auth.getUser('bob')).email, 'bob@postl.test');

    // A second delete returns zeros. Through the route, the emulator's verifyIdToken always looks the
    // user up (the Admin SDK forces that check against the Auth emulator), so the old token gets 401.
    // Production skips that lookup, which is the unit-tested route path; here the service is called directly.
    const { deleteUserData } = await import('../src/services/account/accountData.service.js');
    assert.deepEqual(await deleteUserData('alice'), { deleted: { posts: 0, brands: 0, campaigns: 0, feedback: 0, usageQuotas: 0, users: 0 }, authDeleted: true });
    const again = await request('/account/delete', { token: tokens.alice, method: 'POST', body: CONFIRM });
    assert.equal(again.status, 401);
    assert.deepEqual(await countOwned('bob'), bobBefore);

    // bob can still export his own data.
    const bobExport = await (await request('/account/export', { token: tokens.bob })).json();
    assert.equal(bobExport.posts.length, 3);
  });
});
