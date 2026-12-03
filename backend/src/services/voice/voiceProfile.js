// Voice engine prototype: turns writing samples into a measurable voice profile,
// then scores any draft against it and explains the biggest differences.
// Deterministic, no model calls, so it is free to run on every draft.

const STOPWORDS = new Set(('a an and are as at be but by for from has have i if in into is it its me my of on or our so that the their them then there these they this to was we were what when which who will with you your not no do does did just can could would should about more than also how all any been being up out over very').split(' '));
const EMOJI = /\p{Extended_Pictographic}/gu;

export const VOICE_PROFILE_VERSION = 'voice-v0';

/** Split a block of pasted samples into separate posts (blank line, --- or ### between posts). */
export function splitSamples(text) {
  return String(text || '')
    .split(/\n\s*(?:-{3,}|#{3,})\s*\n|\n{2,}(?=\S)/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20);
}

function sentences(text) {
  return text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => /\w/.test(s));
}

function words(text) {
  return (text.toLowerCase().match(/[a-z0-9']+/g) || []);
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
    if (w.length < 4 || STOPWORDS.has(w) || /^\d+$/.test(w)) continue;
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
    confidence: posts.length >= 8 ? 'high' : posts.length >= 3 ? 'medium' : 'low',
    features,
    signatureWords: signatureWords(posts),
    prefer: prefer.map((w) => w.toLowerCase().trim()).filter(Boolean),
    avoid: avoid.map((w) => w.toLowerCase().trim()).filter(Boolean),
  };
}

const round = (x) => Math.round(x * 10) / 10;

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

  const lower = String(draft).toLowerCase();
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
  if (avoidHits.length) notes.unshift(`Contains words your brand avoids: ${avoidHits.join(', ')}.`);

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
