import { ApiError } from '../middleware/errorHandler.js';
import { validateGenerationRequest } from '../validation/generation.schema.js';
import { generateContent } from '../services/generation/generation.service.js';
import { assertUserQuota, releaseUserQuota } from '../services/quota/quota.service.js';
import { loadGenerationContext } from '../services/context/generationContext.service.js';
import { attachVoiceMatch } from '../services/voice/brandVoice.service.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('generation');

// Voice Match is extra information about a draft that already succeeded; a scoring problem must not cost the user it.
function scoreVoice(data, voiceProfile, requestId) {
  try {
    return attachVoiceMatch(data, voiceProfile);
  } catch (err) {
    logger.warn('Voice match scoring failed', { requestId, message: err?.message });
    return data;
  }
}

export async function generatePost(req, res, next) {
  const { error, value } = validateGenerationRequest(req.body);
  if (error) {
    return next(new ApiError('validation_error', 'Generation request is invalid.', 400, false, error.details.map((d) => ({ path: d.path, message: d.message }))));
  }

  const uid = req.user?.uid;
  let context;
  let voiceProfile;
  try {
    // Load brand and campaign before reserving quota, so a bad id costs nothing.
    ({ voiceProfile, ...context } = await loadGenerationContext({ uid, brandProfileId: value.brandProfileId, campaignId: value.campaignId, requestId: req.requestId }));
  } catch (err) {
    return next(err);
  }

  let reservation;
  try {
    // quota_exceeded is thrown as a 429 ApiError and reaches the error handler unchanged.
    reservation = await assertUserQuota({ uid, kind: 'generation', requestId: req.requestId });
  } catch (err) {
    return next(err);
  }

  try {
    // Fill audience and CTA from the stored campaign or brand when the brief leaves them blank.
    const request = {
      ...value,
      ...context,
      audience: value.audience || context.campaign?.audience || context.brand?.audience || '',
      callToAction: value.callToAction || context.campaign?.CTA || context.brand?.ctaStyle || '',
    };
    const data = await generateContent({ request, user: req.user, requestId: req.requestId });
    return res.json({ data: scoreVoice(data, voiceProfile, req.requestId), error: null });
  } catch (err) {
    await releaseUserQuota({ uid, kind: 'generation', reservation, requestId: req.requestId });
    return next(err);
  }
}
