import assert from 'node:assert/strict';
import { test } from 'vitest';
import { attachVoiceMatch, buildVoiceProfile, resolveVoiceProfile, splitVocabulary, voiceSourceHash, VOICE_MATCH_MEASURES } from '../src/services/voice/brandVoice.service.js';
import { compileBrandVoice } from '../src/controllers/brandVoice.controller.js';
import { loadGenerationContext } from '../src/services/context/generationContext.service.js';

const brand = {
  userId: 'u1',
  brandName: 'Harbour Coffee',
  vocabularyUse: 'fresh, honest; roast date\nfarm',
  vocabularyAvoid: 'artisanal, game-changer, synergy',
  sampleContent: [
    'We roasted on Monday. It ships Tuesday. You drink it by Friday.',
    'Our Ethiopian lot costs us $4.10 a pound at the farm gate. We print that on the bag.',
    'No blends hiding cheap beans. Just one farm, one roast date, one honest price.',
    'Grind right before you brew. It makes more difference than any gadget.',
  ].join('\n\n'),
};

test('splitVocabulary accepts commas, semicolons and new lines', () => {
  assert.deepEqual(splitVocabulary(brand.vocabularyUse), ['fresh', 'honest', 'roast date', 'farm']);
  assert.deepEqual(splitVocabulary(''), []);
});

test('buildVoiceProfile compiles samples and returns null without them', () => {
  const profile = buildVoiceProfile(brand);
  assert.equal(profile.sampleCount, 4);
  assert.equal(profile.confidence, 'medium');
  assert.deepEqual(profile.avoid, ['artisanal', 'game-changer', 'synergy']);
  assert.equal(profile.sourceHash, voiceSourceHash(brand));
  assert.equal(buildVoiceProfile({ ...brand, sampleContent: '' }), null);
  assert.equal(buildVoiceProfile({ ...brand, sampleContent: 'too short' }), null);
});

test('resolveVoiceProfile reuses a fresh stored profile and recompiles a stale one', () => {
  const stored = { ...buildVoiceProfile(brand), marker: 'stored' };
  assert.equal(resolveVoiceProfile({ ...brand, voiceProfile: stored }).marker, 'stored');
  const edited = { ...brand, sampleContent: `${brand.sampleContent}\n\nWe changed our roast schedule to twice a week this month.`, voiceProfile: stored };
  const fresh = resolveVoiceProfile(edited);
  assert.equal(fresh.marker, undefined);
  assert.equal(fresh.sampleCount, 5);
});

// Spec 018: profiles stored before the split fix (voice-v0) are rebuilt on next use.
test('resolveVoiceProfile recompiles a stored voice-v0 profile instead of returning it', () => {
  const current = buildVoiceProfile(brand);
  assert.equal(current.version, 'voice-v1');
  // Same samples and even the current hash: the version alone must force a recompile.
  const stored = { ...current, version: 'voice-v0', marker: 'stored' };
  const resolved = resolveVoiceProfile({ ...brand, voiceProfile: stored });
  assert.equal(resolved.marker, undefined);
  assert.equal(resolved.version, 'voice-v1');
  assert.deepEqual(resolved, current);
});

const paragraphBrand = {
  ...brand,
  sampleContent: [
    'We roasted on Monday. It ships Tuesday.\n\nYou drink it by Friday, while it is still fresh.',
    'Our Ethiopian lot costs us $4.10 a pound at the farm gate.\n\nWe print that on the bag.',
    'No blends hiding cheap beans.\n\nJust one farm, one roast date, one honest price.',
  ].join('\n---\n'),
};

test('buildVoiceProfile counts posts with paragraphs once when --- separates them', () => {
  const profile = buildVoiceProfile(paragraphBrand);
  assert.equal(profile.sampleCount, 3);
  assert.equal(profile.confidence, 'medium');
});

test('attachVoiceMatch leaves unbranded results untouched', () => {
  const data = { requestId: 'r', variants: [{ id: 'v1', content: 'Hello there, this is a draft.' }] };
  assert.equal(attachVoiceMatch(data, null), data);
  assert.deepEqual(attachVoiceMatch(data, null), { requestId: 'r', variants: [{ id: 'v1', content: 'Hello there, this is a draft.' }] });
});

test('attachVoiceMatch scores each variant without mutating the input', () => {
  const profile = buildVoiceProfile(brand);
  const data = { requestId: 'r', variants: [
    { id: 'in', content: 'Our Colombian lot roasted on Monday. It ships Wednesday. One farm, one honest price.' },
    { id: 'off', content: 'In today\'s fast-paced landscape, our artisanal synergy is a game-changer for every coffee lover worldwide!!! 🚀🚀 #coffee #viral #trending' },
  ] };
  const out = attachVoiceMatch(data, profile);
  assert.equal(data.variants[0].voiceMatch, undefined);
  const [inVoice, offVoice] = out.variants;
  assert.ok(inVoice.voiceMatch.score > offVoice.voiceMatch.score + 20, `${inVoice.voiceMatch.score} vs ${offVoice.voiceMatch.score}`);
  assert.deepEqual(offVoice.voiceMatch.avoidHits, ['artisanal', 'game-changer', 'synergy']);
  assert.equal(inVoice.voiceMatch.measures, VOICE_MATCH_MEASURES);
  assert.match(VOICE_MATCH_MEASURES, /does not predict reach or engagement/);
});

