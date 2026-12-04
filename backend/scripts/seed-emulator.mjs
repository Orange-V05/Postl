// Seeds the local Firebase emulators (project demo-postl) with one QA user, brand and campaign.
// Run from backend/ with the emulator settings:
//   node --env-file=emulator.env scripts/seed-emulator.mjs [--wait]
// It refuses to run unless both emulator hosts point at this machine and the project id starts with
// "demo-", so it can never reach a real Firebase project. It never reads a service-account key.
// Idempotent: it overwrites the seed user's password and the two seed documents, and touches nothing else.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildVoiceProfile } from '../src/services/voice/brandVoice.service.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SEED_FILE = path.resolve(here, '..', '..', 'scripts', 'emulator-seed.json');
const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\]):\d{2,5}$/;

const SAMPLE_CONTENT = [
  'We shipped it. Small fix, big relief. Your drafts now save as you type. Try it and tell us what breaks?',
  'Monday plan. One brief. Three drafts. Pick the one that sounds like you. That is the whole job.',
  'No jargon here. Short lines win. Say the thing, then stop. Coffee helps too ☕',
].join('\n\n');

/** Returns { ok: true, projectId, authHost, firestoreHost } or { ok: false, reason }. Pure: reads only `env`. */
export function checkSeedEnvironment(env) {
  const authHost = String(env.FIREBASE_AUTH_EMULATOR_HOST || '').trim();
  const firestoreHost = String(env.FIRESTORE_EMULATOR_HOST || '').trim();
  const projectId = String(env.FIREBASE_EMULATOR_PROJECT_ID || '').trim();
  if (String(env.NODE_ENV || '').trim() === 'production') return { ok: false, reason: 'NODE_ENV is production.' };
  if (!authHost || !firestoreHost) {
    return { ok: false, reason: 'FIREBASE_AUTH_EMULATOR_HOST and FIRESTORE_EMULATOR_HOST must both be set. Run it with --env-file=emulator.env from backend/.' };
  }
  if (!LOCAL_HOST.test(authHost) || !LOCAL_HOST.test(firestoreHost)) return { ok: false, reason: 'The emulator hosts must be on this machine (127.0.0.1).' };
  if (!/^demo-[a-z0-9-]+$/.test(projectId)) return { ok: false, reason: 'FIREBASE_EMULATOR_PROJECT_ID must start with "demo-".' };
  return { ok: true, projectId, authHost, firestoreHost };
}

export function readSeedFile(file = SEED_FILE) {
  const seed = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const key of ['uid', 'email', 'password', 'brandId', 'brandName', 'campaignId', 'campaignName']) {
    if (typeof seed[key] !== 'string' || !seed[key]) throw new Error(`${path.basename(file)} is missing "${key}".`);
  }
  if (!seed.email.endsWith('@postl.test')) throw new Error('The seed email must end with @postl.test.');
  return seed;
}

export function seedBrand(seed, now = new Date().toISOString()) {
  const brand = {
    userId: seed.uid,
    brandName: seed.brandName,
    description: 'A plain-spoken studio brand used only for local QA on the emulators.',
    audience: 'Busy founders who post on LinkedIn and Instagram',
    industry: 'Software',
    vocabularyUse: 'ship, plain, draft',
    vocabularyAvoid: 'synergy, leverage, game-changer',
    ctaStyle: 'Ask one short question',
    sampleContent: SAMPLE_CONTENT,
    complianceNotes: '',
    preferredToneDimensions: ['clear', 'credible', 'useful'],
    formattingPreferences: { paragraphLength: 'short', emojiPreference: 'moderate', sentenceLength: 'mixed' },
  };
  return { ...brand, voiceProfile: buildVoiceProfile(brand), voiceProfileUpdatedAt: now };
}

export function seedCampaign(seed) {
  return {
    userId: seed.uid,
    name: seed.campaignName,
    objective: 'Get early users to try the drafting studio',
    audience: 'Founders who write their own posts',
    offer: 'Free during the beta',
    keyMessage: 'Drafts that sound like you',
    CTA: 'Try it this week',
    channels: ['linkedin', 'instagram'],
    tags: ['qa', 'seed'],
    status: 'active',
    startDate: null,
    endDate: null,
    notes: 'Seeded for local QA on the emulators.',
  };
}

async function upsertUser(auth, seed) {
  // Free the seed email if a throwaway sign-up took it under another uid.
  try {
    const byEmail = await auth.getUserByEmail(seed.email);
    if (byEmail.uid !== seed.uid) await auth.deleteUser(byEmail.uid);
  } catch (err) {
    if (err?.code !== 'auth/user-not-found') throw err;
  }
  try {
    await auth.getUser(seed.uid);
    await auth.updateUser(seed.uid, { email: seed.email, password: seed.password, disabled: false });
    return 'updated';
  } catch (err) {
    if (err?.code !== 'auth/user-not-found') throw err;
    await auth.createUser({ uid: seed.uid, email: seed.email, password: seed.password });
    return 'created';
  }
}

/** Writes the seed user and documents. `auth` and `firestore` are Admin SDK instances (or test doubles). */
export async function seedEmulator({ auth, firestore, seed, serverTimestamp }) {
  const user = await upsertUser(auth, seed);
  const stamp = serverTimestamp();
  await firestore.collection('brands').doc(seed.brandId).set({ ...seedBrand(seed), createdAt: stamp, updatedAt: stamp });
  await firestore.collection('campaigns').doc(seed.campaignId).set({ ...seedCampaign(seed), createdAt: stamp, updatedAt: stamp });
  return { user, brand: `brands/${seed.brandId}`, campaign: `campaigns/${seed.campaignId}` };
}

async function waitForEmulators(hosts, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  const pending = new Set(hosts);
  while (pending.size > 0) {
    for (const host of [...pending]) {
      try {
        await fetch(`http://${host}/`, { signal: AbortSignal.timeout(2000) });
        pending.delete(host);
      } catch {
        // Not up yet.
      }
    }
    if (pending.size === 0) return;
    if (Date.now() > deadline) throw new Error(`The emulators did not answer within ${timeoutMs / 1000} s: ${[...pending].join(', ')}. Start them with \`npm run emulators\`.`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

async function main() {
  const check = checkSeedEnvironment(process.env);
  if (!check.ok) {
    console.error(`seed-emulator: refusing to run. ${check.reason}`);
    process.exit(1);
  }
  const seed = readSeedFile();
  if (process.argv.includes('--wait')) {
    console.log(`seed-emulator: waiting for the emulators at ${check.authHost} and ${check.firestoreHost}`);
    await waitForEmulators([check.authHost, check.firestoreHost]);
  }
  // Imported only after the checks, so a refused run never loads the SDK.
  const { default: admin } = await import('firebase-admin');
  const { getFirestore, FieldValue } = await import('firebase-admin/firestore');
  const app = admin.apps.length > 0 ? admin.app() : admin.initializeApp({ projectId: check.projectId });
  const result = await seedEmulator({
    auth: admin.auth(app),
    firestore: getFirestore(app),
    seed,
    serverTimestamp: () => FieldValue.serverTimestamp(),
  });
  console.log(`seed-emulator: ok (project ${check.projectId}). User ${seed.email} ${result.user}; wrote ${result.brand} and ${result.campaign}. Credentials: scripts/emulator-seed.json`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(`seed-emulator: failed. ${err?.message || err}`);
    process.exit(1);
  });
}
