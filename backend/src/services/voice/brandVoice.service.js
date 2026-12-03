import crypto from 'crypto';
import { compileVoice, scoreVoiceMatch, splitSamples, VOICE_PROFILE_VERSION } from './voiceProfile.js';

// Shown next to every Voice Match score so it is clear what it measures and what it does not.
export const VOICE_MATCH_MEASURES = "How closely this draft's style matches the brand's writing samples: sentence length, reading ease, punctuation, pronouns, emoji, hashtags and length, plus the brand's words to avoid. It does not predict reach or engagement.";

/** Brand vocabulary fields are free text; accept commas, semicolons or new lines between entries. */
export function splitVocabulary(text) {
  return String(text || '').split(/[,;\n]/).map((w) => w.trim()).filter(Boolean);
}

/** Fingerprint of everything the profile is compiled from, so a stale stored profile is never used. */
export function voiceSourceHash(brand) {
  const source = [VOICE_PROFILE_VERSION, brand?.sampleContent || '', brand?.vocabularyUse || '', brand?.vocabularyAvoid || ''].join('\u0000');
  return crypto.createHash('sha256').update(source).digest('hex').slice(0, 16);
}

/**
 * Compiles a brand document into a voice profile, or returns null when it has no usable
 * writing samples (each sample needs 20+ characters).
 */
export function buildVoiceProfile(brand) {
  if (splitSamples(brand?.sampleContent).length === 0) return null;
  const profile = compileVoice(brand.sampleContent, {
    name: brand.brandName || '',
    prefer: splitVocabulary(brand.vocabularyUse),
    avoid: splitVocabulary(brand.vocabularyAvoid),
  });
  return { ...profile, sourceHash: voiceSourceHash(brand) };
}

/** Uses the profile stored on the brand when it still matches the samples, otherwise compiles a fresh one. */
export function resolveVoiceProfile(brand) {
  const stored = brand?.voiceProfile;
  if (stored && stored.version === VOICE_PROFILE_VERSION && stored.sourceHash === voiceSourceHash(brand) && stored.features) {
    return stored;
  }
  return buildVoiceProfile(brand);
}

/** A short, display-safe summary of a profile for API responses. */
export function summarizeVoiceProfile(profile) {
  if (!profile) return null;
  return {
    sampleCount: profile.sampleCount,
    confidence: profile.confidence,
    signatureWords: profile.signatureWords.slice(0, 8),
    version: profile.version,
  };
}

/**
 * Adds a `voiceMatch` to each variant when there is a profile. Without one, returns `data`
 * untouched, so drafts generated without a brand look exactly as they did before.
 */
export function attachVoiceMatch(data, profile) {
  if (!profile || !Array.isArray(data?.variants)) return data;
  return {
    ...data,
    variants: data.variants.map((variant) => ({
      ...variant,
      voiceMatch: { ...scoreVoiceMatch(variant.content || '', profile), measures: VOICE_MATCH_MEASURES },
    })),
  };
}
