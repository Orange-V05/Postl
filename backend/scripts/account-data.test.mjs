// @vitest-environment node
import assert from 'node:assert/strict';
import { afterAll, beforeAll, beforeEach, describe, test, vi } from 'vitest';
import express from 'express';

// Spec 012: export and delete my data. Fake Firestore and Auth (in the style of quota-service.test.mjs);
// authenticate is a stand-in that "verifies" the uid from a test header. No Firebase calls.

function fakeTimestamp(iso) {
  return { toDate: () => new Date(iso) };
}

function fakeFirestore(seed = {}) {
  // seed: { collection: { docId: data } }
  const data = new Map(Object.entries(seed).map(([name, docs]) => [name, new Map(Object.entries(docs))]));
  const stats = { batches: [], queries: [] };
  const coll = (name) => {
    if (!data.has(name)) data.set(name, new Map());
    return data.get(name);
  };
  const docRef = (name, id) => ({
    id,
    collection: name,
    async get() {
      const value = coll(name).get(id);
      return { id, exists: value !== undefined, data: () => value };
    },
    async delete() { coll(name).delete(id); },
  });
  const query = (name, field, value, max = Infinity) => ({
    limit(n) { return query(name, field, value, n); },
    async get() {
      stats.queries.push({ name, field, value, max });
      const docs = [...coll(name).entries()]
        .filter(([, doc]) => doc[field] === value)
        .slice(0, max)
        .map(([id, doc]) => ({ id, ref: docRef(name, id), data: () => doc }));
      return { docs, empty: docs.length === 0, size: docs.length };
    },
  });
  return {
    data,
    stats,
    collection(name) {
      return {
        doc: (id) => docRef(name, id),
        where: (field, op, value) => {
          assert.equal(op, '==');
          return query(name, field, value);
        },
      };
    },
    batch() {
      const refs = [];
      return {
        delete(ref) { refs.push(ref); },
        async commit() {
          assert.ok(refs.length <= 500, 'a Firestore batch holds at most 500 writes');
          stats.batches.push({ collection: refs[0]?.collection, size: refs.length });
          for (const ref of refs) coll(ref.collection).delete(ref.id);
        },
      };
    },
  };
}

function notFoundError() {
  const err = new Error('There is no user record corresponding to the provided identifier.');
  err.code = 'auth/user-not-found';
  return err;
}

function fakeAuth(users = {}, { failDelete } = {}) {
  const state = new Map(Object.entries(users));
  const calls = { revoke: [], delete: [] };
  return {
    state,
    calls,
    async getUser(uid) {
      if (!state.has(uid)) throw notFoundError();
      return state.get(uid);
    },
    async revokeRefreshTokens(uid) {
      calls.revoke.push(uid);
      if (!state.has(uid)) throw notFoundError();
    },
    async deleteUser(uid) {
      calls.delete.push(uid);
      if (failDelete) throw failDelete;
      if (!state.has(uid)) throw notFoundError();
      state.delete(uid);
    },
  };
}

function seedTwoUsers() {
  return {
    posts: {
      p1: { userId: 'alice', content: 'Alice draft', createdAt: fakeTimestamp('2026-11-01T10:00:00Z') },
      p2: { userId: 'alice', content: 'Alice second draft' },
      p3: { userId: 'bob', content: 'Bob draft' },
    },
    brands: {
      b1: { userId: 'alice', name: 'Alice voice', voiceProfile: { version: 'v1', features: { avgSentenceLength: 6.6 } } },
      b2: { userId: 'bob', name: 'Bob voice' },
    },
    campaigns: { c1: { userId: 'alice', name: 'Launch' }, c2: { userId: 'bob', name: 'Bob launch' } },
    feedback: {
      f1: { uid: 'alice', type: 'like' },
      f2: { userId: 'alice', type: 'idea', message: 'client fallback' },
      f3: { uid: 'bob', type: 'bug' },
      f4: { userId: 'bob', type: 'general' },
    },
    usageQuotas: {
      'alice_generation_2026-12-04': { uid: 'alice', used: 2 },
      'bob_generation_2026-12-04': { uid: 'bob', used: 1 },
    },
    users: { alice: { createdAt: fakeTimestamp('2025-01-01T00:00:00Z') }, bob: { createdAt: 'old' } },
  };
}

