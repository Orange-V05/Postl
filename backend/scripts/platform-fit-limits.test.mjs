// Character limits and Platform Fit (spec 003). Pure functions, no providers, no model calls.
// Runs under vitest (`npm run test:unit` at the repo root) and as a plain script:
//   node backend/scripts/platform-fit-limits.test.mjs
import assert from 'node:assert/strict';
import { charLimitFor, PLATFORMS } from '../src/services/generation/contentDefinitions.js';
import { scorePlatformFit } from '../src/services/generation/strategy.service.js';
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

if (!process.env.VITEST) {
  for (const [name, fn] of plain) {
    await fn();
    console.log(`ok - ${name}`);
  }
  console.log('all assertions passed');
}
