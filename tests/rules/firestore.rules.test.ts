/**
 * Firestore security rules: owner-only access, size caps and key whitelists (spec 008).
 *
 * Run with `npm run test:rules`: it starts the Firestore emulator (firebase.rules-test.json,
 * project demo-postl-rules, which can never reach a real project) and runs this file against it.
 *
 * The payloads below copy the exact key sets the client writes today, so a rules change that
 * would break the app fails here first:
 *   posts      GeneratePost.tsx (addDoc postData), RepurposeStudio.tsx (handleSave),
 *              PostHistory.tsx (favorite / status updates, deletes)
 *   brands     BrandVoiceForm.tsx (payload, + createdAt on create), delete
 *   campaigns  CampaignForm.tsx (payload, + createdAt on create), status update, delete
 *   feedback   GeneratePost.tsx handleFeedback (Firestore fallback)
 *   lists      src/lib/ownedDocs.ts and PostHistory.tsx: where('userId', '==', uid)
 *
 * Tests named "gap N" cover the gaps listed in the spec.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';

type Db = firebase.firestore.Firestore;
type Data = Record<string, unknown>;

const PROJECT_ID = 'demo-postl-rules';
const ts = () => firebase.firestore.FieldValue.serverTimestamp();
const chars = (n: number) => 'x'.repeat(n);
const items = (n: number) => Array.from({ length: n }, (_, i) => `item${i}`);

let env: RulesTestEnvironment;
let alice: Db;
let bob: Db;
let anon: Db;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8') },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  alice = env.authenticatedContext('alice').firestore();
  bob = env.authenticatedContext('bob').firestore();
  anon = env.unauthenticatedContext().firestore();
});

/** Writes a document with the rules switched off. */
async function seed(path: string, data: Data) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(path).set(data);
  });
}

// ---------------------------------------------------------------------------
// Payloads, copied key for key from the client code.
// ---------------------------------------------------------------------------

/** GeneratePost.tsx: postData. brandId / campaignId are null without a brand or campaign. */
function generatedPost(overrides: Data = {}): Data {
  return {
    userId: 'alice',
    content: 'A draft about shipping small.',
    imagePrompt: 'Write a post about shipping small',
    platform: 'linkedin',
    topic: 'general',
    contentType: 'single',
    tone: 'professional',
    model: 'free-cloud',
    platformFitScore: 82,
    brandId: 'brand-1',
    campaignId: null,
    timestamp: ts(),
    ...overrides,
  };
}

/** RepurposeStudio.tsx: handleSave. */
function repurposedPost(overrides: Data = {}): Data {
  return {
    userId: 'alice',
    content: 'Thread 1/3: shipping small.',
    platform: 'twitter',
    category: 'thread',
    tone: 'professional',
    platformFitScore: null,
    repurposedFrom: 'notes',
    timestamp: ts(),
    status: 'draft',
    ...overrides,
  };
}

/** BrandVoiceForm.tsx: payload (update), plus createdAt on create. */
function brandForm(overrides: Data = {}): Data {
  return {
    userId: 'alice',
    brandName: 'Alice Co',
    description: 'We make tools for writers.',
    audience: 'Indie founders',
    industry: 'Software',
    vocabularyUse: 'ship, small, honest',
    vocabularyAvoid: 'synergy',
    ctaStyle: 'Start free',
    sampleContent: 'Post one.\n\nPost two.',
    complianceNotes: '',
    preferredToneDimensions: ['clear', 'credible', 'useful'],
    formattingPreferences: { paragraphLength: 'short', emojiPreference: 'moderate', sentenceLength: 'mixed' },
    voiceAnalysis: {
      status: 'draft-analysis',
      averageWordsPerSample: 4,
      suggestedAttributes: ['concise'],
      caveat: 'Heuristic draft only. Edit before using as Brand Voice DNA.',
    },
    updatedAt: ts(),
    ...overrides,
  };
}
const brandCreate = (overrides: Data = {}) => brandForm({ createdAt: ts(), ...overrides });

/** CampaignForm.tsx: payload (update), plus createdAt on create. */
function campaignForm(overrides: Data = {}): Data {
  return {
    userId: 'alice',
    name: 'Spring launch',
    objective: 'awareness',
    audience: 'Indie founders',
    offer: '20% off',
    keyMessage: 'Ship small, ship often.',
    CTA: 'Start free',
    channels: ['linkedin', 'twitter'],
    tags: ['launch'],
    status: 'draft',
    startDate: '2026-12-01',
    endDate: null,
    notes: '',
    updatedAt: ts(),
    ...overrides,
  };
}
const campaignCreate = (overrides: Data = {}) => campaignForm({ createdAt: ts(), ...overrides });

