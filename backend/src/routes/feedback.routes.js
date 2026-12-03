import { Router } from 'express';
import { getFirebaseFirestore } from '../config/firebaseAdmin.js';
import { authenticate } from '../middleware/authenticate.js';
import { ApiError } from '../middleware/errorHandler.js';

const router = Router();
const TYPES = new Set(['like', 'dislike', 'bug', 'idea', 'general']);

function clip(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

router.post('/feedback', authenticate, async (req, res, next) => {
  const body = req.body || {};
  const type = TYPES.has(body.type) ? body.type : 'general';
  const message = clip(body.message, 2000);
  const rating = Number.isInteger(body.rating) && body.rating >= 1 && body.rating <= 5 ? body.rating : null;

  if (!message && rating === null && type === 'general') {
    return next(new ApiError('validation_error', 'Send a message, a rating or a like/dislike.', 400, false));
  }

  const db = getFirebaseFirestore();
  if (!db) {
    return next(new ApiError('feedback_unavailable', 'Feedback storage is not configured on this server.', 503, true));
  }

  try {
    const doc = await db.collection('feedback').add({
      uid: req.user.uid,
      type,
      message,
      rating,
      variantId: clip(body.variantId, 128) || null,
      requestId: clip(body.requestId, 128) || req.requestId || null,
      createdAt: new Date().toISOString(),
    });
    res.status(201).json({ data: { id: doc.id, accepted: true }, error: null });
  } catch (err) {
    next(err);
  }
});

export default router;
