import { PLATFORMS, charLimitFor } from './contentDefinitions.js';

export function scorePlatformFit(content, request) {
  const platform = PLATFORMS[request.platform] || PLATFORMS.twitter;
  // The same limit the prompt asked for; returned so the result view's character bar uses it too.
  const charLimit = charLimitFor(request.platform, request.contentType);
  const text = content || '';
  const factors = [];
  const firstLine = text.split('\n').find(Boolean) || '';

  // A platform's own limit is hard: a draft over it cannot be posted as is, so the length factor drops
  // to 0 and the total stays below the Strong band (max 75). POSTL's suggested lengths keep the gentle penalty.
  const overBy = text.length - charLimit.max;
  const overPlatformLimit = charLimit.kind === 'platform' && overBy > 0;
  const lengthScore = overBy <= 0 ? 25 : overPlatformLimit ? 0 : Math.max(0, 25 - Math.ceil(overBy / 50));
  const limitWords = charLimit.kind === 'platform' ? `the ${platform.label} limit` : `the suggested length for ${platform.label}`;
  const lengthExplanation = overPlatformLimit
    ? `${text.length} characters: ${overBy} over ${limitWords} of ${charLimit.max}. Shorten it before posting.`
    : `${text.length} characters; ${limitWords} is ${charLimit.max}.`;
  factors.push({ key: 'length', score: lengthScore, max: 25, explanation: lengthExplanation });

  const hookScore = firstLine.length > 0 && firstLine.length <= 120 ? 20 : 8;
  factors.push({ key: 'hook', score: hookScore, max: 20, explanation: hookScore === 20 ? 'The opening line is concise enough to act as a hook.' : 'The opening line may be too long or unclear.' });

  const readabilityScore = /\n/.test(text) || text.length < 280 ? 15 : 8;
  factors.push({ key: 'readability', score: readabilityScore, max: 15, explanation: readabilityScore === 15 ? 'Formatting supports quick scanning.' : 'Consider shorter paragraphs or line breaks.' });

  const objectiveScore = objectiveSignal(text, request.objective) ? 20 : 10;
  factors.push({ key: 'objective-fit', score: objectiveScore, max: 20, explanation: objectiveExplanation(request.objective, objectiveScore === 20) });

  const ctaScore = request.callToAction || /\b(comment|reply|save|share|click|download|join|book|try|learn)\b/i.test(text) ? 10 : 3;
  factors.push({ key: 'cta', score: ctaScore, max: 10, explanation: ctaScore === 10 ? 'A next step is present.' : 'No clear next step detected.' });

  const voiceScore = request.tone && toneSignal(text, request.tone) ? 10 : 6;
  factors.push({ key: 'tone-fit', score: voiceScore, max: 10, explanation: `Heuristic tone check for ${request.tone}.` });

  const total = factors.reduce((sum, f) => sum + f.score, 0);
  // Belt and braces: whatever the other factors add up to, over a platform limit is never "Strong fit".
  const score = overPlatformLimit ? Math.min(total, 79) : total;
  const label = score >= 80 ? 'strong' : score >= 60 ? 'usable' : 'needs-work';
  return { score, label, maxScore: 100, factors, charLimit, disclaimer: 'This is a heuristic Platform Fit Score, not a prediction of reach or engagement.' };
}

// Each goal: its name in plain words, the signal pattern, and what that pattern looks for in plain words.
export const OBJECTIVE_SIGNALS = {
  awareness: { name: 'awareness', pattern: /introduc|discover|new|why/i, description: 'introducing or discovering something new, or why it matters' },
  engagement: { name: 'engagement', pattern: /\?|comment|reply|share|save/i, description: 'a question, or an invitation to comment, reply, share or save' },
  education: { name: 'education', pattern: /how|lesson|guide|steps|framework/i, description: 'how-to wording, steps, a lesson, a guide or a framework' },
  authority: { name: 'authority', pattern: /proof|data|research|learned|experience/i, description: 'proof, data, research or lessons from experience' },
  traffic: { name: 'traffic', pattern: /read|link|visit|learn more/i, description: 'a pointer to read more, visit or follow a link' },
  'lead-generation': { name: 'lead generation', pattern: /download|book|demo|guide|subscribe/i, description: 'an offer to download, book a demo, get a guide or subscribe' },
  conversion: { name: 'conversion', pattern: /start|buy|try|join|offer|limited/i, description: 'an invitation to start, buy, try or join, or an offer' },
  announcement: { name: 'announcement', pattern: /launch|announce|new|release/i, description: 'news of a launch, a release or something new' },
  community: { name: 'community', pattern: /we|together|community|join/i, description: '"we", "together", community or an invitation to join' },
  recruitment: { name: 'recruitment', pattern: /hiring|role|apply|team/i, description: 'hiring, a role, the team or how to apply' },
};

function objectiveSignal(text, objective) {
  return (OBJECTIVE_SIGNALS[objective]?.pattern || /.*/).test(text);
}

function objectiveExplanation(objective, found) {
  const signal = OBJECTIVE_SIGNALS[objective];
  // Unknown goals keep full points, as before; say so instead of pretending a check ran.
  if (!signal) return 'The goal given is not one this check knows, so it was skipped and given full points.';
  return `Looked for signs of your goal (${signal.name}: ${signal.description}) and found ${found ? 'some' : 'none'}.`;
}

function toneSignal(text, tone) {
  if (tone === 'minimal') return text.length < 500;
  if (tone === 'data-driven') return /\d|%|research|data/i.test(text);
  if (tone === 'witty') return /[!?]|plot twist|funny|irony/i.test(text);
  return true;
}

export function categorizeHashtags(rawHashtags = [], request) {
  const tags = rawHashtags.map((tag) => tag.replace(/^#/, '').trim().toLowerCase()).filter(Boolean);
  if (!['twitter', 'instagram', 'tiktok'].includes(request.platform)) return null;
  const banned = new Set(['viral', 'trending', 'fyp', 'instagood', 'explore', 'foryou']);
  const clean = [...new Set(tags)].filter((tag) => !banned.has(tag)).slice(0, request.platform === 'instagram' ? 15 : 5);
  return { broad: clean.slice(0, 2), niche: clean.slice(2, 6), community: clean.slice(6, 10), brand: [], campaign: [] };
}

export function benchmarkTiming(request, timezone = 'UTC') {
  return { timezone, source: 'Generic industry benchmark', recommendation: genericTiming(request.platform), disclaimer: 'No connected account-performance data is available, so this is not personalized posting-time advice.' };
}

function genericTiming(platform) {
  const map = { twitter: 'Weekday mornings or lunch breaks', instagram: 'Late morning or early evening', linkedin: 'Tuesday to Thursday business mornings', tiktok: 'Afternoon to evening testing windows', email: 'Midweek morning send tests', blog: 'Publish early in the week for distribution', ad: 'Test continuously by audience segment' };
  return map[platform] || 'Test multiple windows and compare performance.';
}
