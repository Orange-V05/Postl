// @vitest-environment node
import assert from 'node:assert/strict';
import { test, vi, afterEach } from 'vitest';

// No real Google calls: firebase-admin reports an already-initialised app, and getFirestore returns a mock
// whose get() each test controls. The AI provider registry is a healthy stand-in.
const mock = vi.hoisted(() => {
  const get = vi.fn();
  const doc = vi.fn(() => ({ get }));
  const collection = vi.fn(() => ({ doc }));
  return { get, doc, collection, db: { collection }, getFirestore: vi.fn() };
});

vi.mock('firebase-admin', () => ({
  default: {
    apps: [{ name: '[DEFAULT]' }],
    app: () => ({ name: '[DEFAULT]' }),
    initializeApp: vi.fn(),
    credential: { cert: vi.fn() },
  },
}));

vi.mock('firebase-admin/firestore', async (importOriginal) => ({
  ...(await importOriginal()),
  getFirestore: (...args) => {
    mock.getFirestore(...args);
    return mock.db;
  },
}));

vi.mock('../src/services/providers/providerRegistry.js', async (importOriginal) => {
  const healthy = {
    enabled: true,
    health: async () => ({ ok: true, code: 'ok', keyPresent: true, verifiedFreeModels: [] }),
    validateConfig: () => [],
  };
  return {
    ...(await importOriginal()),
    getProvider: () => healthy,
    getProviderChain: () => ['openrouter'],
    getProviderStatus: () => ({}),
  };
});

const { default: app } = await import('../src/app.js');
const { getFirestoreCheckState, runFirestoreCheck } = await import('../src/config/firebaseAdmin.js');

const initialisedAdmin = { initialized: true, unavailableReason: '', projectId: 'test-project' };

function fakeLog() {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
}

function firestoreWith(getImpl) {
  const get = vi.fn(getImpl);
  return { get, firestore: { collection: () => ({ doc: () => ({ get }) }) } };
}

async function withServer(run) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    return await run(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

test('importing app.js does not start the check (no Firestore call at import or build)', () => {
  assert.equal(getFirestoreCheckState().status, 'pending');
  assert.equal(getFirestoreCheckState().checkedAt, null);
  assert.equal(mock.get.mock.calls.length, 0);
  assert.equal(mock.getFirestore.mock.calls.length, 0);
});

test('/api/health keeps its keys and does not touch Firestore', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(Object.keys(body), ['data', 'error']);
    assert.deepEqual(Object.keys(body.data), ['status', 'version', 'engine', 'aiProviders', 'requestJson', 'openRouterKeyPresent', 'cache']);
    assert.equal(body.data.status, 'ok');
  });
  assert.equal(mock.get.mock.calls.length, 0);
});

