// @vitest-environment node
import assert from 'node:assert/strict';
import { afterAll, beforeAll, describe, test, vi } from 'vitest';
import express from 'express';

// Spec 010: per-user burst limits on AI routes, keyed by the verified uid, before quota is reserved.
// authenticate is replaced by a stand-in that "verifies" the uid from a test header; no Firebase calls.
const spies = { quota: 0, context: 0, voice: 0 };

vi.mock('../src/middleware/authenticate.js', () => ({
  authenticate: (req, _res, next) => { req.user = { uid: req.get('x-test-uid') }; next(); },
}));
vi.mock('../src/services/quota/quota.service.js', () => ({
  assertUserQuota: vi.fn(async () => { spies.quota += 1; return { reserved: true }; }),
  releaseUserQuota: vi.fn(async () => {}),
}));
vi.mock('../src/services/context/generationContext.service.js', () => ({
  loadGenerationContext: vi.fn(async () => { spies.context += 1; return {}; }),
}));
vi.mock('../src/services/generation/generation.service.js', () => ({
  generateContent: vi.fn(async () => ({ variants: [{ content: 'A draft.' }], failedVariants: [] })),
}));
vi.mock('../src/controllers/brandVoice.controller.js', () => ({
  compileBrandVoice: (_req, res) => { spies.voice += 1; res.json({ data: { ok: true }, error: null }); },
}));

const { env } = await import('../src/config/env.js');
const { USER_RATE_LIMIT_MESSAGE } = await import('../src/middleware/rateLimit.js');
const { errorHandler } = await import('../src/middleware/errorHandler.js');
const generationRoutes = (await import('../src/routes/generation.routes.js')).default;
const repurposeRoutes = (await import('../src/routes/repurpose.routes.js')).default;
const brandVoiceRoutes = (await import('../src/routes/brandVoice.routes.js')).default;

let server;
let base;
beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.requestId = 'req-test'; next(); });
  app.use('/api', generationRoutes, repurposeRoutes, brandVoiceRoutes);
  app.use(errorHandler);
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

const post = (path, uid, body) => fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-uid': uid }, body: JSON.stringify(body) });
const generate = (uid) => post('/generate-post', uid, { prompt: 'Announce the new roast', platform: 'linkedin', contentType: 'single' });
const repurpose = (uid) => post('/repurpose', uid, { sourceText: 'Our roastery now ships single-origin beans every Wednesday.', outputs: ['linkedin-single'] });
const voice = (uid) => post('/brands/brand-1/voice-profile', uid, {});

describe('per-user AI rate limit', () => {
  test('defaults: 6 AI requests and 20 voice profiles per minute', () => {
    assert.equal(env.AI_USER_RATE_WINDOW_MS, 60000);
    assert.equal(env.AI_USER_RATE_MAX, 6);
    assert.equal(env.VOICE_PROFILE_RATE_MAX, 20);
  });

  test('the 7th /generate-post from one uid gets 429 rate_limited with Retry-After, and reserves no quota', async () => {
    const quotaBefore = spies.quota;
    const contextBefore = spies.context;
    for (let i = 0; i < 6; i += 1) assert.equal((await generate('alice')).status, 200, `request ${i + 1}`);
    assert.equal(spies.quota - quotaBefore, 6);

    const limited = await generate('alice');
    assert.equal(limited.status, 429);
    const retryAfter = Number(limited.headers.get('retry-after'));
    assert.ok(retryAfter > 0 && retryAfter <= 60, `Retry-After ${limited.headers.get('retry-after')}`);
    const body = await limited.json();
    assert.deepEqual(body, { data: null, error: { code: 'rate_limited', message: USER_RATE_LIMIT_MESSAGE, requestId: 'req-test', retryable: true } });
    assert.equal(spies.quota - quotaBefore, 6, 'assertUserQuota is not called for the limited request');
    assert.equal(spies.context - contextBefore, 6, 'no Firestore context is loaded for the limited request');
  });

  test('a different uid is not affected', async () => {
    for (let i = 0; i < 6; i += 1) await generate('bob');
    assert.equal((await generate('bob')).status, 429);
    assert.equal((await generate('carol')).status, 200);
  });

  test('/repurpose shares the ai bucket with /generate-post', async () => {
    for (let i = 0; i < 3; i += 1) assert.equal((await generate('dave')).status, 200);
    for (let i = 0; i < 3; i += 1) assert.equal((await repurpose('dave')).status, 200);
    const quotaBefore = spies.quota;
    const limited = await repurpose('dave');
    assert.equal(limited.status, 429);
    assert.equal((await limited.json()).error.code, 'rate_limited');
    assert.ok(limited.headers.get('retry-after'));
    assert.equal(spies.quota, quotaBefore);
    assert.equal((await generate('dave')).status, 429);
  });

  test('the voice-profile route has its own bucket: the 21st call is limited, AI requests are not', async () => {
    const voiceBefore = spies.voice;
    for (let i = 0; i < 20; i += 1) assert.equal((await voice('erin')).status, 200, `voice ${i + 1}`);
    const limited = await voice('erin');
    assert.equal(limited.status, 429);
    assert.equal((await limited.json()).error.code, 'rate_limited');
    assert.ok(limited.headers.get('retry-after'));
    assert.equal(spies.voice - voiceBefore, 20);
    assert.equal((await generate('erin')).status, 200);
  });

  test('the key is the verified uid, not a body field', async () => {
    for (let i = 0; i < 6; i += 1) await post('/generate-post', 'frank', { prompt: 'Announce the new roast', uid: `spoof-${i}`, userId: `spoof-${i}` });
    assert.equal((await generate('frank')).status, 429);
  });
});
