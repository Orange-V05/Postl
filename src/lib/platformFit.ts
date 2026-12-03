// Platform Fit Score: one place for what it says about itself and how it is coloured.
// Thresholds match the backend's labels (backend/src/services/generation/strategy.service.js).

/** What the score checks, in plain words. Shown wherever the score is. */
export const PLATFORM_FIT_EXPLANATION = 'Checks length, opening line, readability, call to action, tone and fit with your goal. Not a prediction of reach or engagement.';

export type PlatformFitTone = 'success' | 'warm' | 'danger';

export function platformFitTone(score: number): PlatformFitTone {
  return score >= 80 ? 'success' : score >= 60 ? 'warm' : 'danger';
}

export function platformFitLabel(score: number): 'Strong fit' | 'Usable' | 'Needs work' {
  const tone = platformFitTone(score);
  return tone === 'success' ? 'Strong fit' : tone === 'warm' ? 'Usable' : 'Needs work';
}

/** The score stored on a saved post: studio and new repurpose saves write platformFitScore, older repurpose saves wrote engagementScore. */
export function storedPlatformFit(post: { platformFitScore?: number | null; engagementScore?: number | null }): number | null {
  const score = post.platformFitScore ?? post.engagementScore;
  return typeof score === 'number' && Number.isFinite(score) ? score : null;
}
