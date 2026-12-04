import { ApiError } from '../middleware/errorHandler.js';
import { generateContent } from '../services/generation/generation.service.js';
import { assertUserQuota, releaseUserQuota } from '../services/quota/quota.service.js';
import { repurposeErrorMessage, validateRepurposeRequest } from '../validation/repurpose.schema.js';

export async function repurposeContent(req, res, next) {
  const { error, value } = validateRepurposeRequest(req.body);
  if (error) {
    return next(new ApiError('validation_error', repurposeErrorMessage(error), 400, false, error.details.map((d) => ({ path: d.path, message: d.message }))));
  }
  const { sourceText, sourceType, outputs, objective, audience, tone, modelId } = value;

  const uid = req.user?.uid;
  let reservation;
  try {
    // quota_exceeded is thrown as a 429 ApiError and reaches the error handler unchanged.
    reservation = await assertUserQuota({ uid, kind: 'repurpose', requestId: req.requestId });
  } catch (err) {
    return next(err);
  }

  try {
    // Outputs look like "linkedin-single" or "instagram-carousel"; split on the first hyphen only.
    // Keep the assets that succeed; one slow or rate-limited output should not sink the rest.
    const settled = await Promise.allSettled(outputs.map(async (output) => {
      const raw = String(output);
      const cut = raw.indexOf('-');
      const platformRaw = cut === -1 ? raw : raw.slice(0, cut);
      const formatRaw = cut === -1 ? '' : raw.slice(cut + 1);
      const platform = platformRaw === 'x' ? 'twitter' : (platformRaw || 'linkedin');
      const contentType = formatRaw || 'single';
      // The source goes in its own <source_text> block (promptBuilder); only our instruction is the idea.
      // sourceText is also part of the request, so it stays part of the draft cache key.
      const prompt = `Repurpose this ${sourceType} (the source text below) into a ${platform} ${contentType} post.`;
      const data = await generateContent({ request: { prompt, sourceText, platform, contentType, topic: 'general', objective, audience, tone, language: 'English', locale: 'en-US', creativity: 0.6, variants: 1, modelId, callToAction: '', serverConstraints: 'Preserve the source meaning. Do not invent facts.' }, user: req.user, requestId: req.requestId });
      return { output: raw, ...data.variants[0] };
    }));
    const assets = settled.filter((item) => item.status === 'fulfilled').map((item) => item.value);
    if (!assets.length) throw settled[0].reason;
    const failed = settled
      .map((item, index) => (item.status === 'rejected' ? { output: String(outputs[index]), code: item.reason?.code || 'ai_unavailable', message: item.reason?.message || 'Generation failed.' } : null))
      .filter(Boolean);
    res.json({ data: { requestId: req.requestId, assets, failed }, error: null });
  } catch (err) {
    // Nothing was delivered, so give the reserved quota back.
    await releaseUserQuota({ uid, kind: 'repurpose', reservation, requestId: req.requestId });
    next(err);
  }
}
