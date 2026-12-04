import fs from 'fs';
import admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { env } from './env.js';
import { createLogger } from '../utils/logger.js';
import { firebaseErrorCode } from '../utils/firebaseDiagnostics.js';

const logger = createLogger('firebase-admin');

let initialized = false;
let unavailableReason = '';
let projectId = '';
let emulated = false;

export const FIRESTORE_CHECK_OK_REAL = 'Firestore check ok: Google accepted the service-account key';
export const FIRESTORE_CHECK_OK_EMULATED = 'Firestore check ok: the local Firestore emulator answered';

function parseServiceAccount() {
  const inlineJson = env.FIREBASE_SERVICE_ACCOUNT_JSON || env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (inlineJson) {
    return JSON.parse(inlineJson);
  }

  if (env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY) {
    return {
      project_id: env.FIREBASE_PROJECT_ID,
      client_email: env.FIREBASE_CLIENT_EMAIL,
      private_key: env.FIREBASE_PRIVATE_KEY,
    };
  }

  if (env.FIREBASE_SERVICE_ACCOUNT_PATH && fs.existsSync(env.FIREBASE_SERVICE_ACCOUNT_PATH)) {
    const raw = fs.readFileSync(env.FIREBASE_SERVICE_ACCOUNT_PATH, 'utf8');
    return JSON.parse(raw.slice(raw.indexOf('{')).trim());
  }

  return null;
}

export function initializeFirebaseAdmin() {
  if (initialized || admin.apps.length > 0) {
    initialized = true;
    return getFirebaseAdminState();
  }

  if (env.firebaseEmulators) {
    // Local emulators only (env.js refuses this in production). No key is read: the Admin SDK
    // talks to the hosts in FIREBASE_AUTH_EMULATOR_HOST and FIRESTORE_EMULATOR_HOST.
    try {
      admin.initializeApp({ projectId: env.FIREBASE_EMULATOR_PROJECT_ID });
      initialized = true;
      emulated = true;
      projectId = env.FIREBASE_EMULATOR_PROJECT_ID;
      unavailableReason = '';
      logger.warn(`Firebase Admin is using the local emulators (project ${projectId}, auth ${env.firebaseAuthEmulatorHost}, firestore ${env.firestoreEmulatorHost}). ID tokens are not signature-checked. Never use this in production.`);
    } catch (err) {
      initialized = false;
      emulated = false;
      projectId = '';
      unavailableReason = err.message || 'firebase_admin_initialization_failed';
      logger.warn('Firebase Admin unavailable; protected routes will fail closed.', { reason: unavailableReason });
    }
    return getFirebaseAdminState();
  }

  try {
    const serviceAccount = parseServiceAccount();
    if (!serviceAccount?.project_id || !serviceAccount?.private_key || !serviceAccount?.client_email) {
      unavailableReason = 'firebase_admin_not_configured';
      logger.warn('Firebase service account is not configured. Protected production routes will fail closed.');
      return getFirebaseAdminState();
    }

    serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
    initialized = true;
    projectId = serviceAccount.project_id;
    unavailableReason = '';
    logger.info('Firebase Admin initialized', { projectId: serviceAccount.project_id });
  } catch (err) {
    initialized = false;
    projectId = '';
    unavailableReason = err.message || 'firebase_admin_initialization_failed';
    logger.warn('Firebase Admin unavailable; protected routes will fail closed.', { reason: unavailableReason });
  }

  return getFirebaseAdminState();
}

export function getFirebaseAdminState() {
  return { initialized, unavailableReason, projectId, emulated };
}

export function getFirebaseAdmin() {
  return initialized ? admin : null;
}

export function getFirebaseFirestore() {
  if (!initialized) return null;
  return getFirestore(admin.app(), env.FIREBASE_FIRESTORE_DATABASE_ID);
}

// Startup Firestore check: one real document get proves Google accepts the key.
// initializeApp() and credential.cert() only parse the key locally, so they cannot prove this.
// Never run on import: server.js starts it after listen, /api/ready re-checks a stale result.

export const FIRESTORE_CHECK_TIMEOUT_MS = 8000;
export const FIRESTORE_RECHECK_AFTER_MS = 10 * 60 * 1000;

const GRPC_CODE_NAMES = {
  1: 'CANCELLED',
  2: 'UNKNOWN',
  3: 'INVALID_ARGUMENT',
  4: 'DEADLINE_EXCEEDED',
  5: 'NOT_FOUND',
  7: 'PERMISSION_DENIED',
  8: 'RESOURCE_EXHAUSTED',
  13: 'INTERNAL',
  14: 'UNAVAILABLE',
  16: 'UNAUTHENTICATED',
};

let firestoreCheck = { status: 'pending', code: null, checkedAt: null, ms: null };
let firestoreCheckInFlight = null;

export function getFirestoreCheckState() {
  return { ...firestoreCheck };
}

function firestoreCheckCode(err) {
  const message = typeof err?.message === 'string' ? err.message : '';
  const raw = firebaseErrorCode(err);
  if (raw === 'unknown' && /invalid_grant/i.test(message)) return 'invalid_grant';
  if (typeof raw === 'number' || /^\d+$/.test(String(raw))) return GRPC_CODE_NAMES[Number(raw)] || String(raw);
  return String(raw);
}

