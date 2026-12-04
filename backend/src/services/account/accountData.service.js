import { getFirebaseAdmin, getFirebaseFirestore } from '../../config/firebaseAdmin.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { createLogger } from '../../utils/logger.js';
import { firebaseErrorCode, safeHashId } from '../../utils/firebaseDiagnostics.js';

// Spec 012: everything POSTL stores about one user, for "Download my data" and "Delete my account".
// Every function takes the uid from the verified ID token (req.user.uid); never from the request.

const logger = createLogger('account-data');

/** Firestore allows 500 writes per batch; 400 leaves headroom. */
export const DELETE_BATCH_SIZE = 400;
// A guard against a query that never empties (it would mean deletes are not taking effect).
const MAX_BATCHES_PER_QUERY = 10000;

/**
 * The owner queries, in export order. `feedback` is written with `uid` by the server
 * (routes/feedback.routes.js) and with `userId` by the client fallback, so both are queried.
 */
export const OWNED_QUERIES = [
  { collection: 'posts', field: 'userId' },
  { collection: 'brands', field: 'userId' },
  { collection: 'campaigns', field: 'userId' },
  { collection: 'feedback', field: 'userId' },
  { collection: 'feedback', field: 'uid' },
  { collection: 'usageQuotas', field: 'uid' },
];

const COLLECTIONS = ['posts', 'brands', 'campaigns', 'feedback', 'usageQuotas'];

function resolveDeps(deps = {}) {
  const firestore = deps.firestore || getFirebaseFirestore();
  const admin = deps.auth ? null : getFirebaseAdmin();
  const auth = deps.auth || (admin ? admin.auth() : null);
  if (!firestore || !auth) {
    throw new ApiError('account_service_unavailable', 'Account data storage is not configured on this server.', 503, true, { firebaseOperation: 'account.admin_unavailable' });
  }
  return { firestore, auth };
}

function requireUid(uid) {
  if (typeof uid !== 'string' || !uid) throw new ApiError('auth_missing_token', 'Authentication token is required.', 401, false);
}

function isUserNotFound(err) {
  return firebaseErrorCode(err) === 'auth/user-not-found';
}

/** Firestore Timestamps and Dates become ISO strings; references become their path. */
export function toPlain(value) {
  if (value === null || value === undefined) return value ?? null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== 'object') return value;
  if (typeof value.toDate === 'function') {
    const date = value.toDate();
    return date instanceof Date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
  }
  if (Array.isArray(value)) return value.map(toPlain);
  if (typeof value.path === 'string' && value.firestore && typeof value.id === 'string') return value.path;
  if (typeof value.latitude === 'number' && typeof value.longitude === 'number' && Object.keys(value).length <= 2) {
    return { latitude: value.latitude, longitude: value.longitude };
  }
  const out = {};
  for (const [key, val] of Object.entries(value)) out[key] = toPlain(val);
  return out;
}

