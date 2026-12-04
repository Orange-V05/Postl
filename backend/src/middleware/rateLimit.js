import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

export const apiRateLimit = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  message: (req) => ({
    data: null,
    error: {
      code: 'rate_limited',
      message: 'Too many requests. Please try again later.',
      requestId: req.requestId,
      retryable: true,
    },
  }),
});

export const USER_RATE_LIMIT_MESSAGE = "You're sending requests faster than POSTL can write them. Wait a moment and try again.";

/**
 * A per-user burst limit, keyed by the verified Firebase uid (never by a body field or the IP).
 * Mount it after `authenticate` and before the controller, so a limited request never reserves
 * daily quota or loads Firestore context. Limiters created with the same `name` should be one
 * instance, shared by every route that belongs to the same bucket.
 *
 * Memory store: counts live in this one process. That is correct on Render's single instance.
 * Counts reset on restart or deploy, and if the service is ever scaled to N instances the effective
 * limit becomes N times `max`. A shared store (Firestore or Redis) would be needed then.
 */
export function userRateLimit({ name, windowMs, max }) {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    // authenticate has already rejected requests without a verified uid, so the fallback is never used in practice.
    keyGenerator: (req) => `${name}:${req.user?.uid || 'missing-uid'}`,
    statusCode: 429,
    message: (req) => ({
      data: null,
      error: {
        code: 'rate_limited',
        message: USER_RATE_LIMIT_MESSAGE,
        requestId: req.requestId,
        retryable: true,
      },
    }),
  });
}

// /generate-post and /repurpose share one bucket: both make model calls on the same free providers.
export const aiUserLimit = userRateLimit({ name: 'ai', windowMs: env.AI_USER_RATE_WINDOW_MS, max: env.AI_USER_RATE_MAX });
// Saving a brand compiles its voice profile (Firestore read and write, no model call).
export const voiceProfileUserLimit = userRateLimit({ name: 'voice-profile', windowMs: env.AI_USER_RATE_WINDOW_MS, max: env.VOICE_PROFILE_RATE_MAX });
// Spec 012: exporting reads every document the user owns; deleting writes to all of them.
export const ACCOUNT_RATE_WINDOW_MS = 10 * 60 * 1000;
export const accountExportUserLimit = userRateLimit({ name: 'account-export', windowMs: ACCOUNT_RATE_WINDOW_MS, max: 5 });
export const accountDeleteUserLimit = userRateLimit({ name: 'account-delete', windowMs: ACCOUNT_RATE_WINDOW_MS, max: 3 });