const authUsers = () => ({
  alice: { uid: 'alice', email: 'alice@postl.test', metadata: { creationTime: 'Mon, 01 Jan 2024 00:00:00 GMT', lastSignInTime: 'Wed, 04 Dec 2026 09:00:00 GMT' } },
  bob: { uid: 'bob', email: 'bob@postl.test', metadata: {} },
});

// Shared fakes for the route tests; reset before each test.
const current = { firestore: null, auth: null };

vi.mock('../src/middleware/authenticate.js', () => ({
  authenticate: (req, _res, next) => {
    const uid = req.get('x-test-uid');
    if (!uid) {
      const err = new Error('Authentication token is required.');
      err.status = 401;
      err.code = 'auth_missing_token';
      return next(err);
    }
    req.user = { uid };
    return next();
  },
}));
vi.mock('../src/config/firebaseAdmin.js', () => ({
  getFirebaseFirestore: () => current.firestore,
  getFirebaseAdmin: () => (current.auth ? { auth: () => current.auth } : null),
  getFirebaseAdminState: () => ({ initialized: true }),
  initializeFirebaseAdmin: () => ({ initialized: true }),
}));

const { collectUserData, deleteUserData, DELETE_BATCH_SIZE } = await import('../src/services/account/accountData.service.js');
const { setFlag, flags } = await import('../src/config/flags.js');
const { env } = await import('../src/config/env.js');
const { errorHandler, notFound } = await import('../src/middleware/errorHandler.js');
const accountRoutes = (await import('../src/routes/account.routes.js')).default;

let server;
let base;
beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.requestId = 'req-test'; next(); });
  app.use('/api', accountRoutes);
  app.use(notFound);
  app.use(errorHandler);
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
const defaultDataControls = flags.dataControls;
afterAll(() => {
  setFlag('dataControls', defaultDataControls);
  return new Promise((resolve) => server.close(resolve));
});
beforeEach(() => {
  current.firestore = fakeFirestore(seedTwoUsers());
  current.auth = fakeAuth(authUsers());
  setFlag('dataControls', true);
});

const exportAs = (uid, query = '') => fetch(`${base}/account/export${query}`, { headers: uid ? { 'x-test-uid': uid } : {} });
const deleteAs = (uid, body = { confirm: 'DELETE MY ACCOUNT' }, query = '') => fetch(`${base}/account/delete${query}`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(uid ? { 'x-test-uid': uid } : {}) },
  body: JSON.stringify(body),
});
const ids = (docs) => docs.map((doc) => doc.id).sort();
const remaining = (firestore, name, uid) => [...firestore.data.get(name).values()].filter((doc) => doc.userId === uid || doc.uid === uid).length;

describe('flag', () => {
  // Re-imports env.js and flags.js with FLAG_DATA_CONTROLS set to `raw` (undefined = unset).
  async function freshFlags(raw) {
    const saved = process.env.FLAG_DATA_CONTROLS;
    if (raw === undefined) delete process.env.FLAG_DATA_CONTROLS;
    else process.env.FLAG_DATA_CONTROLS = raw;
    try {
      vi.resetModules();
      const fresh = await import('../src/config/flags.js');
      return fresh.flags.dataControls;
    } finally {
      if (saved === undefined) delete process.env.FLAG_DATA_CONTROLS;
      else process.env.FLAG_DATA_CONTROLS = saved;
    }
  }

  test('dataControls is on by default in code (QA and review passed)', async () => {
    assert.equal(typeof env.FLAG_DATA_CONTROLS, 'boolean');
    assert.equal(await freshFlags(undefined), true);
  });

  test('FLAG_DATA_CONTROLS=false still switches it off; "true" keeps it on', async () => {
    assert.equal(await freshFlags('false'), false);
    assert.equal(await freshFlags('true'), true);
  });

  test('with the flag off, both routes answer 404 not_found like an unknown route', async () => {
    setFlag('dataControls', false);
    assert.equal(flags.dataControls, false);
    for (const res of [await exportAs('alice'), await deleteAs('alice')]) {
      assert.equal(res.status, 404);
      assert.equal((await res.json()).error.code, 'not_found');
    }
    // Nothing was touched.
    assert.equal(remaining(current.firestore, 'posts', 'alice'), 2);
    assert.equal(current.auth.calls.delete.length, 0);
  });
});

