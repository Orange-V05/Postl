// Types for voiceProfile.js, so the frontend can import the same engine the backend runs.
// Keep in step with voiceProfile.js.

export type VoiceFeatureKey =
  | 'chars' | 'sentenceWords' | 'readingEase' | 'lineBreaks' | 'emoji' | 'exclamations'
  | 'questions' | 'hashtags' | 'firstPersonSingular' | 'firstPersonPlural' | 'secondPerson' | 'contractions';

export type VoiceConfidence = 'low' | 'medium' | 'high';

export interface VoiceProfile {
  version: string;
  name: string;
  sampleCount: number;
  confidence: VoiceConfidence;
  features: Record<VoiceFeatureKey, { mean: number; spread: number }>;
  signatureWords: string[];
  prefer: string[];
  avoid: string[];
}

export interface VoiceTrait {
  key: VoiceFeatureKey;
  label: string;
  value: number;
  unit: string;
}

export interface VoiceMatch {
  score: number;
  label: 'sounds-like-you' | 'close' | 'off-voice';
  notes: string[];
  revisionHints: string[];
  avoidHits: string[];
  signatureHits: string[];
  profileVersion: string;
  confidence: VoiceConfidence;
}

export const VOICE_PROFILE_VERSION: string;
export const MIN_SAMPLE_CHARS: number;
export const CONFIDENCE_THRESHOLDS: Readonly<{ medium: number; high: number }>;
export function splitPosts(text: string | null | undefined): string[];
export function countsParagraphsAsPosts(text: string | null | undefined): boolean;
export function normalizeApostrophes(text: string | null | undefined): string;
export function splitSamples(text: string | null | undefined): string[];
export function measure(text: string): Record<VoiceFeatureKey | 'openerQuestion', number>;
export function compileVoice(
  samples: string | string[],
  options?: { avoid?: string[]; prefer?: string[]; name?: string },
): VoiceProfile;
export function describeProfile(profile: VoiceProfile | null | undefined): VoiceTrait[];
export function scoreVoiceMatch(draft: string, profile: VoiceProfile): VoiceMatch;
