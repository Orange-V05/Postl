import assert from 'node:assert/strict';
import { test, vi, beforeEach } from 'vitest';

// A stand-in provider registry: no real model calls. Each test sets how the fake providers answer.
const state = { prompts: [], failWhen: null, local: false };

function fakeProvider(name, local) {
  return {
    name,
    enabled: true,
    model: `${name}-model`,
    metadata: { local, models: [{ id: `${name}-model`, providerModel: `${name}-model` }] },
    generate: vi.fn(async ({ prompt, model }) => {
      state.prompts.push(prompt);
      if (state.failWhen && prompt.includes(state.failWhen)) {
        const { ProviderError } = await import('../src/services/providers/provider.interface.js');
        throw new ProviderError('provider_rate_limited', 'Free tier is busy.', false, { provider: name });
      }
      const content = `A draft written by ${name} for ${prompt.match(/Variant strategy: ([^.]+)/)?.[1] || 'unknown'}.`;
      return { text: JSON.stringify({ content, hashtags: ['tag'], strategy: { framework: 'PAS' } }), provider: name, model, latencyMs: 10, finishReason: 'stop', usage: {} };
    }),
  };
}

vi.mock('../src/services/providers/providerRegistry.js', () => {
  const providers = { cloud: fakeProvider('cloud', false), localbox: fakeProvider('localbox', true) };
  const pick = () => (state.local ? 'localbox' : 'cloud');
  return {
    getProvider: (name) => providers[name] || null,
    getProviderChain: () => [pick()],
    resolveModelSelection: () => {
      const provider = providers[pick()];
      return { provider, model: { id: 'test', provider: provider.name, providerModel: provider.model } };
    },
  };
});

vi.mock('../src/services/quota/quota.service.js', () => ({
  assertUserQuota: vi.fn(async () => ({ reserved: true })),
  releaseUserQuota: vi.fn(async () => {}),
}));
vi.mock('../src/services/context/generationContext.service.js', () => ({
  loadGenerationContext: vi.fn(async () => ({})),
}));

const { generateContent } = await import('../src/services/generation/generation.service.js');
const { validateGenerationRequest } = await import('../src/validation/generation.schema.js');
const { generatePost } = await import('../src/controllers/generation.controller.js');

async function callController(body) {
  let json; let error;
  const res = { json(payload) { json = payload; return res; } };
  await generatePost({ body, user: { uid: `controller-${uidCounter += 1}` }, requestId: 'req' }, res, (err) => { error = err; });
  return { json, error };
}

let uidCounter = 0;
async function run(extra = {}) {
  // A fresh user per call keeps the in-memory response cache out of the way.
  uidCounter += 1;
  const { value, error } = validateGenerationRequest({ prompt: 'Announce the new Colombian single-origin', platform: 'linkedin', contentType: 'single', ...extra });
  if (error) throw error;
  return generateContent({ request: value, user: { uid: `strategies-${uidCounter}` }, requestId: 'req' });
}

beforeEach(() => { state.prompts = []; state.failWhen = null; state.local = false; });

test('explicit strategies replace the default slice and never ask for Authority again', async () => {
  const data = await run({ variants: 2, strategies: ['story', 'conversion'] });
  assert.deepEqual(data.variants.map((v) => v.strategyId), ['story', 'conversion']);
  assert.equal(state.prompts.length, 2);
  assert.ok(state.prompts.every((prompt) => !prompt.includes('Authority / Educational')));
  assert.deepEqual(data.failedVariants, []);
});

test('without strategies, variants: 1 still produces one authority variant', async () => {
  const data = await run({ variants: 1 });
  assert.equal(data.variants.length, 1);
  assert.equal(data.variants[0].strategyId, 'authority');
  assert.equal(data.variants[0].label, 'Authority / Educational');
  assert.deepEqual(data.failedVariants, []);
});

test('a variant rejected as busy is reported in failedVariants', async () => {
  state.failWhen = 'Personal Story / Emotional';
  const data = await run({ variants: 3 });
  assert.equal(data.variants.length, 2);
  assert.deepEqual(data.variants.map((v) => v.strategyId), ['authority', 'conversion']);
  assert.deepEqual(data.failedVariants, [{ strategyId: 'story', label: 'Personal Story / Emotional', code: 'ai_busy' }]);
});

test('when every variant fails, the error is thrown as before', async () => {
  state.failWhen = 'Variant strategy';
  await assert.rejects(() => run({ variants: 1 }), (err) => err.code === 'ai_busy');
});

test('provider.local follows the provider metadata', async () => {
  const cloud = await run({ variants: 1 });
  assert.equal(cloud.variants[0].provider.local, false);
  state.local = true;
  const local = await run({ variants: 1 });
  assert.equal(local.variants[0].provider.local, true);
});

test('the schema accepts known unique strategies and rejects unknown or repeated ones', () => {
  const base = { prompt: 'Announce the new Colombian single-origin' };
  assert.equal(validateGenerationRequest(base).error, undefined);
  assert.equal(validateGenerationRequest(base).value.strategies, undefined);
  assert.equal(validateGenerationRequest({ ...base, strategies: ['story', 'conversion'] }).error, undefined);
  assert.ok(validateGenerationRequest({ ...base, strategies: ['viral'] }).error);
  assert.ok(validateGenerationRequest({ ...base, strategies: ['story', 'story'] }).error);
  assert.ok(validateGenerationRequest({ ...base, strategies: [] }).error);
});

test('the endpoint answers bad strategies with validation_error and serves a body without them', async () => {
  const base = { prompt: 'Announce the new Colombian single-origin', platform: 'linkedin', contentType: 'single' };
  for (const strategies of [['viral'], ['story', 'story']]) {
    const { error } = await callController({ ...base, strategies });
    assert.equal(error?.code, 'validation_error');
  }
  const { json, error } = await callController(base);
  assert.equal(error, undefined);
  assert.equal(json.data.variants[0].strategyId, 'authority');
  assert.deepEqual(json.data.failedVariants, []);
});