describe('collectUserData', () => {
  test('includes every collection, finds feedback under userId and uid, and nothing of another uid', async () => {
    const result = await collectUserData('alice', { firestore: current.firestore, auth: current.auth });
    assert.equal(result.format, 'postl-export');
    assert.equal(result.version, 1);
    assert.ok(!Number.isNaN(Date.parse(result.exportedAt)));
    assert.deepEqual(result.account, { uid: 'alice', email: 'alice@postl.test', createdAt: '2024-01-01T00:00:00.000Z', lastSignInAt: '2026-12-04T09:00:00.000Z' });
    assert.deepEqual(ids(result.posts), ['p1', 'p2']);
    assert.deepEqual(ids(result.brands), ['b1']);
    assert.deepEqual(result.brands[0].voiceProfile, { version: 'v1', features: { avgSentenceLength: 6.6 } });
    assert.deepEqual(ids(result.campaigns), ['c1']);
    assert.deepEqual(ids(result.feedback), ['f1', 'f2']);
    assert.deepEqual(ids(result.usageQuotas), ['alice_generation_2026-12-04']);
    assert.deepEqual(result.users, [{ id: 'alice', createdAt: '2025-01-01T00:00:00.000Z' }]);
    // Timestamps become ISO strings.
    assert.equal(result.posts.find((p) => p.id === 'p1').createdAt, '2026-11-01T10:00:00.000Z');
    assert.ok(!JSON.stringify(result).includes('bob'), 'no document of another uid');
  });

  test('a user with no Auth record or users doc still exports', async () => {
    current.auth.state.delete('alice');
    current.firestore.data.get('users').delete('alice');
    const result = await collectUserData('alice', { firestore: current.firestore, auth: current.auth });
    assert.deepEqual(result.account, { uid: 'alice', email: null, createdAt: null, lastSignInAt: null });
    assert.deepEqual(result.users, []);
  });
});

describe('deleteUserData', () => {
  test('1,234 posts are deleted in 4 batches of at most 400', async () => {
    const posts = {};
    for (let i = 0; i < 1234; i += 1) posts[`p${i}`] = { userId: 'alice', content: `draft ${i}` };
    posts.bob1 = { userId: 'bob', content: 'keep' };
    const firestore = fakeFirestore({ posts });
    const auth = fakeAuth(authUsers());
    const result = await deleteUserData('alice', { firestore, auth });
    assert.equal(DELETE_BATCH_SIZE, 400);
    assert.equal(result.deleted.posts, 1234);
    const postBatches = firestore.stats.batches.filter((b) => b.collection === 'posts');
    assert.deepEqual(postBatches.map((b) => b.size), [400, 400, 400, 34]);
    assert.equal(firestore.data.get('posts').size, 1);
    assert.ok(firestore.data.get('posts').has('bob1'));
  });

  test('deletes every collection of one user, then the Auth user; bob is untouched', async () => {
    const { firestore, auth } = current;
    const result = await deleteUserData('alice', { firestore, auth });
    assert.deepEqual(result, { deleted: { posts: 2, brands: 1, campaigns: 1, feedback: 2, usageQuotas: 1, users: 1 }, authDeleted: true });
    for (const name of ['posts', 'brands', 'campaigns', 'feedback', 'usageQuotas']) assert.equal(remaining(firestore, name, 'alice'), 0, name);
    assert.ok(!firestore.data.get('users').has('alice'));
    assert.ok(!auth.state.has('alice'));
    assert.deepEqual(auth.calls.revoke, ['alice']);
    // bob
    assert.equal(remaining(firestore, 'posts', 'bob'), 1);
    assert.equal(remaining(firestore, 'feedback', 'bob'), 2);
    assert.ok(firestore.data.get('users').has('bob'));
    assert.ok(auth.state.has('bob'));
  });

  test('a second delete returns all zeros and still succeeds when Auth says user-not-found', async () => {
    const { firestore, auth } = current;
    await deleteUserData('alice', { firestore, auth });
    const again = await deleteUserData('alice', { firestore, auth });
    assert.deepEqual(again, { deleted: { posts: 0, brands: 0, campaigns: 0, feedback: 0, usageQuotas: 0, users: 0 }, authDeleted: true });
  });
});

