import assert from 'node:assert/strict';
import { test, vi, beforeEach } from 'vitest';

// A stand-in provider registry: no real model calls. Each call returns a numbered draft and records its arguments.
const state = { calls: [] };

vi.mock('../src/services/providers/providerRegistry.js', () => {
  const provider = {
    name: 'cloud',
    enabled: true,
    model: 'cloud-model',
    metadata: { local: false, models: [{ id: 'cloud-model', providerModel: 'cloud-model' }] },
    generate: vi.fn(async (args) => {
      state.calls.push(args);
      const content = `Draft number ${state.calls.length}.`;
      return { text: JSON.stringify({ content, hashtags: [], strategy: { framework: 'PAS' } }), provider: 'cloud', model: args.model, latencyMs: 10, finishReason: 'stop', usage: {} };
    }),
  };
  return {
    getProvider: (name) => (name === 'cloud' ? provider : null),
    getProviderChain: () => ['cloud'],
    resolveModelSelection: () => ({ provider, model: { id: 'test', provider: 'cloud', providerModel: 'cloud-model' } }),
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
const { generatePost } = await import('../src/controllers/generation.controller.js');
const { validateGenerationRequest } = await import('../src/validation/generation.schema.js');

let userCounter = 0;
let user;
beforeEach(() => { state.calls = []; userCounter += 1; user = { uid: `fresh-${userCounter}` }; });

async function run(extra = {}) {
  const { value, error } = validateGenerationRequest({ prompt: 'Announce the new Colombian single-origin', platform: 'linkedin', contentType: 'single', ...extra });
  if (error) throw error;
  const data = await generateContent({ request: value, user, requestId: 'req' });
  return data.variants[0];
}

test('two identical requests call the provider once; the second is cached', async () => {
  const first = await run();
  const second = await run();
  assert.equal(state.calls.length, 1);
  assert.equal(second.cached, true);
  assert.equal(second.content, first.content);
  assert.equal('seed' in state.calls[0], false);
});

test('fresh skips the cache read, sends a numeric seed, and writes the new draft for later plain requests', async () => {
  const first = await run();
  const regenerated = await run({ fresh: true });
  assert.equal(state.calls.length, 2);
  assert.equal(regenerated.cached, false);
  assert.notEqual(regenerated.content, first.content);
  assert.equal(typeof state.calls[1].seed, 'number');
  assert.ok(Number.isInteger(state.calls[1].seed));

  const after = await run();
  assert.equal(after.content, regenerated.content);
  assert.equal(after.cached, true);
  // Served from the cache: no provider call, so none with a seed.
  assert.equal(state.calls.length, 2);
  assert.ok(state.calls.slice(2).every((call) => !('seed' in call)));
});

test('a plain request that misses the cache sends no seed', async () => {
  await run({ prompt: 'A different brief about the Wednesday roast' });
  assert.equal(state.calls.length, 1);
  assert.equal('seed' in state.calls[0], false);
});

test('the schema accepts fresh: true, defaults it to false and rejects non-booleans', async () => {
  const base = { prompt: 'Announce the new Colombian single-origin' };
  assert.equal(validateGenerationRequest({ ...base, fresh: true }).error, undefined);
  assert.equal(validateGenerationRequest({ ...base, fresh: true }).value.fresh, true);
  assert.equal(validateGenerationRequest(base).value.fresh, false);
  assert.ok(validateGenerationRequest({ ...base, fresh: 'yes' }).error);
});

test('the endpoint answers fresh: "yes" with validation_error', async () => {
  let error;
  const res = { json() { return res; } };
  await generatePost({ body: { prompt: 'Announce the new Colombian single-origin', fresh: 'yes' }, user, requestId: 'req' }, res, (err) => { error = err; });
  assert.equal(error?.code, 'validation_error');
  assert.equal(state.calls.length, 0);
});