/** GeneratePost.tsx: handleFeedback Firestore fallback. */
function feedbackDoc(overrides: Data = {}): Data {
  return {
    userId: 'alice',
    prompt: 'Write a post about shipping small',
    result: 'A draft about shipping small.',
    feedback: 'helpful',
    engine: 'cloud',
    platform: 'linkedin',
    contentType: 'single',
    timestamp: ts(),
    ...overrides,
  };
}

/** Seed data as the server would store it (timestamps resolved to plain values). */
const stored = (data: Data): Data =>
  Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v instanceof firebase.firestore.FieldValue ? new Date('2026-12-01T00:00:00Z') : v]));

// ---------------------------------------------------------------------------
// Shared owner-only checks for the four client collections.
// ---------------------------------------------------------------------------

function ownerOnly(collection: string, createPayload: (overrides?: Data) => Data, opts: { deletable: boolean }) {
  const path = `${collection}/alice-doc`;

  it('alice can create with the real payload, get it and list her own', async () => {
    const ref = await assertSucceeds(alice.collection(collection).add(createPayload()));
    await assertSucceeds(alice.collection(collection).doc(ref.id).get());
    await assertSucceeds(alice.collection(collection).where('userId', '==', 'alice').get());
  });

  if (opts.deletable) {
    it('alice can delete her document', async () => {
      await seed(path, stored(createPayload()));
      await assertSucceeds(alice.doc(path).delete());
    });
  } else {
    it('nobody can update or delete, not even alice', async () => {
      await seed(path, stored(createPayload()));
      await assertFails(alice.doc(path).update({ feedback: 'unhelpful' }));
      await assertFails(alice.doc(path).delete());
      await assertFails(bob.doc(path).delete());
      await assertFails(anon.doc(path).delete());
    });
  }

  it("bob cannot get, update, delete or list alice's documents", async () => {
    await seed(path, stored(createPayload()));
    await assertFails(bob.doc(path).get());
    await assertFails(bob.doc(path).update({ updatedAt: ts() }));
    await assertFails(bob.doc(path).delete());
    await assertFails(bob.collection(collection).where('userId', '==', 'alice').get());
  });

  it('a list without a userId filter is denied, even for alice', async () => {
    await seed(path, stored(createPayload()));
    await assertFails(alice.collection(collection).get());
    await assertFails(bob.collection(collection).get());
  });

  it('an unauthenticated client cannot create, get, list, update or delete', async () => {
    await seed(path, stored(createPayload()));
    await assertFails(anon.collection(collection).add(createPayload()));
    await assertFails(anon.doc(path).get());
    await assertFails(anon.collection(collection).where('userId', '==', 'alice').get());
    await assertFails(anon.doc(path).update({ updatedAt: ts() }));
    await assertFails(anon.doc(path).delete());
  });

  it("alice cannot create a document owned by bob", async () => {
    await assertFails(alice.collection(collection).add(createPayload({ userId: 'bob' })));
  });

  if (opts.deletable) {
    it('alice cannot move her document to bob', async () => {
      await seed(path, stored(createPayload()));
      await assertFails(alice.doc(path).update({ userId: 'bob' }));
    });
  }

  it('gap 3: an unknown key is denied on create', async () => {
    await assertFails(alice.collection(collection).add(createPayload({ isAdmin: true })));
  });
}

/** One character over the cap is denied on create; exactly the cap is allowed. */
async function capOnCreate(db: Db, collection: string, payload: (o: Data) => Data, field: string, max: number) {
  await assertSucceeds(db.collection(collection).add(payload({ [field]: chars(max) })));
  await assertFails(db.collection(collection).add(payload({ [field]: chars(max + 1) })));
}

// ---------------------------------------------------------------------------