describe('routes', () => {
  test('export returns the file as an attachment with no-store, for the token uid only', async () => {
    const res = await exportAs('alice');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /^attachment; filename="postl-data-\d{4}-\d{2}-\d{2}\.json"$/);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.match(res.headers.get('content-type'), /application\/json/);
    const body = await res.json();
    assert.equal(body.format, 'postl-export');
    assert.equal(body.posts.length, 2);
  });

  test('a uid in the query is ignored by export', async () => {
    const body = await (await exportAs('alice', '?uid=bob&userId=bob')).json();
    assert.equal(body.account.uid, 'alice');
    assert.ok(!JSON.stringify(body).includes('bob'));
  });

  test('a request without a token gets 401', async () => {
    assert.equal((await exportAs(null)).status, 401);
    assert.equal((await deleteAs(null)).status, 401);
  });

  test('the body confirm string is required', async () => {
    for (const body of [{}, { confirm: 'DELETE' }, { confirm: 'delete my account' }, { confirm: true }]) {
      const res = await deleteAs(`confirm-${JSON.stringify(body)}`, body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal((await res.json()).error.code, 'confirmation_required');
    }
    assert.equal(current.auth.calls.delete.length, 0);
    assert.equal(current.firestore.stats.batches.length, 0);
  });

  test('a uid in the body is rejected, and a uid in the query is ignored', async () => {
    const withBodyUid = await deleteAs('alice', { confirm: 'DELETE MY ACCOUNT', uid: 'bob' });
    assert.equal(withBodyUid.status, 400);
    assert.equal(current.firestore.stats.batches.length, 0);

    const res = await deleteAs('carol', { confirm: 'DELETE MY ACCOUNT' }, '?uid=bob');
    assert.equal(res.status, 200);
    assert.equal(remaining(current.firestore, 'posts', 'bob'), 1);
    assert.ok(current.auth.state.has('bob'));
    assert.deepEqual(current.auth.calls.delete, ['carol']);
  });

  test('delete returns counts and authDeleted', async () => {
    const res = await deleteAs('dave-owner', { confirm: 'DELETE MY ACCOUNT' });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { data: { deleted: { posts: 0, brands: 0, campaigns: 0, feedback: 0, usageQuotas: 0, users: 0 }, authDeleted: true }, error: null });
  });

  test('a failure in the Auth step returns 503 retryable, with the Firestore deletions done', async () => {
    const outage = new Error('auth backend unavailable');
    outage.code = 'auth/internal-error';
    current.auth = fakeAuth(authUsers(), { failDelete: outage });
    const res = await deleteAs('alice');
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.error.code, 'account_delete_incomplete');
    assert.equal(body.error.retryable, true);
    for (const name of ['posts', 'brands', 'campaigns', 'feedback', 'usageQuotas']) assert.equal(remaining(current.firestore, name, 'alice'), 0, name);
    assert.ok(!current.firestore.data.get('users').has('alice'));
    assert.equal(remaining(current.firestore, 'posts', 'bob'), 1);
  });

  test('a Firestore failure in delete returns 503 account_data_unavailable, retryable, and leaves the Auth user', async () => {
    const outage = new Error('14 UNAVAILABLE: connection reset');
    outage.code = 14;
    const realBatch = current.firestore.batch.bind(current.firestore);
    current.firestore.batch = () => ({ ...realBatch(), delete() {}, async commit() { throw outage; } });
    // alice has data, so the first batch commit is reached (her 3rd and last delete in this window).
    const res = await deleteAs('alice');
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.error.code, 'account_data_unavailable');
    assert.equal(body.error.retryable, true);
    assert.ok(!body.error.message.includes('UNAVAILABLE'), 'the raw Firestore message is not passed through');
    assert.deepEqual(current.auth.calls.delete, [], 'Auth is never deleted when Firestore failed');
  });

  test('a Firestore failure in export returns 503 account_data_unavailable, retryable', async () => {
    const outage = new Error('4 DEADLINE_EXCEEDED');
    outage.code = 4;
    const realCollection = current.firestore.collection.bind(current.firestore);
    current.firestore.collection = (name) => ({ ...realCollection(name), where: () => ({ async get() { throw outage; } }) });
    const res = await exportAs('irene');
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.error.code, 'account_data_unavailable');
    assert.equal(body.error.retryable, true);
  });

  test('rate limits: 5 exports and 3 deletes per user per 10 minutes', async () => {
    for (let i = 0; i < 5; i += 1) assert.equal((await exportAs('erin')).status, 200, `export ${i + 1}`);
    const limitedExport = await exportAs('erin');
    assert.equal(limitedExport.status, 429);
    assert.equal((await limitedExport.json()).error.code, 'rate_limited');

    for (let i = 0; i < 3; i += 1) assert.equal((await deleteAs('frank')).status, 200, `delete ${i + 1}`);
    assert.equal((await deleteAs('frank')).status, 429);
    // Another user is not affected.
    assert.equal((await deleteAs('grace')).status, 200);
  });
});