function firestoreCheckHint(code, message, databaseId, timeoutMs) {
  if (code === 'UNAUTHENTICATED' || code === 'invalid_grant' || /invalid_grant/i.test(message)) {
    return "Google rejected the service-account key. Check that the server clock is correct (a clock skew makes every key fail with 'Invalid JWT ... iat and exp') and that the key has not been revoked or deleted.";
  }
  if (code === 'PERMISSION_DENIED') return 'The key is valid but its service account cannot read Firestore in this project.';
  if (code === 'NOT_FOUND') return `Firestore database '${databaseId}' was not found in this project.`;
  if (code === 'timeout') {
    return `Firestore did not answer within ${timeoutMs / 1000} s; network or Google outage. Requests may still work.`;
  }
  return undefined;
}

// The error message may be logged only when it cannot carry key material, tokens or the service-account identity.
const UNSAFE_MESSAGE = /-----BEGIN|eyJ|private_key|client_email|gserviceaccount\.com|ya29\./i;

function safeCheckMessage(message) {
  if (!message || UNSAFE_MESSAGE.test(message)) return undefined;
  return message.slice(0, 120);
}

function settleWithin(promise, timeoutMs) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs);
  });
  // The abandoned get may still reject later; swallow it so it never becomes an unhandled rejection.
  const guarded = promise.then((snap) => ({ snap }), (error) => ({ error }));
  return Promise.race([guarded, timeout]).finally(() => clearTimeout(timer));
}

async function performFirestoreCheck({ timeoutMs, firestore, log, adminState }) {
  const state = adminState || getFirebaseAdminState();
  const databaseId = env.FIREBASE_FIRESTORE_DATABASE_ID || '(default)';
  if (!state.initialized) {
    const code = state.unavailableReason || 'firebase_admin_not_configured';
    firestoreCheck = { status: 'skipped', code, checkedAt: new Date().toISOString(), ms: 0 };
    log.warn('Firestore check skipped: Firebase Admin is not initialised', { databaseId, code: safeCheckMessage(code) || 'firebase_admin_unavailable' });
    return getFirestoreCheckState();
  }

  const started = Date.now();
  let outcome;
  try {
    const db = firestore || getFirebaseFirestore();
    outcome = await settleWithin(Promise.resolve().then(() => db.collection('_postl_health').doc('startup-check').get()), timeoutMs);
  } catch (error) {
    outcome = { error };
  }
  const ms = Date.now() - started;
  const checkedAt = new Date().toISOString();
  const projectIdForLog = state.projectId || null;

  if (outcome.timedOut) {
    firestoreCheck = { status: 'error', code: 'timeout', checkedAt, ms };
  } else if (outcome.error) {
    firestoreCheck = { status: 'error', code: firestoreCheckCode(outcome.error), checkedAt, ms };
  } else {
    firestoreCheck = { status: 'ok', code: null, checkedAt, ms };
    log.info(state.emulated ? FIRESTORE_CHECK_OK_EMULATED : FIRESTORE_CHECK_OK_REAL, { projectId: projectIdForLog, databaseId, ms });
    return getFirestoreCheckState();
  }

  const rawMessage = typeof outcome.error?.message === 'string' ? outcome.error.message : '';
  const meta = { projectId: projectIdForLog, databaseId, code: firestoreCheck.code, ms };
  const hint = firestoreCheckHint(firestoreCheck.code, rawMessage, databaseId, timeoutMs);
  if (hint) meta.hint = hint;
  const errorMessage = safeCheckMessage(rawMessage);
  // Not `message`: the logger spreads meta over the line, so that key would replace "Firestore check failed".
  if (errorMessage) meta.errorMessage = errorMessage;
  log.warn('Firestore check failed', meta);
  return getFirestoreCheckState();
}

// Runs one check (at most one in flight). Never rejects: every error becomes an `error` result.
export function runFirestoreCheck({ timeoutMs = FIRESTORE_CHECK_TIMEOUT_MS, firestore, log = logger, adminState } = {}) {
  if (firestoreCheckInFlight) return firestoreCheckInFlight;
  firestoreCheckInFlight = performFirestoreCheck({ timeoutMs, firestore, log, adminState })
    .catch(() => {
      firestoreCheck = { status: 'error', code: 'check_failed', checkedAt: new Date().toISOString(), ms: null };
      return getFirestoreCheckState();
    })
    .finally(() => {
      firestoreCheckInFlight = null;
    });
  return firestoreCheckInFlight;
}

// For /api/ready: starts one background re-check when the last result is stale. Never awaited by callers.
// A check that has never run (no checkedAt) is not started here; startServer() owns the first one.
export function refreshFirestoreCheckIfStale({ maxAgeMs = FIRESTORE_RECHECK_AFTER_MS, now = Date.now() } = {}) {
  if (firestoreCheckInFlight || !firestoreCheck.checkedAt) return null;
  if (now - Date.parse(firestoreCheck.checkedAt) < maxAgeMs) return null;
  return runFirestoreCheck();
}