function fakeFirestore(docs) {
  const updates = [];
  return {
    updates,
    collection(name) {
      return {
        doc(id) {
          return {
            async get() { const data = docs[`${name}/${id}`]; return { exists: data !== undefined, data: () => data }; },
            async update(patch) { updates.push({ path: `${name}/${id}`, patch }); },
          };
        },
      };
    },
  };
}

async function call(firestore, { brandId = 'b1', uid = 'u1' } = {}) {
  let body; let error;
  const res = { json(payload) { body = payload; return res; } };
  await compileBrandVoice({ params: { brandId }, user: { uid }, requestId: 'req' }, res, (err) => { error = err; }, { firestore });
  return { body, error };
}

test('POST /brands/:id/voice-profile stores the compiled profile for the owner', async () => {
  const firestore = fakeFirestore({ 'brands/b1': brand });
  const { body, error } = await call(firestore);
  assert.equal(error, undefined);
  assert.equal(body.data.voiceProfile.sampleCount, 4);
  assert.equal(body.data.reason, null);
  assert.equal(firestore.updates.length, 1);
  assert.equal(firestore.updates[0].patch.voiceProfile.sourceHash, voiceSourceHash(brand));
});

test('POST /brands/:id/voice-profile uses the --- split and replaces a stored voice-v0 profile', async () => {
  const old = { ...buildVoiceProfile(paragraphBrand), version: 'voice-v0', sampleCount: 6, confidence: 'medium' };
  const firestore = fakeFirestore({ 'brands/b1': { ...paragraphBrand, voiceProfile: old } });
  const { body, error } = await call(firestore);
  assert.equal(error, undefined);
  assert.equal(body.data.voiceProfile.sampleCount, 3);
  assert.equal(body.data.voiceProfile.confidence, 'medium');
  assert.equal(body.data.voiceProfile.version, 'voice-v1');
  assert.equal(firestore.updates[0].patch.voiceProfile.version, 'voice-v1');
  assert.equal(firestore.updates[0].patch.voiceProfile.sampleCount, 3);
});

test('POST /brands/:id/voice-profile clears the profile when there are no samples', async () => {
  const firestore = fakeFirestore({ 'brands/b1': { ...brand, sampleContent: '' } });
  const { body } = await call(firestore);
  assert.equal(body.data.voiceProfile, null);
  assert.equal(body.data.reason, 'no_samples');
  assert.equal(firestore.updates[0].patch.voiceProfile, null);
});

test('POST /brands/:id/voice-profile hides other users\' brands and rejects bad ids', async () => {
  const firestore = fakeFirestore({ 'brands/b1': brand });
  const other = await call(firestore, { uid: 'someone-else' });
  assert.equal(other.error.code, 'brand_not_found');
  assert.equal(other.error.status, 404);
  const bad = await call(firestore, { brandId: '../users/u1' });
  assert.equal(bad.error.code, 'validation_error');
  assert.equal(firestore.updates.length, 0);
});

// Spec 021: users see brands as "Your Voice", so messages that can reach the Studio never say "brand".
// The error codes (brand_not_found, context_unavailable) stay as they are.
test('voice error messages users can see never say "brand"', async () => {
  const failing = { collection: () => ({ doc: () => ({ async get() { throw Object.assign(new Error('down'), { code: 'unavailable' }); } }) }) };
  const errors = [
    (await call(fakeFirestore({ 'brands/b1': brand }), { uid: 'someone-else' })).error,
    (await call(failing)).error,
    (await call(null)).error,
  ];
  for (const args of [
    { firestore: fakeFirestore({}), brandProfileId: 'b1' },
    { firestore: failing, brandProfileId: 'b1' },
    { firestore: null, brandProfileId: 'b1' },
  ]) {
    errors.push(await loadGenerationContext({ uid: 'u1', requestId: 'req', ...args }).then(() => null, (err) => err));
  }
  assert.deepEqual(errors.map((e) => e?.code), ['brand_not_found', 'context_unavailable', 'context_unavailable', 'brand_not_found', 'context_unavailable', 'context_unavailable']);
  assert.equal(errors[0].message, 'That voice was not found. Pick another one or clear the selection.');
  assert.equal(errors[1].message, 'Your voice could not be loaded. Please try again.');
  for (const err of errors) assert.doesNotMatch(err.message, /brand/i);
});
