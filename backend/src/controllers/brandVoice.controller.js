import { getFirebaseFirestore } from '../config/firebaseAdmin.js';
import { ApiError } from '../middleware/errorHandler.js';
import { loadOwned } from '../services/context/generationContext.service.js';
import { buildVoiceProfile, summarizeVoiceProfile } from '../services/voice/brandVoice.service.js';
import { createLogger } from '../utils/logger.js';
import { safeFirebaseErrorMeta, safeHashId } from '../utils/firebaseDiagnostics.js';

const logger = createLogger('brand-voice');
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * Compiles the brand's writing samples into a voice profile and stores it on the brand.
 * Called by the studio right after a brand is saved.
 */
export async function compileBrandVoice(req, res, next, { firestore = getFirebaseFirestore() } = {}) {
  const brandId = req.params?.brandId;
  if (!ID_PATTERN.test(brandId || '')) {
    return next(new ApiError('validation_error', 'brandId is invalid.', 400, false));
  }
  if (!firestore) {
    return next(new ApiError('context_unavailable', 'Brand profiles are unavailable because Firebase Admin is not configured.', 503, true));
  }

  try {
    const brand = await loadOwned({ firestore, collection: 'brands', id: brandId, uid: req.user?.uid, notFoundCode: 'brand_not_found', label: 'brand voice', requestId: req.requestId });
    const profile = buildVoiceProfile(brand);
    try {
      await firestore.collection('brands').doc(brandId).update({ voiceProfile: profile, voiceProfileUpdatedAt: new Date().toISOString() });
    } catch (err) {
      logger.warn('Firebase operation failed', { requestId: req.requestId, operation: 'brand_voice.store', docIdHash: safeHashId(`brands/${brandId}`), ...safeFirebaseErrorMeta(err) });
      throw new ApiError('voice_profile_unavailable', 'The voice profile could not be saved. It will be built when you generate.', 503, true);
    }
    return res.json({
      data: { brandId, voiceProfile: summarizeVoiceProfile(profile), reason: profile ? null : 'no_samples' },
      error: null,
    });
  } catch (err) {
    return next(err);
  }
}
