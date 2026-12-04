// The voice engine in the browser: the same file the backend runs (one copy, no drift).
// It is plain ES with no imports, so Vite bundles it directly; types are in voiceProfile.d.ts.
export {
  VOICE_PROFILE_VERSION,
  MIN_SAMPLE_CHARS,
  CONFIDENCE_THRESHOLDS,
  splitPosts,
  countsParagraphsAsPosts,
  splitSamples,
  compileVoice,
  describeProfile,
} from '../../backend/src/services/voice/voiceProfile.js';
export type { VoiceProfile, VoiceTrait, VoiceConfidence } from '../../backend/src/services/voice/voiceProfile.js';
