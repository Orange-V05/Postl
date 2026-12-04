import { categorizeHashtags } from './strategy.service.js';
import { UNTRUSTED_TAGS } from './untrusted.js';

// Shapes that only our prompt template produces. A reply holding two or more of them is echoing
// the instructions rather than writing a post. Ordinary words never count: RULES: and CONSTRAINTS:
// count only as a header alone on its own line (as in the template), and block names only as tags
// (<campaign>, </ user_idea >), so "GIVEAWAY RULES: follow us" or "our campaign" is not affected.
const PROMPT_MARKERS = [
  /You are POSTL, a senior content strategist/,
  /Return exactly this JSON shape/,
  /^[ \t]*CONSTRAINTS:[ \t]*$/m,
  /^[ \t]*RULES:[ \t]*$/m,
  /Variant strategy:/,
  ...UNTRUSTED_TAGS.map((tag) => new RegExp(`<\\s*\\/?\\s*${tag}\\s*>`, 'i')),
];

/** True when `content` contains two or more distinct prompt-template markers. */
export function looksLikePromptLeak(content) {
  const text = String(content || '');
  if (!text) return false;
  let found = 0;
  for (const marker of PROMPT_MARKERS) {
    if (marker.test(text)) found += 1;
    if (found >= 2) return true;
  }
  return false;
}

export function parseProviderOutput(text, request) {
  const raw = text || '';
  const stripped = raw.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  const candidate = extractJson(stripped);
  const parsed = tryParseJson(stripped) || tryParseJson(candidate) || tryParseJson(escapeControlCharsInStrings(candidate));
  if (parsed?.content) return normalizeStructuredOutput(parsed, request);
  // Cut-off or otherwise broken JSON: recover the post text instead of showing raw JSON.
  const recovered = recoverContentField(stripped);
  if (recovered) return legacyPlainText(recovered, request);
  return legacyPlainText(raw, request);
}

function tryParseJson(text) {
  if (!text) return null;
  try { return JSON.parse(text); } catch { return null; }
}

function extractJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return '';
  return text.slice(start, end + 1);
}

/** Models often put raw line breaks inside JSON strings, which JSON.parse rejects. */
function escapeControlCharsInStrings(text) {
  if (!text) return '';
  let out = '';
  let inString = false;
  let escaped = false;
  for (const ch of text) {
    if (inString) {
      if (escaped) { escaped = false; out += ch; continue; }
      if (ch === '\\') { escaped = true; out += ch; continue; }
      if (ch === '"') { inString = false; out += ch; continue; }
      if (ch === '\n') { out += '\\n'; continue; }
      if (ch === '\r') { continue; }
      if (ch === '\t') { out += '\\t'; continue; }
      out += ch;
    } else {
      if (ch === '"') inString = true;
      out += ch;
    }
  }
  return out;
}

function recoverContentField(text) {
  const match = /"content"\s*:\s*"((?:[^"\\]|\\.)*)/s.exec(text || '');
  if (!match) return '';
  // A cut-off string can end on a lone backslash; drop it so the remainder still decodes.
  const body = match[1].replace(/\\$/, '');
  try {
    return JSON.parse(`"${body.replace(/\r/g, '').replace(/\n/g, '\\n').replace(/\t/g, '\\t')}"`);
  } catch {
    return body.replace(/\\n/g, '\n').replace(/\\"/g, '"');
  }
}

export function legacyCleanAIResult(text) {
  if (!text) return '';
  let clean = text;
  [/^(Here(?:'s| is).*?:?\s*\n?)/i, /^(Sure[!,.].*?\n)/i, /^(Absolutely[!,.].*?\n)/i, /^(Of course[!,.].*?\n)/i].forEach((p) => { clean = clean.replace(p, ''); });
  ['<|RESULT|>:', 'Creative Post:', 'Instruction:', 'Output:', 'JSON:', 'Content:', 'Response:'].forEach((mark) => { if (clean.includes(mark)) clean = clean.split(mark).pop(); });
  clean = clean.replace(/IMAGE_TAG:.*$/is, '').replace(/^\s*["']|["']\s*$/g, '').replace(/\n{4,}/g, '\n\n\n');
  return clean.trim();
}

function legacyPlainText(text, request) {
  const content = legacyCleanAIResult(text);
  return { content, hook: content.split('\n').find(Boolean) || '', cta: '', hashtags: categorizeHashtags(content.match(/#[\w-]+/g) || [], request), framework: inferFramework(content, request), audienceIntent: request.audience || 'General audience', contentGoal: request.objective };
}

function normalizeStructuredOutput(parsed, request) {
  return { content: String(parsed.content || '').trim(), hook: parsed.hook || '', cta: parsed.cta || parsed.CTA || '', hashtags: categorizeHashtags(parsed.hashtags || [], request), framework: parsed.strategy?.framework || parsed.framework || inferFramework(parsed.content, request), audienceIntent: parsed.strategy?.audienceIntent || request.audience || 'General audience', contentGoal: parsed.strategy?.contentGoal || request.objective, rationale: parsed.rationale || parsed.strategy?.rationale || '' };
}

function inferFramework(content, request) {
  if (request.objective === 'conversion' || request.platform === 'ad') return 'Problem → Promise → Proof → CTA';
  if (request.contentType === 'thread') return 'Hook → Steps → Takeaway';
  if (/\?/.test(content || '')) return 'Insight → Engagement Prompt';
  return 'Hook → Value → Next Step';
}
