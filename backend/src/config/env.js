import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import Joi from 'joi';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('env');
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..', '..');
const repoRoot = path.resolve(backendRoot, '..');

dotenv.config({ path: path.join(backendRoot, '.env') });
dotenv.config({ path: path.join(repoRoot, '.env') });

const schema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().port().default(4000),
  ALLOWED_ORIGINS: Joi.string().allow('').default('http://localhost:3005,http://127.0.0.1:3005'),
  FIREBASE_SERVICE_ACCOUNT_KEY: Joi.string().allow('').default(''),
  FIREBASE_SERVICE_ACCOUNT_JSON: Joi.string().allow('').default(''),
  FIREBASE_SERVICE_ACCOUNT_PATH: Joi.string().allow('').default(path.join(backendRoot, 'service-account.json')),
  FIREBASE_PROJECT_ID: Joi.string().allow('').default(''),
  FIREBASE_CLIENT_EMAIL: Joi.string().allow('').default(''),
  FIREBASE_PRIVATE_KEY: Joi.string().allow('').default(''),
  FIREBASE_FIRESTORE_DATABASE_ID: Joi.string().trim().default('(default)'),
  // Local QA only (backend/emulator.env). Refused in production below.
  FIREBASE_EMULATORS: Joi.boolean().truthy('true').falsy('false').default(false),
  FIREBASE_EMULATOR_PROJECT_ID: Joi.string().trim().pattern(/^demo-[a-z0-9-]+$/).default('demo-postl')
    .messages({ 'string.pattern.base': 'FIREBASE_EMULATOR_PROJECT_ID must start with "demo-" so the emulators can never reach a real project' }),
  AI_PRIMARY_PROVIDER: Joi.string().valid('pollinations', 'ollama', 'openrouter', 'huggingface').allow('').default(''),
  AI_FALLBACK_PROVIDERS: Joi.string().allow('').default(''),
  POLLINATIONS_URL: Joi.string().uri({ scheme: ['http', 'https'] }).default('https://text.pollinations.ai/openai'),
  POLLINATIONS_MODELS: Joi.string().allow('').default('openai,openai-fast,mistral'),
  POLLINATIONS_ENABLED: Joi.boolean().truthy('true').falsy('false').default(true),
  POLLINATIONS_TOKEN: Joi.string().allow('').default(''),
  POLLINATIONS_COOLDOWN_MS: Joi.number().integer().min(0).default(46000),
  POLLINATIONS_TOKEN_COOLDOWN_MS: Joi.number().integer().min(0).default(0),
  POLLINATIONS_MAX_WAIT_MS: Joi.number().integer().min(0).default(100000),
  OLLAMA_URL: Joi.string().uri({ scheme: ['http', 'https'] }).default('http://localhost:11434'),
  OLLAMA_MODEL: Joi.string().default('gemma-4:e2b'),
  OPENROUTER_API_KEY: Joi.string().allow('').default(''),
  OPENROUTER_MODEL: Joi.string().default('google/gemma-3-27b-it:free'),
  OPENROUTER_FREE_MODELS: Joi.string().allow('').default(''),
  ALLOW_PAID_AI_MODELS: Joi.boolean().truthy('true').falsy('false').default(false),
  HF_TOKEN: Joi.string().allow('').default(''),
  HF_MODEL: Joi.string().default('google/gemma-2b-it'),
  AI_MODELS: Joi.string().allow('').default(''),
  USER_DAILY_GENERATION_LIMIT: Joi.number().integer().min(0).default(0),
  USER_DAILY_REPURPOSE_LIMIT: Joi.number().integer().min(0).default(0),
  OPENROUTER_HTTP_REFERER: Joi.string().uri({ scheme: ['http', 'https'] }).allow('').default('https://postl.vercel.app'),
  OPENROUTER_APP_TITLE: Joi.string().trim().max(100).default('POSTL'),
  OPENROUTER_CATALOG_TTL_MS: Joi.number().integer().min(0).default(10 * 60 * 1000),
  OPENROUTER_MAX_MODEL_ATTEMPTS: Joi.number().integer().min(1).max(5).default(3),
  MAX_OUTPUT_TOKENS: Joi.number().integer().min(16).max(1000).default(450),
  MAX_PROMPT_LENGTH: Joi.number().integer().min(100).default(12000),
  CACHE_TTL_MS: Joi.number().integer().min(0).default(60 * 60 * 1000),
  CACHE_MAX_ITEMS: Joi.number().integer().min(0).default(200),
  PROVIDER_TIMEOUT_MS: Joi.number().integer().min(1000).default(45000),
  PROVIDER_CONCURRENCY: Joi.number().integer().min(1).max(3).default(1),
  RATE_LIMIT_WINDOW_MS: Joi.number().integer().min(1000).default(15 * 60 * 1000),
  RATE_LIMIT_MAX: Joi.number().integer().min(1).default(100),
  // Per-user burst limits on AI routes (middleware/rateLimit.js userRateLimit), separate from the daily quota.
  AI_USER_RATE_WINDOW_MS: Joi.number().integer().min(1000).default(60 * 1000),
  AI_USER_RATE_MAX: Joi.number().integer().min(1).default(6),
  VOICE_PROFILE_RATE_MAX: Joi.number().integer().min(1).default(20),
  // Feature flags (COMPANY.md "Feature flags"), read through config/flags.js. Each has a default in
  // code: off while built, switched on here once qa-user and reviewer pass it.
  // dataControls (spec 012) passed QA and review: on by default, FLAG_DATA_CONTROLS=false turns it off.
  FLAG_DATA_CONTROLS: Joi.boolean().truthy('true').falsy('false').default(true),
}).unknown(true);

