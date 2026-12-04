// Character limits and Platform Fit (spec 003). Pure functions, no providers, no model calls.
// Runs under vitest (`npm run test:unit` at the repo root) and as a plain script:
//   node backend/scripts/platform-fit-limits.test.mjs
import assert from 'node:assert/strict';
import { charLimitFor, PLATFORMS, OBJECTIVES } from '../src/services/generation/contentDefinitions.js';
import { scorePlatformFit, OBJECTIVE_SIGNALS } from '../src/services/generation/strategy.service.js';
import { buildGenerationPrompt } from '../src/services/generation/promptBuilder.js';

const plain = [];
const { test } = process.env.VITEST
  ? await import('vitest')
  : { test: (name, fn) => plain.push([name, fn]) };

const request = (platform, contentType, extra = {}) => ({
  prompt: 'Announce the new Colombian single-origin', platform, contentType, tone: 'professional', topic: 'general',
  objective: 'engagement', language: 'English', locale: 'en-US', ...extra,
});
const lengthFactor = (analysis) => analysis.factors.find((f) => f.key === 'length');

test('charLimitFor returns one limit per platform and format, with its kind', () => {
  assert.deepEqual(charLimitFor('tiktok', 'caption'), { max: 4000, kind: 'platform' });
  assert.deepEqual(charLimitFor('tiktok', 'script'), { max: 1000, kind: 'guide' });
  assert.deepEqual(charLimitFor('tiktok', 'hooks'), { max: 300, kind: 'guide' });
  assert.deepEqual(charLimitFor('ad', 'ad'), { max: 500, kind: 'guide' });
  assert.deepEqual(charLimitFor('linkedin', 'single'), { max: 3000, kind: 'platform' });
  assert.deepEqual(charLimitFor('twitter', 'single'), { max: 280, kind: 'platform' });
  assert.deepEqual(charLimitFor('instagram', 'caption'), { max: 2200, kind: 'platform' });
  assert.deepEqual(charLimitFor('email', 'email'), { max: 2000, kind: 'guide' });
  assert.deepEqual(charLimitFor('blog', 'article'), { max: 6000, kind: 'guide' });
});

test('PLATFORMS.maxChars (for /api/models) is each platform\'s default-format limit', () => {
  for (const [id, definition] of Object.entries(PLATFORMS)) {
    assert.equal(definition.maxChars, charLimitFor(id, definition.formats[0]).max, id);
  }
  assert.equal(PLATFORMS.tiktok.maxChars, 1000);
});

test('Platform Fit scores TikTok script length against 1000 and returns the limit it used', () => {
  const short = scorePlatformFit('x'.repeat(900), request('tiktok', 'script'));
  assert.equal(lengthFactor(short).score, 25);
  assert.deepEqual(short.charLimit, charLimitFor('tiktok', 'script'));
  const long = scorePlatformFit('x'.repeat(1100), request('tiktok', 'script'));
  assert.ok(lengthFactor(long).score < 25);
  assert.deepEqual(long.charLimit, { max: 1000, kind: 'guide' });
});

test('every format\'s analysis.charLimit equals charLimitFor', () => {
  for (const [id, definition] of Object.entries(PLATFORMS)) {
    for (const format of definition.formats) {
      assert.deepEqual(scorePlatformFit('A draft.', request(id, format)).charLimit, charLimitFor(id, format), `${id}/${format}`);
    }
  }
});

test('the prompt asks for the same limit', () => {
  const strategy = { label: 'Authority / Educational', instruction: 'Teach clearly.' };
  assert.ok(buildGenerationPrompt(request('tiktok', 'script'), strategy).includes('Platform max characters: 1000'));
  assert.ok(buildGenerationPrompt(request('tiktok', 'caption'), strategy).includes('Platform max characters: 4000'));
  assert.ok(buildGenerationPrompt(request('linkedin', 'single'), strategy).includes('Platform max characters: 3000'));
});

// Spec 017: qa-user saw "98 Strong fit" on an X draft at 334/280.
const strongOtherwise = (length) => {
  const head = 'What would you roast first?\n';
  const tail = '\nShare it below.';
  return head + 'r'.repeat(length - head.length - tail.length) + tail;
};

test('a draft over a platform\'s real limit can never score Strong fit, and says it is over', () => {
  const draft = strongOtherwise(334);
  assert.equal(draft.length, 334);
  const within = scorePlatformFit(strongOtherwise(280), request('twitter', 'single'));
  assert.ok(within.score >= 80, `control: the same draft at 280 is strong (${within.score})`);

  const over = scorePlatformFit(draft, request('twitter', 'single'));
  assert.ok(over.score < 80, `over the X limit scored ${over.score}`);
  assert.notEqual(over.label, 'strong');
  assert.equal(lengthFactor(over).score, 0);
  assert.equal(lengthFactor(over).explanation, '334 characters: 54 over the Twitter / X limit of 280. Shorten it before posting.');

  // One character over is still over.
  assert.ok(scorePlatformFit(strongOtherwise(281), request('twitter', 'single')).score < 80);
});

test('a draft over POSTL\'s suggested length (a guide) keeps the gentle penalty', () => {
  const over = scorePlatformFit(strongOtherwise(1054), request('tiktok', 'script'));
  assert.equal(over.charLimit.kind, 'guide');
  assert.equal(lengthFactor(over).score, 23);
  assert.equal(lengthFactor(over).explanation, '1054 characters; the suggested length for TikTok is 1000.');
  assert.ok(over.score >= 80, `guide overrun stays able to be strong (${over.score})`);
});

const objectiveFactor = (analysis) => analysis.factors.find((f) => f.key === 'objective-fit');

test('the objective factor names the goal in plain words and says what it looked for', () => {
  const found = objectiveFactor(scorePlatformFit('What would you roast first?', request('linkedin', 'single')));
  assert.equal(found.score, 20);
  assert.equal(found.explanation, 'Looked for signs of your goal (engagement: a question, or an invitation to comment, reply, share or save) and found some.');
  const none = objectiveFactor(scorePlatformFit('Fresh roast ships Wednesday.', request('linkedin', 'single')));
  assert.equal(none.score, 10);
  assert.match(none.explanation, /^Looked for signs of your goal \(engagement: .+\) and found none\.$/);
  for (const factor of [found, none]) assert.doesNotMatch(factor.explanation, /could align more clearly/);
  const leads = objectiveFactor(scorePlatformFit('Book a demo.', request('linkedin', 'single', { objective: 'lead-generation' })));
  assert.match(leads.explanation, /\(lead generation: /);
});

test('every objective has a plain-language description, and scoring is unchanged', () => {
  assert.deepEqual(Object.keys(OBJECTIVE_SIGNALS).sort(), [...OBJECTIVES].sort());
  for (const id of OBJECTIVES) {
    assert.ok(OBJECTIVE_SIGNALS[id].description.length > 10, id);
    assert.ok(OBJECTIVE_SIGNALS[id].name, id);
  }
  // An unknown goal still gets full objective points, as before; only the words changed.
  const unknown = objectiveFactor(scorePlatformFit('Anything.', request('linkedin', 'single', { objective: 'lead_gen' })));
  assert.equal(unknown.score, 20);
});

if (!process.env.VITEST) {
  for (const [name, fn] of plain) {
    await fn();
    console.log(`ok - ${name}`);
  }
  console.log('all assertions passed');
}
