import { env } from '../../config/env.js';
import { classifyFetchError, classifyHttpError, fetchWithTimeout, ProviderError, PROVIDER_ERROR_CODES } from './provider.interface.js';

// Pollinations exposes an OpenAI-compatible chat endpoint that needs no key and no account.
// Without a token the free tier answers one request per IP every ~45 seconds, so calls are
// queued one at a time and spaced by the cooldown instead of being fired in parallel.
export function getPollinationsModels() {
  return (env.POLLINATIONS_MODELS || '').split(',').map((item) => item.trim()).filter(Boolean);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const cooldownMs = () => (env.POLLINATIONS_TOKEN ? env.POLLINATIONS_TOKEN_COOLDOWN_MS : env.POLLINATIONS_COOLDOWN_MS);

let queueTail = Promise.resolve();
let pending = 0;
let nextSlotAt = 0;

function rateLimited(waitMs) {
  const seconds = Math.max(1, Math.ceil(waitMs / 1000));
  return new ProviderError(
    PROVIDER_ERROR_CODES.PROVIDER_RATE_LIMITED,
    `The free AI tier is cooling down. Try again in about ${seconds} seconds.`,
    false,
    { provider: 'pollinations', retryAfterMs: waitMs },
  );
}

/** Runs fn when the next free slot opens. Rejects at once when the wait would exceed the cap. */
function runInSlot(fn) {
  const projectedWait = Math.max(0, nextSlotAt - Date.now()) + pending * cooldownMs();
  if (projectedWait > env.POLLINATIONS_MAX_WAIT_MS) return Promise.reject(rateLimited(projectedWait));
  pending += 1;
  const run = queueTail.then(async () => {
    pending -= 1;
    const wait = Math.max(0, nextSlotAt - Date.now());
    if (wait) await sleep(wait);
    try {
      return await fn();
    } finally {
      nextSlotAt = Math.max(nextSlotAt, Date.now() + cooldownMs());
    }
  });
  queueTail = run.catch(() => undefined);
  return run;
}

function parseRetryAfter(response, bodyText) {
  const header = Number(response.headers.get('retry-after'));
  if (Number.isFinite(header) && header > 0) return header * 1000;
  const match = /every\s+(\d+)\s*seconds?/i.exec(bodyText) || /(\d+)\s*seconds?/i.exec(bodyText);
  return match ? Number(match[1]) * 1000 : cooldownMs();
}

async function callPollinations({ model, prompt, temperature, timeoutMs, seed }) {
  let response;
  try {
    response = await fetchWithTimeout(env.POLLINATIONS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(env.POLLINATIONS_TOKEN ? { Authorization: `Bearer ${env.POLLINATIONS_TOKEN}` } : {}),
      },
      body: JSON.stringify({
        model,
        temperature,
        // OpenAI-compatible `seed`, sent only on Regenerate, so the provider does not return a cached reply.
        ...(Number.isInteger(seed) ? { seed } : {}),
        private: true,
        messages: [
          { role: 'system', content: 'You are a precise social media copywriter. When asked for JSON, reply with one valid JSON object and nothing else. Do not show your reasoning.' },
          { role: 'user', content: String(prompt).slice(0, env.MAX_PROMPT_LENGTH) },
        ],
      }),
    }, timeoutMs);
  } catch (err) {
    throw classifyFetchError(err, 'pollinations');
  }
  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    if (response.status === 402 || response.status === 429) {
      const retryAfterMs = parseRetryAfter(response, bodyText);
      nextSlotAt = Math.max(nextSlotAt, Date.now() + retryAfterMs);
      const error = rateLimited(retryAfterMs);
      error.details.status = response.status;
      throw error;
    }
    throw classifyHttpError('pollinations', response.status, bodyText);
  }
  const raw = await response.text().catch(() => '');
  let data = null;
  try { data = JSON.parse(raw); } catch { /* some models answer in plain text */ }
  const text = (data?.choices?.[0]?.message?.content ?? (data ? '' : raw) ?? '').trim();
  if (!text) throw new ProviderError('provider_malformed_response', 'Pollinations returned an empty response.', true, { provider: 'pollinations', model });
  return { text, data };
}

/** One rate-limited call; if the server still says "too soon", wait once and retry when that fits the cap. */
async function callWithSlot(args) {
  try {
    return await runInSlot(() => callPollinations(args));
  } catch (error) {
    const retryAfterMs = error?.details?.status ? error.details.retryAfterMs : null;
    if (error?.code !== PROVIDER_ERROR_CODES.PROVIDER_RATE_LIMITED || !retryAfterMs) throw error;
    return runInSlot(() => callPollinations(args));
  }
}

export function createPollinationsProvider(models = []) {
  const providerModels = getPollinationsModels();
  return {
    name: 'pollinations',
    model: providerModels[0],
    enabled: Boolean(env.POLLINATIONS_ENABLED && providerModels.length && models.length),
    metadata: { name: 'pollinations', label: 'Pollinations (free)', capabilities: ['generation', 'repurpose', 'structured-json'], local: false, streamingReady: false, models },
    validateConfig() {
      const errors = [];
      if (!env.POLLINATIONS_ENABLED) errors.push('POLLINATIONS_ENABLED is false');
      if (!providerModels.length) errors.push('POLLINATIONS_MODELS is empty');
      return errors;
    },
    async health() {
      if (!this.enabled) return { ok: false, code: 'pollinations_disabled' };
      // List models instead of generating, so a health check never spends the free reply slot.
      try {
        const response = await fetchWithTimeout(new URL('/models', env.POLLINATIONS_URL).toString(), { headers: { Accept: 'application/json' } }, 10000);
        return response.ok
          ? { ok: true, code: 'ok', models: providerModels, tier: env.POLLINATIONS_TOKEN ? 'token' : 'anonymous' }
          : { ok: false, code: `pollinations_http_${response.status}` };
      } catch (error) {
        return { ok: false, code: classifyFetchError(error, 'pollinations').code };
      }
    },
    async generate({ prompt, temperature = 0.7, timeoutMs = env.PROVIDER_TIMEOUT_MS, model, seed }) {
      if (!this.enabled) throw new ProviderError(PROVIDER_ERROR_CODES.CONFIGURATION_ERROR, 'Pollinations is disabled.', false, { provider: 'pollinations' });
      const order = [model, ...providerModels].filter((item, index, arr) => item && arr.indexOf(item) === index);
      let lastError;
      for (const candidate of order) {
        const started = Date.now();
        try {
          const { text, data } = await callWithSlot({ model: candidate, prompt, temperature, timeoutMs, seed });
          return {
            provider: 'pollinations',
            model: candidate,
            text,
            latencyMs: Date.now() - started,
            finishReason: data?.choices?.[0]?.finish_reason,
            usage: data?.usage ? { inputTokens: data.usage.prompt_tokens, outputTokens: data.usage.completion_tokens, totalTokens: data.usage.total_tokens } : undefined,
          };
        } catch (error) {
          lastError = error;
          // The limit is per IP, so another model would hit it too.
          if (error instanceof ProviderError && !error.retryable) throw error;
        }
      }
      throw lastError || new ProviderError(PROVIDER_ERROR_CODES.PROVIDER_UNAVAILABLE, 'Pollinations is unavailable.', true, { provider: 'pollinations' });
    },
  };
}