describe('posts', () => {
  ownerOnly('posts', generatedPost, { deletable: true });

  it('alice can save a repurposed post and a generated post without brand or campaign', async () => {
    await assertSucceeds(alice.collection('posts').add(repurposedPost()));
    await assertSucceeds(alice.collection('posts').add(generatedPost({ brandId: null, campaignId: null, platformFitScore: null })));
  });

  it("alice can make the Library's updates (favorite, status) without sending userId", async () => {
    await seed('posts/p1', stored(generatedPost()));
    await assertSucceeds(alice.doc('posts/p1').update({ favorite: true, updatedAt: ts() }));
    await assertSucceeds(alice.doc('posts/p1').update({ status: 'published', updatedAt: ts() }));
  });

  it('size caps hold on create: content and status at the cap pass, one over fails', async () => {
    await capOnCreate(alice, 'posts', generatedPost, 'content', 12000);
    await capOnCreate(alice, 'posts', repurposedPost, 'status', 40);
  });

  it('gap 2: size caps on create for imagePrompt, topic, tone, model, category, repurposedFrom, brandId, campaignId', async () => {
    await capOnCreate(alice, 'posts', generatedPost, 'imagePrompt', 3000);
    for (const f of ['topic', 'tone', 'model']) await capOnCreate(alice, 'posts', generatedPost, f, 80);
    for (const f of ['category', 'repurposedFrom']) await capOnCreate(alice, 'posts', repurposedPost, f, 80);
    for (const f of ['brandId', 'campaignId']) await capOnCreate(alice, 'posts', generatedPost, f, 128);
  });

  it('size caps hold on update: status at the cap passes, one over fails', async () => {
    await seed('posts/p1', stored(generatedPost()));
    await assertSucceeds(alice.doc('posts/p1').update({ status: chars(40), updatedAt: ts() }));
    await assertFails(alice.doc('posts/p1').update({ status: chars(41), updatedAt: ts() }));
  });

  it('gap 3: on update only favorite, status and updatedAt may change (no unknown keys, no content rewrite)', async () => {
    await seed('posts/p1', stored(generatedPost()));
    await assertFails(alice.doc('posts/p1').update({ isAdmin: true }));
    await assertFails(alice.doc('posts/p1').update({ content: 'rewritten' }));
  });
});

describe('brands', () => {
  ownerOnly('brands', brandCreate, { deletable: true });

  it('alice can edit her brand with the form payload', async () => {
    await seed('brands/b1', stored(brandCreate()));
    await assertSucceeds(alice.doc('brands/b1').update(brandForm({ description: 'Edited.' })));
  });

  it('editing a brand that has a server voiceProfile and a legacy field succeeds when only form fields change', async () => {
    await seed('brands/b1', stored(brandCreate({
      voiceProfile: { version: 1, features: { avgSentenceLength: 6.6 } },
      voiceProfileUpdatedAt: '2026-12-01T00:00:00.000Z',
      legacyTone: 'playful',
    })));
    await assertSucceeds(alice.doc('brands/b1').update(brandForm({ sampleContent: 'New samples.' })));
  });

  it('size caps hold on create: brandName, description, sampleContent, complianceNotes', async () => {
    await capOnCreate(alice, 'brands', brandCreate, 'brandName', 120);
    await capOnCreate(alice, 'brands', brandCreate, 'description', 2000);
    await capOnCreate(alice, 'brands', brandCreate, 'sampleContent', 12000);
    await capOnCreate(alice, 'brands', brandCreate, 'complianceNotes', 3000);
  });

  it('gap 2: size caps on create for audience, industry, vocabularyUse, vocabularyAvoid, ctaStyle', async () => {
    for (const f of ['audience', 'vocabularyUse', 'vocabularyAvoid']) await capOnCreate(alice, 'brands', brandCreate, f, 2000);
    await capOnCreate(alice, 'brands', brandCreate, 'industry', 120);
    await capOnCreate(alice, 'brands', brandCreate, 'ctaStyle', 500);
  });

  it('gap 1: size caps hold on update (sampleContent, description)', async () => {
    await seed('brands/b1', stored(brandCreate()));
    await assertSucceeds(alice.doc('brands/b1').update(brandForm({ sampleContent: chars(12000) })));
    await assertFails(alice.doc('brands/b1').update(brandForm({ sampleContent: chars(12001) })));
    await assertSucceeds(alice.doc('brands/b1').update(brandForm({ description: chars(2000) })));
    await assertFails(alice.doc('brands/b1').update(brandForm({ description: chars(2001) })));
  });

  it('gap 3: unknown keys and voiceProfile cannot be written from the client', async () => {
    await seed('brands/b1', stored(brandCreate()));
    await assertFails(alice.doc('brands/b1').update(brandForm({ isAdmin: true })));
    await assertFails(alice.doc('brands/b1').update({ voiceProfile: { forged: true } }));
    await assertFails(alice.doc('brands/b1').update({ voiceProfileUpdatedAt: '2026-12-04T00:00:00.000Z' }));
    await assertFails(alice.collection('brands').add(brandCreate({ voiceProfile: { forged: true } })));
  });
});

