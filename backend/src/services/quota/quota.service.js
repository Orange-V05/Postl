import { env } from '../../config/env.js';
import { getFirebaseAdmin, getFirebaseFirestore } from '../../config/firebaseAdmin.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { createLogger } from '../../utils/logger.js';
import { isFirebaseNotFound, safeFirebaseErrorMeta, safeHashId } from '../../utils/firebaseDiagnostics.js';

const logger = createLogger('quota');

function dayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function secondsUntilNextUtcDay(date = new Date()) {
  const next = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - date.getTime()) / 1000));
}

function quotaForKind(kind) {
  if (kind === 'repurpose') return env.USER_DAILY_REPURPOSE_LIMIT;
  return env.USER_DAILY_GENERATION_LIMIT;
}

function readUsedCounter(data) {
  if (data?.used === undefined || data?.used === null) return 0;
  const used = Number(data.used);
  if (!Number.isInteger(used) || used < 0) {
    throw new ApiError('quota_state_invalid', 'Usage quota data is malformed and requires administrator repair.', 500, false, { firebaseOperation: 'quota.validate_counter' });
  }
  return used;
}

function mapQuotaFirebaseError(err, operation, docId) {
  const safe = safeFirebaseErrorMeta(err);
  if (err instanceof ApiError) return err;
  if (isFirebaseNotFound(err)) {
    return new ApiError('backend_configuration_error', 'POSTL usage quota storage is not available. Ask support to verify the Firestore database configuration.', 503, false, {
      firebaseOperation: operation,
      collection: 'usageQuotas',
      docIdHash: safeHashId(docId),
      firebaseCode: safe.firebaseCode,
    });
  }
  return new ApiError('quota_persistence_failed', 'Usage quota could not be checked. Please try again later.', 503, true, {
    firebaseOperation: operation,
    collection: 'usageQuotas',
    docIdHash: safeHashId(docId),
    firebaseCode: safe.firebaseCode,
  });
}

export async function reserveUserQuota({ firestore, FieldValue, uid, kind = 'generation', limit, requestId, date = new Date() }) {
  const day = dayKey(date);
  const docId = `${uid}_${kind}_${day}`;
  const docIdHash = safeHashId(docId);
  const ref = firestore.collection('usageQuotas').doc(docId);

  try {
    return await firestore.runTransaction(async (transaction) => {
      logger.info('Firebase operation started', { requestId, operation: 'quota.load', collection: 'usageQuotas', docIdHash });
      let snap;
      try {
        snap = await transaction.get(ref);
      } catch (err) {
        err.firebaseOperation = 'quota.load';
        throw err;
      }
      logger.info('Firebase operation succeeded', { requestId, operation: 'quota.load', collection: 'usageQuotas', docIdHash, exists: snap.exists });

      const data = snap.exists ? snap.data() : {};
      const used = readUsedCounter(data);
      if (used >= limit) {
        throw new ApiError('quota_exceeded', `Daily ${kind} quota reached. Try again tomorrow.`, 429, false, {
          limit,
          used,
          remaining: 0,
          day,
          // Quotas reset at UTC midnight; the error handler turns this into a Retry-After header.
          retryAfterSeconds: secondsUntilNextUtcDay(date),
          requestId,
          firebaseOperation: 'quota.reserve',
          collection: 'usageQuotas',
          docIdHash,
        });
      }

      const nextUsed = used + 1;
      logger.info('Firebase operation started', { requestId, operation: 'quota.reserve', collection: 'usageQuotas', docIdHash, existed: snap.exists });
      transaction.set(ref, {
        uid,
        kind,
        day,
        used: nextUsed,
        limit,
        updatedAt: FieldValue.serverTimestamp(),
        createdAt: data?.createdAt || FieldValue.serverTimestamp(),
        schemaVersion: 1,
      }, { merge: true });
      logger.info('Firebase operation queued', { requestId, operation: 'quota.reserve', collection: 'usageQuotas', docIdHash, existed: snap.exists });

      return { limit, used: nextUsed, remaining: Math.max(limit - nextUsed, 0), day, existed: snap.exists };
    });
  } catch (err) {
    const operation = err?.details?.firebaseOperation || err?.firebaseOperation || 'quota.reserve';
    logger.warn('Firebase operation failed', { requestId, operation, collection: 'usageQuotas', docIdHash, ...safeFirebaseErrorMeta(err) });
    throw mapQuotaFirebaseError(err, operation, docId);
  }
}

export async function assertUserQuota({ uid, kind = 'generation', requestId }) {
  const limit = quotaForKind(kind);
  if (!uid) throw new ApiError('authentication_required', 'Authentication is required for AI requests.', 401, false);
  if (limit === 0) return { limit, remaining: Number.POSITIVE_INFINITY, used: 0, day: dayKey(), unlimited: true };

  const firestore = getFirebaseFirestore();
  if (!firestore) throw new ApiError('quota_unavailable', 'Usage quota service is unavailable because Firebase Admin is not configured.', 503, true);

  return reserveUserQuota({
    firestore,
    FieldValue: getFirebaseAdmin().firestore.FieldValue,
    uid,
    kind,
    limit,
    requestId,
  });
}

// Gives back one unit reserved by reserveUserQuota. Call it when the work the
// reservation paid for failed. It targets the day the reservation was made, never
// drops the counter below zero, and never throws: a failed refund is logged and
// the caller's original error is what the user sees.
export async function refundUserQuota({ firestore, FieldValue, uid, kind = 'generation', day, requestId }) {
  const docId = `${uid}_${kind}_${day}`;
  const docIdHash = safeHashId(docId);
  const ref = firestore.collection('usageQuotas').doc(docId);

  try {
    return await firestore.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      if (!snap.exists) return { refunded: false, used: 0 };
      const used = readUsedCounter(snap.data());
      if (used <= 0) return { refunded: false, used: 0 };
      transaction.set(ref, { used: used - 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      logger.info('Quota refunded', { requestId, operation: 'quota.refund', collection: 'usageQuotas', docIdHash });
      return { refunded: true, used: used - 1 };
    });
  } catch (err) {
    logger.warn('Firebase operation failed', { requestId, operation: 'quota.refund', collection: 'usageQuotas', docIdHash, ...safeFirebaseErrorMeta(err) });
    return { refunded: false, error: true };
  }
}

// Refunds a reservation returned by assertUserQuota. Unlimited plans (limit 0)
// reserve nothing, so there is nothing to give back.
export async function releaseUserQuota({ uid, kind = 'generation', reservation, requestId }) {
  if (!uid || !reservation || reservation.unlimited) return { refunded: false };
  const firestore = getFirebaseFirestore();
  if (!firestore) return { refunded: false };
  return refundUserQuota({
    firestore,
    FieldValue: getFirebaseAdmin().firestore.FieldValue,
    uid,
    kind,
    day: reservation.day,
    requestId,
  });
}