const { value, error } = schema.validate(process.env, { abortEarly: false, convert: true });
if (error) {
  const message = error.details.map((d) => d.message).join('; ');
  throw new Error(`Invalid backend environment: ${message}`);
}

// With FIREBASE_AUTH_EMULATOR_HOST set, the Admin SDK's verifyIdToken does not check token signatures.
// A production server with any emulator variable could accept forged tokens, so it must not start.
// Not trimmed: the SDKs treat any non-empty value (even " ") as "use the emulator", so we must too.
const authEmulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || '';
const firestoreEmulatorHost = process.env.FIRESTORE_EMULATOR_HOST || '';
if (value.NODE_ENV === 'production') {
  const present = [
    value.FIREBASE_EMULATORS && 'FIREBASE_EMULATORS',
    authEmulatorHost && 'FIREBASE_AUTH_EMULATOR_HOST',
    firestoreEmulatorHost && 'FIRESTORE_EMULATOR_HOST',
  ].filter(Boolean);
  if (present.length > 0) {
    throw new Error(`Firebase emulator settings are not allowed in production. Remove ${present.join(', ')} from the environment.`);
  }
}
if (value.FIREBASE_EMULATORS && (!authEmulatorHost || !firestoreEmulatorHost)) {
  const missing = [!authEmulatorHost && 'FIREBASE_AUTH_EMULATOR_HOST', !firestoreEmulatorHost && 'FIRESTORE_EMULATOR_HOST'].filter(Boolean);
  throw new Error(`FIREBASE_EMULATORS=true needs both emulator hosts. Set ${missing.join(' and ')}, or remove FIREBASE_EMULATORS.`);
}
if (!value.FIREBASE_EMULATORS && (authEmulatorHost || firestoreEmulatorHost)) {
  const set = [authEmulatorHost && 'FIREBASE_AUTH_EMULATOR_HOST', firestoreEmulatorHost && 'FIRESTORE_EMULATOR_HOST'].filter(Boolean);
  throw new Error(`${set.join(' and ')} ${set.length > 1 ? 'are' : 'is'} set without FIREBASE_EMULATORS=true. Remove it, or start the backend with backend/emulator.env.`);
}

const origins = value.ALLOWED_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean);
if (value.NODE_ENV === 'production' && origins.length === 0) {
  throw new Error('ALLOWED_ORIGINS must be set explicitly in production when credentials are enabled.');
}

const fallbackProviders = value.AI_FALLBACK_PROVIDERS.split(',').map((p) => p.trim()).filter(Boolean);
const aiPrimaryProvider = value.AI_PRIMARY_PROVIDER || 'pollinations';
// The keyless free provider always stays in the chain so generation never dead-ends on a missing key.
if (value.POLLINATIONS_ENABLED && aiPrimaryProvider !== 'pollinations' && !fallbackProviders.includes('pollinations')) fallbackProviders.push('pollinations');
if (value.NODE_ENV === 'production' && value.ALLOW_PAID_AI_MODELS) {
  throw new Error('ALLOW_PAID_AI_MODELS must remain false in production.');
}

export const env = Object.freeze({
  ...value,
  AI_PRIMARY_PROVIDER: aiPrimaryProvider,
  backendRoot,
  repoRoot,
  allowedOrigins: origins,
  fallbackProviders,
  isProduction: value.NODE_ENV === 'production',
  isDevelopment: value.NODE_ENV !== 'production',
  firebaseEmulators: Boolean(value.FIREBASE_EMULATORS),
  firebaseAuthEmulatorHost: authEmulatorHost,
  firestoreEmulatorHost,
});

if (!env.isProduction) {
  logger.info('Backend environment loaded', {
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    allowedOrigins: env.allowedOrigins,
    aiPrimaryProvider: env.AI_PRIMARY_PROVIDER,
    aiFallbackProviders: env.fallbackProviders,
  });
}