function toIso(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function ownedQuery(firestore, { collection, field }, uid) {
  return firestore.collection(collection).where(field, '==', uid);
}

/** Everything stored for `uid`, as one JSON-safe object. Each document carries its `id`. */
export async function collectUserData(uid, deps) {
  requireUid(uid);
  const { firestore, auth } = resolveDeps(deps);

  const uidHash = safeHashId(uid);
  const byCollection = Object.fromEntries(COLLECTIONS.map((name) => [name, new Map()]));
  for (const spec of OWNED_QUERIES) {
    const snap = await firestoreStep(`account.export.${spec.collection}`, uidHash, () => ownedQuery(firestore, spec, uid).get());
    for (const doc of snap.docs) {
      // Merged by id: a feedback document with both fields appears once.
      if (!byCollection[spec.collection].has(doc.id)) {
        byCollection[spec.collection].set(doc.id, { id: doc.id, ...toPlain(doc.data()) });
      }
    }
  }

  const userDoc = await firestoreStep('account.export.users', uidHash, () => firestore.collection('users').doc(uid).get());
  const users = userDoc.exists ? [{ id: userDoc.id, ...toPlain(userDoc.data()) }] : [];

  let account = { uid, email: null, createdAt: null, lastSignInAt: null };
  try {
    const record = await auth.getUser(uid);
    account = {
      uid,
      email: record.email || null,
      createdAt: toIso(record.metadata?.creationTime),
      lastSignInAt: toIso(record.metadata?.lastSignInTime),
    };
  } catch (err) {
    if (!isUserNotFound(err)) await firestoreStep('account.export.auth_user', uidHash, () => Promise.reject(err));
  }

  const result = {
    format: 'postl-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    account,
  };
  for (const name of COLLECTIONS) result[name] = [...byCollection[name].values()];
  result.users = users;

  logger.info('Account data exported', {
    uidHash,
    counts: Object.fromEntries([...COLLECTIONS, 'users'].map((name) => [name, result[name].length])),
  });
  return result;
}

async function deleteQueryInBatches(firestore, query, batchSize) {
  let deleted = 0;
  for (let i = 0; i < MAX_BATCHES_PER_QUERY; i += 1) {
    const snap = await query.limit(batchSize).get();
    if (snap.empty || snap.docs.length === 0) break;
    const batch = firestore.batch();
    for (const doc of snap.docs) batch.delete(doc.ref);
    await batch.commit();
    deleted += snap.docs.length;
    if (snap.docs.length < batchSize) break;
  }
  return deleted;
}

/**
 * Deletes everything stored for `uid`: Firestore first, then the Firebase Auth user.
 * Every step is idempotent, so a repeat call deletes only what is left and returns zero counts.
 * If the Auth step fails, the Firestore deletions stay done and a 503 retryable error is thrown;
 * the user still has a session and can press Delete again.
 */
export async function deleteUserData(uid, deps = {}) {
  requireUid(uid);
  const { firestore, auth } = resolveDeps(deps);
  const batchSize = deps.batchSize || DELETE_BATCH_SIZE;
  const uidHash = safeHashId(uid);

  const deleted = Object.fromEntries([...COLLECTIONS, 'users'].map((name) => [name, 0]));
  for (const spec of OWNED_QUERIES) {
    deleted[spec.collection] += await firestoreStep(`account.delete.${spec.collection}`, uidHash, () => deleteQueryInBatches(firestore, ownedQuery(firestore, spec, uid), batchSize));
  }

  const userRef = firestore.collection('users').doc(uid);
  await firestoreStep('account.delete.users', uidHash, async () => {
    const userDoc = await userRef.get();
    if (userDoc.exists) {
      await userRef.delete();
      deleted.users = 1;
    }
  });
  logger.info('Account Firestore data deleted', { uidHash, deleted });

  try {
    await auth.revokeRefreshTokens(uid);
  } catch (err) {
    if (!isUserNotFound(err)) throw authStepFailed(err, 'account.revoke_tokens', deleted, uidHash);
  }
  try {
    await auth.deleteUser(uid);
  } catch (err) {
    if (!isUserNotFound(err)) throw authStepFailed(err, 'account.delete_auth_user', deleted, uidHash);
  }
  logger.info('Account auth user deleted', { uidHash });

  return { deleted, authDeleted: true };
}

/** A Firestore (or Auth lookup) failure becomes a 503 the user can retry; every step is idempotent. */
async function firestoreStep(operation, uidHash, fn) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ApiError) throw err;
    const firebaseCode = firebaseErrorCode(err);
    logger.warn('Account data step failed', { uidHash, operation, firebaseCode });
    throw new ApiError(
      'account_data_unavailable',
      'POSTL could not reach its data store just now. Trying again is safe.',
      503,
      true,
      { firebaseOperation: operation, firebaseCode },
    );
  }
}

function authStepFailed(err, operation, deleted, uidHash) {
  const firebaseCode = firebaseErrorCode(err);
  logger.warn('Account auth step failed', { uidHash, operation, firebaseCode });
  return new ApiError(
    'account_delete_incomplete',
    'Your POSTL data was deleted, but your sign-in account could not be removed yet.',
    503,
    true,
    { firebaseOperation: operation, firebaseCode, deleted },
  );
}
