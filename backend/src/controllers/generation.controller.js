import { ApiError } from '../middleware/errorHandler.js';
import { validateGenerationRequest } from '../validation/generation.schema.js';
import { generateContent } from '../services/generation/generation.service.js';
import { assertUserQuota, releaseUserQuota } from '../services/quota/quota.service.js';

export async function generatePost(req, res, next) {
  const { error, value } = validateGenerationRequest(req.body);
  if (error) {
    return next(new ApiError('validation_error', 'Generation request is invalid.', 400, false, error.details.map((d) => ({ path: d.path, message: d.message }))));
  }

  const uid = req.user?.uid;
  let reservation;
  try {
    // quota_exceeded is thrown as a 429 ApiError and reaches the error handler unchanged.
    reservation = await assertUserQuota({ uid, kind: 'generation', requestId: req.requestId });
  } catch (err) {
    return next(err);
  }

  try {
    const data = await generateContent({ request: value, user: req.user, requestId: req.requestId });
    return res.json({ data, error: null });
  } catch (err) {
    await releaseUserQuota({ uid, kind: 'generation', reservation, requestId: req.requestId });
    return next(err);
  }
}