test('/api/ready while the first check is pending does not fail readiness', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/ready`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.deepEqual(body.data.firestore, { ready: false, status: 'pending', code: null, checkedAt: null });
  });
  assert.equal(mock.get.mock.calls.length, 0);
});

test('a failed check logs "Firestore check failed" through the real logger, with the error text in its own field', async () => {
  const err = Object.assign(new Error('16 UNAUTHENTICATED: Request had invalid authentication credentials.'), { code: 16 });
  const { firestore } = firestoreWith(async () => { throw err; });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await runFirestoreCheck({ firestore, adminState: initialisedAdmin }); // default log = the real createLogger
  const line = warn.mock.calls.map(([text]) => JSON.parse(text)).find((entry) => entry.scope === 'firebase-admin');
  assert.ok(line, 'expected one firebase-admin warn line');
  assert.equal(line.message, 'Firestore check failed');
  assert.equal(line.code, 'UNAUTHENTICATED');
  assert.match(line.errorMessage, /^16 UNAUTHENTICATED/);
  assert.match(line.hint, /clock/i);
});

test('Admin not initialised: the check is skipped and get() is never called', async () => {
  const { get, firestore } = firestoreWith(async () => ({ exists: false }));
  const log = fakeLog();
  const result = await runFirestoreCheck({
    firestore,
    log,
    adminState: { initialized: false, unavailableReason: 'firebase_admin_not_configured', projectId: '' },
  });
  assert.equal(result.status, 'skipped');
  assert.equal(result.code, 'firebase_admin_not_configured');
  assert.equal(get.mock.calls.length, 0);
});

test('a missing document still proves the key: status ok and one info line', async () => {
  const { get, firestore } = firestoreWith(async () => ({ exists: false }));
  const log = fakeLog();
  const result = await runFirestoreCheck({ firestore, log, adminState: initialisedAdmin });
  assert.equal(result.status, 'ok');
  assert.equal(result.code, null);
  assert.ok(!Number.isNaN(Date.parse(result.checkedAt)));
  assert.equal(new Date(result.checkedAt).toISOString(), result.checkedAt);
  assert.equal(get.mock.calls.length, 1);
  assert.equal(log.info.mock.calls.length, 1);
  assert.equal(log.warn.mock.calls.length, 0);
  assert.match(log.info.mock.calls[0][0], /Firestore check ok/);
  assert.deepEqual(Object.keys(log.info.mock.calls[0][1]).sort(), ['databaseId', 'ms', 'projectId']);
});

test('UNAUTHENTICATED / invalid_grant: status error with a clock and revoked-key hint', async () => {
  const { firestore } = firestoreWith(async () => {
    throw Object.assign(new Error('invalid_grant: Invalid JWT ... iat and exp'), { code: 16 });
  });
  const log = fakeLog();
  const result = await runFirestoreCheck({ firestore, log, adminState: initialisedAdmin });
  assert.equal(result.status, 'error');
  assert.ok(result.code === 16 || result.code === 'UNAUTHENTICATED');
  assert.equal(log.warn.mock.calls.length, 1);
  assert.equal(log.info.mock.calls.length, 0);
  const [message, meta] = log.warn.mock.calls[0];
  assert.equal(message, 'Firestore check failed');
  assert.match(meta.hint, /clock/);
  assert.match(meta.hint, /revoked/);
});

test('PERMISSION_DENIED and NOT_FOUND get their own hints', async () => {
  for (const [code, pattern] of [[7, /cannot read Firestore/], [5, /was not found/]]) {
    const { firestore } = firestoreWith(async () => {
      throw Object.assign(new Error('denied'), { code });
    });
    const log = fakeLog();
    await runFirestoreCheck({ firestore, log, adminState: initialisedAdmin });
    assert.match(log.warn.mock.calls[0][1].hint, pattern);
  }
});

test('no answer: resolves with code timeout and raises no unhandled rejection', async () => {
  const unhandled = vi.fn();
  process.on('unhandledRejection', unhandled);
  try {
    let rejectLater;
    const { firestore } = firestoreWith(() => new Promise((_resolve, reject) => { rejectLater = reject; }));
    const log = fakeLog();
    const started = Date.now();
    const result = await runFirestoreCheck({ firestore, log, timeoutMs: 50, adminState: initialisedAdmin });
    assert.ok(Date.now() - started < 1000);
    assert.equal(result.status, 'error');
    assert.equal(result.code, 'timeout');
    assert.match(log.warn.mock.calls[0][1].hint, /did not answer within/);
    // The abandoned get rejecting later must not surface as an unhandled rejection.
    rejectLater(new Error('late failure'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(unhandled.mock.calls.length, 0);
  } finally {
    process.off('unhandledRejection', unhandled);
  }
});

test('error messages carrying key material or a JWT are never logged', async () => {
  const { firestore } = firestoreWith(async () => {
    throw Object.assign(
      new Error('bad key -----BEGIN PRIVATE KEY-----\nMIIEv... token eyJhbGciOiJSUzI1NiJ9.payload'),
      { code: 16, private_key_id: 'abc123', client_email: 'svc@example.iam.gserviceaccount.com' },
    );
  });
  const log = fakeLog();
  await runFirestoreCheck({ firestore, log, adminState: initialisedAdmin });
  const meta = log.warn.mock.calls[0][1];
  const serialised = JSON.stringify(log.warn.mock.calls);
  assert.ok(!serialised.includes('-----BEGIN'));
  assert.ok(!serialised.includes('eyJhbGciOi'));
  assert.ok(!serialised.includes('abc123'));
  assert.ok(!serialised.includes('gserviceaccount'));
  assert.ok(!('private_key_id' in meta));
  assert.ok(!('client_email' in meta));
  assert.ok(!('message' in meta));
  assert.equal(meta.code, 'UNAUTHENTICATED');
});

test('/api/ready reports the cached result: ok gives 200, error gives 503, no extra reads within 10 minutes', async () => {
  mock.get.mockImplementation(async () => ({ exists: false }));
  await runFirestoreCheck({ log: fakeLog() });
  assert.equal(getFirestoreCheckState().status, 'ok');
  const readsAfterCheck = mock.get.mock.calls.length;

  await withServer(async (base) => {
    for (let i = 0; i < 2; i += 1) {
      const res = await fetch(`${base}/api/ready`);
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.data.status, 'ready');
      assert.deepEqual(Object.keys(body.data.firestore), ['ready', 'status', 'code', 'checkedAt']);
      assert.equal(body.data.firestore.ready, true);
      assert.equal(body.data.firestore.status, 'ok');
      assert.equal(body.data.firestore.code, null);
      assert.equal(body.data.firebaseAdmin.code, 'ok');
    }
    assert.equal(mock.get.mock.calls.length, readsAfterCheck);

    mock.get.mockImplementation(async () => {
      throw Object.assign(new Error('unauthenticated'), { code: 16 });
    });
    await runFirestoreCheck({ log: fakeLog() });
    const res = await fetch(`${base}/api/ready`);
    const body = await res.json();
    assert.equal(res.status, 503);
    assert.deepEqual(body.data.firestore.status, 'error');
    assert.equal(body.data.firestore.ready, false);
    assert.equal(body.data.firestore.code, 'UNAUTHENTICATED');
    assert.equal(body.error.code, 'service_not_ready');
  });
});

test('/api/ready with a stale result starts at most one background re-check and answers from cache', async () => {
  let resolveGet;
  mock.get.mockImplementation(() => new Promise((resolve) => { resolveGet = resolve; }));
  const readsBefore = mock.get.mock.calls.length;
  const elevenMinutesLater = Date.now() + 11 * 60 * 1000;
  vi.spyOn(Date, 'now').mockReturnValue(elevenMinutesLater);

  await withServer(async (base) => {
    const [a, b] = await Promise.all([fetch(`${base}/api/ready`), fetch(`${base}/api/ready`)]);
    // Both answered immediately from the cached error, without waiting for the pending get.
    assert.equal(a.status, 503);
    assert.equal(b.status, 503);
    assert.equal((await a.json()).data.firestore.status, 'error');
    assert.equal((await b.json()).data.firestore.status, 'error');
  });
  assert.equal(mock.get.mock.calls.length, readsBefore + 1);

  vi.restoreAllMocks();
  resolveGet({ exists: false });
  const result = await runFirestoreCheck({ log: fakeLog() }); // joins the in-flight re-check
  assert.equal(result.status, 'ok');
  assert.equal(mock.get.mock.calls.length, readsBefore + 1);
});
