// Voice engine prototype: turns writing samples into a measurable voice profile,
// then scores any draft against it and explains the biggest differences.
// Deterministic, no model calls, so it is free to run on every draft.
// Plain ES with no imports and no Node-only APIs: the browser imports this same file
// (src/lib/voiceEngine.ts) for the live voice profile preview, so there is one copy of the engine.
// Types for the browser are in voiceProfile.d.ts beside this file.

const STOPWORDS = new Set(('a an and are as at be but by for from has have i if in into is it its me my of on or our so that the their them then there these they this to was we were what when which who will with you your not no do does did just can could would should about more than also how all any been being up out over very'
  // Very common words that say nothing about a voice (added in voice-v1).
  + ' going every really still much some only even because here like many most other into each').split(' '));
const EMOJI = /\p{Extended_Pictographic}/gu;

// v1: posts with paragraphs are no longer split into several samples when --- or ### separate posts,
// and curly apostrophes count as apostrophes (contractions and "I'm"/"we're" were missed before).
export const VOICE_PROFILE_VERSION = 'voice-v1';

/** A post shorter than this (after trimming) is not read as a sample. */
export const MIN_SAMPLE_CHARS = 20;

/** Fewest readable posts for each confidence level (fewer than `medium` is low). */
export const CONFIDENCE_THRESHOLDS = Object.freeze({ medium: 3, high: 8 });