describe('campaigns', () => {
  ownerOnly('campaigns', campaignCreate, { deletable: true });

  it('alice can edit her campaign with the form payload and change its status', async () => {
    await seed('campaigns/c1', stored(campaignCreate()));
    await assertSucceeds(alice.doc('campaigns/c1').update(campaignForm({ notes: 'Edited.', startDate: null })));
    await assertSucceeds(alice.doc('campaigns/c1').update({ status: 'active', updatedAt: ts() }));
  });

  it('size caps hold on create: name, objective, keyMessage, CTA', async () => {
    await capOnCreate(alice, 'campaigns', campaignCreate, 'name', 160);
    await capOnCreate(alice, 'campaigns', campaignCreate, 'objective', 80);
    await capOnCreate(alice, 'campaigns', campaignCreate, 'keyMessage', 3000);
    await capOnCreate(alice, 'campaigns', campaignCreate, 'CTA', 500);
  });

  it('gap 2: size caps on create for audience, offer, notes, status, dates; lists over 20 items', async () => {
    for (const f of ['audience', 'offer', 'notes']) await capOnCreate(alice, 'campaigns', campaignCreate, f, 3000);
    for (const f of ['status', 'startDate', 'endDate']) await capOnCreate(alice, 'campaigns', campaignCreate, f, 40);
    for (const f of ['channels', 'tags']) {
      await assertSucceeds(alice.collection('campaigns').add(campaignCreate({ [f]: items(20) })));
      await assertFails(alice.collection('campaigns').add(campaignCreate({ [f]: items(21) })));
    }
  });

  it('gap 1: size caps hold on update (keyMessage, channels)', async () => {
    await seed('campaigns/c1', stored(campaignCreate()));
    await assertSucceeds(alice.doc('campaigns/c1').update(campaignForm({ keyMessage: chars(3000) })));
    await assertFails(alice.doc('campaigns/c1').update(campaignForm({ keyMessage: chars(3001) })));
    await assertSucceeds(alice.doc('campaigns/c1').update(campaignForm({ channels: items(20) })));
    await assertFails(alice.doc('campaigns/c1').update(campaignForm({ channels: items(21) })));
  });

  it('gap 3: unknown keys are denied on update', async () => {
    await seed('campaigns/c1', stored(campaignCreate()));
    await assertFails(alice.doc('campaigns/c1').update(campaignForm({ isAdmin: true })));
  });
});

describe('feedback', () => {
  ownerOnly('feedback', feedbackDoc, { deletable: false });

  it('size caps hold on create: feedback', async () => {
    await capOnCreate(alice, 'feedback', feedbackDoc, 'feedback', 40);
  });

  it('gap 2: size caps on create for prompt, result, engine, platform, contentType', async () => {
    await capOnCreate(alice, 'feedback', feedbackDoc, 'prompt', 3000);
    await capOnCreate(alice, 'feedback', feedbackDoc, 'result', 12000);
    for (const f of ['engine', 'platform', 'contentType']) await capOnCreate(alice, 'feedback', feedbackDoc, f, 80);
  });
});

describe('server-only collections', () => {
  const quota = 'usageQuotas/alice_generation_2026-12-04';

  it('usageQuotas: nobody can get, list, create, update or delete, even the uid it belongs to', async () => {
    await seed(quota, { uid: 'alice', kind: 'generation', day: '2026-12-04', count: 3 });
    for (const db of [alice, bob, anon]) {
      await assertFails(db.doc(quota).get());
      await assertFails(db.collection('usageQuotas').where('uid', '==', 'alice').get());
      await assertFails(db.collection('usageQuotas').get());
      await assertFails(db.doc('usageQuotas/alice_generation_2026-12-05').set({ uid: 'alice', count: 0 }));
      await assertFails(db.doc(quota).update({ count: 0 }));
      await assertFails(db.doc(quota).delete());
    }
  });

  it('_postl_health and unknown collections: all access is denied', async () => {
    await seed('_postl_health/startup-check', { ok: true });
    await seed('secrets/x', { userId: 'alice', value: 'nope' });
    for (const db of [alice, anon]) {
      for (const path of ['_postl_health/startup-check', 'secrets/x']) {
        await assertFails(db.doc(path).get());
        await assertFails(db.doc(path).set({ userId: 'alice' }));
        await assertFails(db.doc(path).delete());
      }
      await assertFails(db.collection('secrets').where('userId', '==', 'alice').get());
    }
  });

  it('users: an unauthenticated client has no access', async () => {
    await seed('users/alice', { name: 'Alice' });
    await assertFails(anon.doc('users/alice').get());
    await assertFails(anon.doc('users/alice').set({ name: 'x' }));
    await assertFails(anon.doc('users/alice').delete());
  });

  it('gap 4: users/alice is denied for alice too', async () => {
    await seed('users/alice', { name: 'Alice' });
    await assertFails(alice.doc('users/alice').get());
    await assertFails(alice.doc('users/alice').update({ isAdmin: true }));
    await assertFails(alice.doc('users/alice').delete());
  });

  it('gap 4: alice cannot create users/alice', async () => {
    await assertFails(alice.doc('users/alice').set({ anything: chars(1000) }));
  });
});
