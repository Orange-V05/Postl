import assert from 'node:assert/strict';
import { test, vi, beforeEach } from 'vitest';

// Stand-ins for the provider call, quota and Firestore so only the controller's own logic runs.
const draft = () => ({
  requestId: 'req',
  variants: [{ id: 'v1', content: 'Our Colombian lot roasted on Monday. It ships Wednesday. One farm, one honest price.' }],
  briefAnalysis: { score: 50 },
  benchmarkTiming: { recommendation: 'generic', source: 'benchmark' },
});
const state = { context: {}, lastRequest: null };

vi.mock('../src/services/generation/generation.service.js', () => ({
  generateContent: vi.fn(async ({ request }) => { state.lastRequest = request; return draft(); }),
}));
vi.mock('../src/services/quota/quota.service.js', () => ({
  assertUserQuota: vi.fn(async () => ({ reserved: true })),
  releaseUserQuota: vi.fn(async () => {}),
}));
vi.mock('../src/services/context/generationContext.service.js', () => ({
  loadGenerationContext: vi.fn(async () => state.context),
}));

const { generatePost } = await import('../src/controllers/generation.controller.js');
const { buildVoiceProfile } = await import('../src/services/voice/brandVoice.service.js');

const body = { prompt: 'Announce the new Colombian single-origin', platform: 'linkedin', contentType: 'single', topic: 'general', tone: 'professional', modelId: 'free-cloud' };

async function run(extra = {}) {
  let json; let error;
  const res = { json(payload) { json = payload; return res; } };
  await generatePost({ body: { ...body, ...extra }, user: { uid: 'u1' }, requestId: 'req' }, res, (err) => { error = err; });
  if (error) throw error;
  return json;
}

beforeEach(() => { state.context = {}; state.lastRequest = null; });

test('a post without a brand returns exactly what generation produced', async () => {
  const json = await run();
  assert.deepEqual(json, { data: draft(), error: null });
  assert.equal('voiceMatch' in json.data.variants[0], false);
});

test('a post with a brand gets a Voice Match score, notes and what it measures', async () => {
  const brand = {
    brandName: 'Harbour Coffee',
    vocabularyAvoid: 'artisanal, synergy',
    sampleContent: 'We roasted on Monday. It ships Tuesday. You drink it by Friday.\n\nNo blends hiding cheap beans. Just one farm, one roast date, one honest price.\n\nGrind right before you brew. It makes more difference than any gadget.',
  };
  state.context = { brand: { brandName: brand.brandName }, voiceProfile: buildVoiceProfile(brand) };
  const json = await run({ brandProfileId: 'b1' });
  const match = json.data.variants[0].voiceMatch;
  assert.ok(Number.isInteger(match.score) && match.score >= 0 && match.score <= 100);
  assert.ok(['sounds-like-you', 'close', 'off-voice'].includes(match.label));
  assert.ok(Array.isArray(match.notes));
  assert.match(match.measures, /does not predict reach or engagement/);
  // The profile is for scoring only and must never reach the prompt.
  assert.equal('voiceProfile' in state.lastRequest, false);
});

// Spec 018: posts with paragraphs, separated by ---, are three samples (medium), not six.
test('a voice whose posts have paragraphs still gets Voice Match, from three samples', async () => {
  const brand = {
    brandName: 'Harbour Coffee',
    sampleContent: [
      'We roasted on Monday. It ships Tuesday.\n\nYou drink it by Friday, while it is still fresh.',
      'No blends hiding cheap beans.\n\nJust one farm, one roast date, one honest price.',
      'Grind right before you brew.\n\nIt makes more difference than any gadget.',
    ].join('\n---\n'),
  };
  const voiceProfile = buildVoiceProfile(brand);
  assert.equal(voiceProfile.sampleCount, 3);
  state.context = { brand: { brandName: brand.brandName }, voiceProfile };
  const json = await run({ brandProfileId: 'b1' });
  const match = json.data.variants[0].voiceMatch;
  assert.ok(Number.isInteger(match.score) && match.score >= 0 && match.score <= 100);
  assert.equal(match.confidence, 'medium');
  assert.equal(match.profileVersion, 'voice-v1');
  assert.equal('voiceProfile' in state.lastRequest, false);
});

test('a brand without writing samples generates normally with no score', async () => {
  state.context = { brand: { brandName: 'No Samples Co' }, voiceProfile: null };
  const json = await run({ brandProfileId: 'b1' });
  assert.deepEqual(json, { data: draft(), error: null });
});

test('a broken stored profile never fails the generation', async () => {
  state.context = { brand: { brandName: 'Broken' }, voiceProfile: { version: 'voice-v0', features: {}, avoid: [], signatureWords: [] } };
  const json = await run({ brandProfileId: 'b1' });
  assert.deepEqual(json, { data: draft(), error: null });
});
