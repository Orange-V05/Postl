// Declared before PLATFORMS, which calls normalizeFormat (through charLimitFor) while the module loads.
export const LEGACY_FORMAT_MAP = {
  blog: 'outline',
  email: 'subject',
};

// The one set of character limits. kind 'platform' is a real limit set by the platform;
// kind 'guide' is POSTL's suggested length. The prompt, Platform Fit's length factor and the
// result view's character bar (via analysis.charLimit) all read this.
const CHAR_LIMITS = {
  twitter: { default: { max: 280, kind: 'platform' } },
  instagram: { default: { max: 2200, kind: 'platform' } },
  linkedin: { default: { max: 3000, kind: 'platform' } },
  tiktok: {
    // Spoken: about 60 seconds at about 150 words a minute. POSTL's suggestion, not a TikTok rule.
    script: { max: 1000, kind: 'guide' },
    // TikTok caption limit (2023); re-check.
    caption: { max: 4000, kind: 'platform' },
    // A few alternative opening lines. POSTL's suggestion.
    hooks: { max: 300, kind: 'guide' },
  },
  email: { default: { max: 2000, kind: 'guide' } },
  blog: { default: { max: 6000, kind: 'guide' } },
  // Not tied to one ad network, and each network has its own fields and limits.
  ad: { default: { max: 500, kind: 'guide' } },
};

const PLATFORM_DEFINITIONS = {
  twitter: { label: 'Twitter / X', formats: ['single', 'thread', 'ad'] },
  instagram: { label: 'Instagram', formats: ['caption', 'carousel', 'script', 'ad'] },
  linkedin: { label: 'LinkedIn', formats: ['single', 'article', 'carousel', 'ad'] },
  tiktok: { label: 'TikTok', formats: ['script', 'caption', 'hooks'] },
  email: { label: 'Email', formats: ['subject', 'email', 'newsletter'] },
  blog: { label: 'Blog', formats: ['outline', 'article', 'seoBrief'] },
  ad: { label: 'Ad Copy', formats: ['ad'] },
};

/** The character limit for a platform and format: `{ max, kind }`, kind 'platform' or 'guide'. Unknown platforms fall back to Twitter / X, as Platform Fit does. */
export function charLimitFor(platform, format) {
  const limits = CHAR_LIMITS[platform] || CHAR_LIMITS.twitter;
  const definition = PLATFORM_DEFINITIONS[platform] || PLATFORM_DEFINITIONS.twitter;
  const limit = limits[normalizeFormat(format)] || limits.default || limits[definition.formats[0]];
  return { max: limit.max, kind: limit.kind };
}

// maxChars stays for GET /api/models: the value for each platform's first (default) format.
export const PLATFORMS = Object.fromEntries(Object.entries(PLATFORM_DEFINITIONS).map(([id, definition]) => [
  id,
  { ...definition, maxChars: charLimitFor(id, definition.formats[0]).max },
]));

export const TONES = ['professional', 'casual', 'witty', 'enthusiastic', 'bold', 'minimal', 'storytelling', 'data-driven'];
export const TOPICS = ['general', 'motivational', 'tech', 'travel', 'funny', 'educational', 'startup'];
export const OBJECTIVES = ['awareness', 'engagement', 'education', 'authority', 'traffic', 'lead-generation', 'conversion', 'announcement', 'community', 'recruitment'];

export const VARIANT_STRATEGIES = [
  { id: 'authority', label: 'Authority / Educational', instruction: 'Teach clearly, use evidence, and make the reader trust the expertise.' },
  { id: 'story', label: 'Personal Story / Emotional', instruction: 'Use a relatable story arc, emotional tension, and a human takeaway.' },
  { id: 'conversion', label: 'Contrarian / High-Conversion', instruction: 'Challenge an assumption, make the value concrete, and drive action.' },
];

export function normalizeFormat(format) {
  return LEGACY_FORMAT_MAP[format] || format || 'single';
}

export function assertPlatformFormat(platform, format) {
  const definition = PLATFORMS[platform];
  if (!definition) return { ok: false, message: `Unsupported platform: ${platform}` };
  const normalized = normalizeFormat(format);
  if (!definition.formats.includes(normalized)) {
    return { ok: false, message: `${definition.label} does not support format '${format}'. Supported formats: ${definition.formats.join(', ')}` };
  }
  return { ok: true, format: normalized, definition };
}
