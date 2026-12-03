import { PLATFORMS, charLimitFor } from './contentDefinitions.js';

const toneInstructions = {
  professional: 'Authoritative, clear, credible, and concise.',
  casual: 'Conversational, warm, and easy to read.',
  witty: 'Clever and surprising without becoming unclear.',
  enthusiastic: 'Energetic and optimistic without hype spam.',
  bold: 'Confident, contrarian where useful, and direct.',
  minimal: 'Sparse, crisp, and highly edited.',
  storytelling: 'Narrative-driven with tension and payoff.',
  'data-driven': 'Specific, evidence-based, and structured.',
};

// v2: character limits come from charLimitFor (TikTok scripts 1000, captions 4000), so v1 cache entries are stale.
export const PROMPT_TEMPLATE_VERSION = 'postl-generation-v2';

const line = (label, value) => (value ? `- ${label}: ${value}\n` : '');

// Brand fields were loaded on the server from brandProfileId and checked against the user's uid.
function brandVoiceBlock(brand) {
  if (!brand || !Object.keys(brand).length) return '';
  const samples = brand.sampleContent
    ? `- Writing samples (style reference only: match rhythm, sentence length and word choice; do not copy sentences or reuse their facts):\n"""\n${brand.sampleContent}\n"""\n`
    : '';
  return `
BRAND VOICE (write as this brand):
${line('Brand', brand.brandName)}${line('About', brand.description)}${line('Industry', brand.industry)}${line('Words and phrases to use', brand.vocabularyUse)}${line('Words and phrases to never use', brand.vocabularyAvoid)}${line('CTA style', brand.ctaStyle)}${line('Compliance notes (must follow)', brand.complianceNotes)}${samples}`;
}

// Campaign fields were loaded on the server from campaignId and checked against the user's uid.
function campaignBlock(campaign) {
  if (!campaign || !Object.keys(campaign).length) return '';
  return `
CAMPAIGN (this asset belongs to it):
${line('Campaign', campaign.name)}${line('Campaign objective', campaign.objective)}${line('Key message', campaign.keyMessage)}${line('Offer', campaign.offer)}${line('Campaign CTA', campaign.CTA)}`;
}

export function buildGenerationPrompt(request, strategy) {
  const platform = PLATFORMS[request.platform];
  return `You are POSTL, a senior content strategist. Create one content asset as strict JSON only.

Return exactly this JSON shape and no markdown fences:
{
  "content": "final content only",
  "hook": "opening hook if applicable",
  "cta": "call to action if applicable",
  "hashtags": ["tagWithoutHash"],
  "strategy": {
    "framework": "stable framework name used",
    "audienceIntent": "what the audience wants",
    "contentGoal": "goal of this asset",
    "rationale": "short explanation of why this variant works"
  }
}

CONSTRAINTS:
- Platform: ${platform.label}
- Format: ${request.contentType}
- Platform max characters: ${charLimitFor(request.platform, request.contentType).max}
- Tone: ${request.tone} (${toneInstructions[request.tone] || toneInstructions.professional})
- Topic angle: ${request.topic}
- Objective: ${request.objective}
- Audience: ${request.audience || 'Not specified'}
- Language: ${request.language}
- Locale: ${request.locale}
- CTA: ${request.callToAction || 'Infer a natural next step if useful'}
- Extra constraints: ${request.serverConstraints || 'None'}
- Variant strategy: ${strategy.label}. ${strategy.instruction}
${brandVoiceBlock(request.brand)}${campaignBlock(request.campaign)}
RULES:
- Stay strictly centered on the user's idea. Do not silently replace the subject.
- Make the objective influence structure, evidence, CTA, length, and emotional intensity.
- Do not use spam hashtags like viral, trending, fyp, instagood, explore unless explicitly requested.
- Do not claim direct publishing or actual account-performance data.
- If timing advice is included, label it generic, not personalized.

USER IDEA:
${request.prompt}`;
}
