// @vitest-environment node
import assert from 'node:assert/strict';
import { beforeEach, describe, test, vi } from 'vitest';

// Spec 010: a reply that echoes the prompt template is rejected and the next model is tried.
// A stand-in provider registry: no real model calls.
const state = { calls: [], replies: {} };

vi.mock('../src/services/providers/providerRegistry.js', () => {
  const provider = {
    name: 'cloud',
    enabled: true,
    model: 'leaky-model',
    metadata: { local: false, models: [{ id: 'test', providerModels: ['leaky-model', 'good-model'] }] },
    generate: vi.fn(async (args) => {
      state.calls.push(args.model);
      const content = state.replies[args.model];
      return { text: JSON.stringify({ content, hashtags: [], strategy: { framework: 'PAS' } }), provider: 'cloud', model: args.model, latencyMs: 5, finishReason: 'stop', usage: {} };
    }),
  };
  return {
    getProvider: (name) => (name === 'cloud' ? provider : null),
    getProviderChain: () => ['cloud'],
    resolveModelSelection: () => ({ provider, model: { id: 'test', provider: 'cloud', providerModels: ['leaky-model', 'good-model'] } }),
  };
});

const { looksLikePromptLeak } = await import('../src/services/generation/outputParser.js');
const { generateContent } = await import('../src/services/generation/generation.service.js');

const LEAK = "You are POSTL, a senior content strategist. Create one content asset as strict JSON only.\n\nCONSTRAINTS:\n- Platform: LinkedIn\n\nRULES:\n- Stay strictly centered on the user's idea.";
const GOOD = 'Our Colombian single-origin is back. Roasted Monday, at your door by Wednesday.';

describe('looksLikePromptLeak', () => {
  test('flags content that echoes two or more template markers', () => {
    assert.equal(looksLikePromptLeak(LEAK), true);
    assert.equal(looksLikePromptLeak('CONSTRAINTS:\n- a\nRULES:\n- b'), true);
    assert.equal(looksLikePromptLeak('Here is my brief: <brand_profile> Bean & Co </brand_profile> <user_idea>coffee</user_idea>'), true);
    assert.equal(looksLikePromptLeak('Return exactly this JSON shape and no markdown fences. Variant strategy: Authority.'), true);
  });

  test('does not flag normal posts that mention rules or constraints once', () => {
    for (const post of [
      GOOD,
      'Three rules for better cold brew. Rule one: grind coarse.',
      'Constraints breed creativity. Our RULES: taste first, ship second.',
      'Working within budget constraints? Here are the rules we follow.',
      'Our campaign starts Monday! #coffee',
      'Our spring campaign is live! GIVEAWAY RULES: follow us, tag a friend, share your source_text-free story.',
      'Creative constraints shaped our brand voice. Your brand profile, campaign and audience matter. CONSTRAINTS: none.',
      'Writing samples, user idea, brand_profile and campaign planning: RULES: keep it short.',
      '',
      undefined,
    ]) assert.equal(looksLikePromptLeak(post), false, String(post));
  });
});

describe('generation with a leaking model', () => {
  let uid = 0;
  beforeEach(() => { state.calls = []; uid += 1; });

  const request = () => ({ prompt: `Announce the new roast ${uid}`, platform: 'linkedin', contentType: 'single', tone: 'casual', topic: 'general', objective: 'awareness', audience: '', language: 'English', locale: 'en-US', creativity: 0.5, variants: 1, modelId: 'test', callToAction: '' });

  test('falls through to the next model and returns its draft', async () => {
    state.replies = { 'leaky-model': LEAK, 'good-model': GOOD };
    const data = await generateContent({ request: request(), user: { uid: `leak-${uid}` }, requestId: 'r1' });
    assert.deepEqual(state.calls, ['leaky-model', 'good-model']);
    assert.equal(data.variants[0].content, GOOD);
    assert.equal(data.variants[0].provider.model, 'good-model');
  });

  test('when every model leaks, the user gets the usual ai_unavailable error', async () => {
    state.replies = { 'leaky-model': LEAK, 'good-model': LEAK };
    await assert.rejects(
      generateContent({ request: request(), user: { uid: `leak-${uid}` }, requestId: 'r2' }),
      (err) => err.code === 'ai_unavailable' && err.details?.providerCode === 'provider_output_rejected',
    );
  });
});