// A line holding only --- or ### (3 or more), with optional spaces around it.
const SEPARATOR_LINE = /^[^\S\n]*(?:-{3,}|#{3,})[^\S\n]*$/m;
const SEPARATOR_LINES = /^[^\S\n]*(?:-{3,}|#{3,})[^\S\n]*$/gm;
// Before any separator line is present, posts were (and still are) separated by blank lines too.
const LEGACY_SPLIT = /\n\s*(?:-{3,}|#{3,})\s*\n|\n{2,}(?=\S)/;

/**
 * Splits pasted text into posts, keeping posts that are too short to read (but not empty ones).
 * With at least one separator line (--- or ### on its own line), only separator lines divide posts,
 * so blank lines inside a post stay inside it. Without one, blank lines divide posts as before.
 */
export function splitPosts(text) {
  const t = String(text || '');
  const parts = SEPARATOR_LINE.test(t) ? t.split(SEPARATOR_LINES) : t.split(LEGACY_SPLIT);
  return parts.map((s) => s.trim()).filter((s) => s.length > 0);
}

/** Splits a block of pasted samples into the posts the engine reads (each 20+ characters). */
export function splitSamples(text) {
  return splitPosts(text).filter((s) => s.length >= MIN_SAMPLE_CHARS);
}

function sentences(text) {
  return text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => /\w/.test(s));
}

/**
 * True when the text has no separator line but blank lines divide it into several posts, so each
 * paragraph is being counted as a post. The preview uses it to suggest --- between posts.
 */
export function countsParagraphsAsPosts(text) {
  const t = String(text || '');
  return !SEPARATOR_LINE.test(t) && splitPosts(t).length > 1;
}

// A curly or modifier apostrophe (U+2019, U+02BC), as phones and word processors type them, but only
// between a letter or digit and a letter ("didn{U+2019}t", "90{U+2019}s"). Quote marks
// around a word ({U+2018}best{U+2019}) are not apostrophes and stay as they are; U+2018 is never one.
// Built from code points so the source holds no look-alike characters; no lookbehind.
const TYPOGRAPHIC_APOSTROPHE = new RegExp(`([A-Za-z0-9])[${String.fromCodePoint(0x2019, 0x02bc)}](?=[A-Za-z])`, 'g');

/** Turns an in-word typographic apostrophe into ' so "didn{U+2019}t" and "didn't" measure the same. */
export function normalizeApostrophes(text) {
  return String(text || '').replace(TYPOGRAPHIC_APOSTROPHE, "$1'");
}

// Every word-based measure (pronouns, contractions, signature words, word counts) goes through here.
function words(text) {
  return (normalizeApostrophes(text).toLowerCase().match(/[a-z0-9']+/g) || []);
}

function syllables(word) {
  const w = word.replace(/[^a-z]/g, '');
  if (!w) return 0;
  const groups = w.replace(/e$/, '').match(/[aeiouy]+/g);
  return Math.max(1, groups ? groups.length : 1);
}

/** Measures one piece of text. Every value is a rate, so long and short posts compare fairly. */
export function measure(text) {
  const t = String(text || '');
  const sents = sentences(t);
  const w = words(t);
  const wc = Math.max(1, w.length);
  const sc = Math.max(1, sents.length);
  const per100 = (n) => (n / wc) * 100;
  const count = (re) => (t.match(re) || []).length;
  const syl = w.reduce((sum, x) => sum + syllables(x), 0);
  const firstLine = t.split('\n').find((l) => l.trim()) || '';
  return {
    chars: t.length,
    sentenceWords: wc / sc,
    readingEase: 206.835 - 1.015 * (wc / sc) - 84.6 * (syl / wc),
    lineBreaks: per100(count(/\n/g)),
    emoji: per100(count(EMOJI)),
    exclamations: count(/!/g) / sc,
    questions: count(/\?/g) / sc,
    hashtags: count(/#[\w-]+/g),
    firstPersonSingular: per100(w.filter((x) => ['i', "i'm", "i've", 'me', 'my'].includes(x)).length),
    firstPersonPlural: per100(w.filter((x) => ['we', "we're", 'us', 'our'].includes(x)).length),
    secondPerson: per100(w.filter((x) => ['you', "you're", 'your'].includes(x)).length),
    contractions: per100(w.filter((x) => x.includes("'")).length),
    openerQuestion: firstLine.trim().endsWith('?') ? 1 : 0,
  };
}

// How each feature reads to a person, and the smallest gap worth flagging.
const FEATURES = {
  chars: { label: 'length', unit: 'characters', tolerance: 120, weight: 1 },
  sentenceWords: { label: 'sentence length', unit: 'words per sentence', tolerance: 3, weight: 2 },
  readingEase: { label: 'reading ease', unit: 'Flesch score', tolerance: 10, weight: 1.5 },
  lineBreaks: { label: 'line breaks', unit: 'per 100 words', tolerance: 2, weight: 1 },
  emoji: { label: 'emoji', unit: 'per 100 words', tolerance: 0.8, weight: 1.5 },
  exclamations: { label: 'exclamation marks', unit: 'per sentence', tolerance: 0.15, weight: 1.5 },
  questions: { label: 'questions', unit: 'per sentence', tolerance: 0.15, weight: 1 },
  hashtags: { label: 'hashtags', unit: 'per post', tolerance: 1, weight: 1 },
  firstPersonSingular: { label: '"I / my"', unit: 'per 100 words', tolerance: 1.5, weight: 1.5 },
  firstPersonPlural: { label: '"we / our"', unit: 'per 100 words', tolerance: 1.5, weight: 1.5 },
  secondPerson: { label: '"you / your"', unit: 'per 100 words', tolerance: 1.5, weight: 1 },
  contractions: { label: 'contractions', unit: 'per 100 words', tolerance: 1.5, weight: 1 },
};

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const stdev = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };

function signatureWords(samples, limit = 15) {
  const freq = new Map();
  for (const s of samples) for (const w of new Set(words(s))) {
    // Tokens with an apostrophe are skipped: contractions (it's, didn't, we're) are function words,
    // already measured by the contractions feature. A possessive (harbour's) is skipped too; the
    // plain word still counts wherever it appears without the 's.
    if (w.length < 4 || w.includes("'") || STOPWORDS.has(w) || /^\d+$/.test(w)) continue;
    freq.set(w, (freq.get(w) || 0) + 1);
  }
  return [...freq.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([w]) => w);
}

/**
 * Compiles samples (an array of posts, or one block of text) into a voice profile.
 * `avoid` and `prefer` come from the brand's vocabulary fields.
 */
export function compileVoice(samples, { avoid = [], prefer = [], name = '' } = {}) {
  const posts = Array.isArray(samples) ? samples.filter(Boolean) : splitSamples(samples);
  if (posts.length === 0) throw new Error('compileVoice needs at least one sample of 20+ characters.');
  const measured = posts.map(measure);
  const features = {};
  for (const key of Object.keys(FEATURES)) {
    const xs = measured.map((m) => m[key]);
    features[key] = { mean: mean(xs), spread: stdev(xs) };
  }
  return {
    version: VOICE_PROFILE_VERSION,
    name,
    sampleCount: posts.length,
    confidence: posts.length >= CONFIDENCE_THRESHOLDS.high ? 'high' : posts.length >= CONFIDENCE_THRESHOLDS.medium ? 'medium' : 'low',
    features,
    signatureWords: signatureWords(posts),
    prefer: prefer.map((w) => normalizeApostrophes(w).toLowerCase().trim()).filter(Boolean),
    avoid: avoid.map((w) => normalizeApostrophes(w).toLowerCase().trim()).filter(Boolean),
  };
}

const round = (x) => Math.round(x * 10) / 10;

// The traits shown to a person, in display order. Labels and units come from FEATURES.
const DESCRIBED_FEATURES = ['sentenceWords', 'readingEase', 'chars', 'lineBreaks', 'emoji', 'questions', 'firstPersonSingular', 'firstPersonPlural', 'secondPerson', 'contractions', 'hashtags'];

/**
 * Display-ready traits of a profile: `{ key, label, value, unit }`, with each value the feature's
 * mean rounded as scoreVoiceMatch rounds it. Only the profile's own numbers; no judgement.
 */
export function describeProfile(profile) {
  return DESCRIBED_FEATURES
    .filter((key) => profile?.features?.[key])
    .map((key) => ({ key, label: FEATURES[key].label, value: round(profile.features[key].mean), unit: FEATURES[key].unit }));
}

/** Scores a draft 0-100 against a profile and says, in plain words, what to change. */
export function scoreVoiceMatch(draft, profile) {
  const m = measure(draft);
  let total = 0;
  let weightSum = 0;
  const gaps = [];
  for (const [key, def] of Object.entries(FEATURES)) {
    const { mean: target, spread } = profile.features[key];
    const scale = Math.max(spread, def.tolerance);
    const distance = Math.abs(m[key] - target) / scale;
    const similarity = Math.exp(-0.5 * distance * distance);
    total += similarity * def.weight;
    weightSum += def.weight;
    if (distance > 1) {
      gaps.push({ key, distance, direction: m[key] > target ? 'more' : 'fewer', draft: round(m[key]), yours: round(target), unit: def.unit, label: def.label });
    }
  }
  let score = (total / weightSum) * 100;

  const lower = normalizeApostrophes(draft).toLowerCase();
  const avoidHits = profile.avoid.filter((w) => lower.includes(w));
  score -= avoidHits.length * 8;
  const draftWords = new Set(words(draft));
  const signatureHits = profile.signatureWords.filter((w) => draftWords.has(w));

  gaps.sort((a, b) => b.distance - a.distance);
  const notes = gaps.slice(0, 3).map((g) => (
    g.key === 'readingEase'
      ? `Reads ${g.draft > g.yours ? 'simpler' : 'denser'} than you usually write (${g.draft} vs ${g.yours} ${g.unit}).`
      : g.key === 'sentenceWords'
        ? `Sentences run ${g.direction === 'more' ? 'longer' : 'shorter'} than yours (${g.draft} vs ${g.yours} ${g.unit}).`
        : g.key === 'chars'
          ? `Runs ${g.direction === 'more' ? 'longer' : 'shorter'} than your posts (${g.draft} vs ${g.yours} ${g.unit}).`
          : `Uses ${g.direction} ${g.label} than you (${g.draft} vs ${g.yours} ${g.unit}).`
  ));
  if (avoidHits.length) notes.unshift(`Contains words you avoid: ${avoidHits.join(', ')}.`);

  const final = Math.max(0, Math.min(100, Math.round(score)));
  return {
    score: final,
    label: final >= 80 ? 'sounds-like-you' : final >= 60 ? 'close' : 'off-voice',
    notes,
    revisionHints: gaps.slice(0, 3).map((g) => `${g.direction === 'more' ? 'Reduce' : 'Increase'} ${g.label} toward ${g.yours} ${g.unit}.`),
    avoidHits,
    signatureHits,
    profileVersion: profile.version,
    confidence: profile.confidence,
  };
}
