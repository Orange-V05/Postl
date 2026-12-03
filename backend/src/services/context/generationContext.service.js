import { getFirebaseFirestore } from '../../config/firebaseAdmin.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { createLogger } from '../../utils/logger.js';
import { safeFirebaseErrorMeta, safeHashId } from '../../utils/firebaseDiagnostics.js';
import { resolveVoiceProfile } from '../voice/brandVoice.service.js';

const logger = createLogger('generation-context');

// Only these fields reach the prompt, each clipped so one long brand profile cannot crowd out the brief.
const BRAND_FIELDS = {
  brandName: 80,
  description: 400,
  industry: 80,
  audience: 300,
  vocabularyUse: 300,
  vocabularyAvoid: 300,
  ctaStyle: 200,
  sampleContent: 1500,
  complianceNotes: 400,
};

const CAMPAIGN_FIELDS = {
  name: 80,
  objective: 60,
  audience: 300,
  keyMessage: 400,
  offer: 300,
  CTA: 200,
};

function pick(data, fields) {
  const out = {};
  for (const [key, max] of Object.entries(fields)) {
    const value = data?.[key];
    if (typeof value === 'string' && value.trim()) out[key] = value.trim().slice(0, max);
  }
  return out;
}

/** Loads one document and checks it belongs to `uid`. Returns the full document data. */
export async function loadOwned({ firestore, collection, id, uid, notFoundCode, label, requestId }) {
  const idHash = safeHashId(`${collection}/${id}`);
  let snap;
  try {
    snap = await firestore.collection(collection).doc(id).get();
  } catch (err) {
    logger.warn('Firebase operation failed', { requestId, operation: `context.load_${label}`, collection, docIdHash: idHash, ...safeFirebaseErrorMeta(err) });
    throw new ApiError('context_unavailable', `Your ${label} could not be loaded. Please try again.`, 503, true);
  }
  // A missing document and someone else's document get the same answer, so ids reveal nothing.
  if (!snap.exists || snap.data()?.userId !== uid) {
    throw new ApiError(notFoundCode, `That ${label} was not found. Pick another one or clear the selection.`, 404, false);
  }
  return snap.data();
}

/**
 * Loads the brand voice and campaign named by id, checking that both belong to `uid`.
 * Returns `{ brand?, campaign?, voiceProfile? }`: whitelisted, length-clipped string fields for the
 * prompt, plus the brand's compiled voice profile (null when the brand has no writing samples).
 */
export async function loadGenerationContext({ uid, brandProfileId, campaignId, requestId, firestore = getFirebaseFirestore() }) {
  if (!brandProfileId && !campaignId) return {};
  if (!uid) throw new ApiError('authentication_required', 'Authentication is required for AI requests.', 401, false);
  if (!firestore) throw new ApiError('context_unavailable', 'Brand and campaign profiles are unavailable because Firebase Admin is not configured.', 503, true);

  const [brandDoc, campaignDoc] = await Promise.all([
    brandProfileId ? loadOwned({ firestore, collection: 'brands', id: brandProfileId, uid, notFoundCode: 'brand_not_found', label: 'brand voice', requestId }) : null,
    campaignId ? loadOwned({ firestore, collection: 'campaigns', id: campaignId, uid, notFoundCode: 'campaign_not_found', label: 'campaign', requestId }) : null,
  ]);

  const context = {};
  if (brandDoc) {
    context.brand = pick(brandDoc, BRAND_FIELDS);
    // Compiled from the full samples, not the clipped prompt copy. Used to score drafts, never sent to the model.
    context.voiceProfile = resolveVoiceProfile(brandDoc);
  }
  if (campaignDoc) context.campaign = pick(campaignDoc, CAMPAIGN_FIELDS);
  return context;
}
