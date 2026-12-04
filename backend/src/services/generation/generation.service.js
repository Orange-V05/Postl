import crypto from 'crypto';
import { env } from '../../config/env.js';
import { ApiError } from '../../middleware/errorHandler.js';
import { makeCacheKey, cacheGet, cacheSet } from '../cache/cache.service.js';
import { getProvider, getProviderChain, resolveModelSelection } from '../providers/providerRegistry.js';
import { ProviderError } from '../providers/provider.interface.js';
import { analyzeBrief } from './briefAnalyzer.js';
import { assertPlatformFormat, VARIANT_STRATEGIES } from './contentDefinitions.js';
import { buildGenerationPrompt, PROMPT_TEMPLATE_VERSION } from './promptBuilder.js';
import { looksLikePromptLeak, parseProviderOutput } from './outputParser.js';
import { benchmarkTiming, scorePlatformFit } from './strategy.service.js';
import { createLogger } from '../../utils/logger.js';

const logger = createLogger('generation-service');

export async function generateContent({ request, user, requestId }) {
  const compatibility = assertPlatformFormat(request.platform, request.contentType);
  if (!compatibility.ok) throw new ApiError('invalid_platform_format', compatibility.message, 400, false);
  request.contentType = compatibility.format;

  const briefAnalysis = analyzeBrief(request);
  const selected = resolveModelSelection(request.modelId);
  if (!selected) throw new ApiError('ai_provider_unavailable', 'No configured AI provider is available for this deployment.', 503, true);
  const providerNames = prioritizeProviderChain(selected.provider.name);
  const selectedModel = selected.model;
  const variantsToCreate = selectStrategies(request);
  // Variants are independent; the free provider queues them itself, so ask for all at once
  // and keep whichever succeed instead of failing the whole request on one bad variant.
  const settled = await Promise.allSettled(variantsToCreate.map((strategy) => generateVariant({ request, user, requestId, strategy, providerNames, selectedModel })));
  const variants = settled.filter((item) => item.status === 'fulfilled').map((item) => item.value);
  if (!variants.length) throw settled[0].reason;
  // Report the variants that did not come back, so the client can say so instead of dropping them silently.
  const failedVariants = settled
    .map((item, index) => ({ item, strategy: variantsToCreate[index] }))
    .filter(({ item }) => item.status === 'rejected')
    .map(({ item, strategy }) => ({ strategyId: strategy.id, label: strategy.label, code: item.reason?.code || 'ai_unavailable' }));

  return { requestId, variants, failedVariants, briefAnalysis, benchmarkTiming: benchmarkTiming(request, user?.timezone || 'UTC') };
}

// An explicit strategy list (e.g. "the two my draft did not use") replaces the default first-N slice.
function selectStrategies(request) {
  if (Array.isArray(request.strategies) && request.strategies.length) {
    return request.strategies.map((id) => VARIANT_STRATEGIES.find((strategy) => strategy.id === id)).filter(Boolean);
  }
  return VARIANT_STRATEGIES.slice(0, request.variants);
}

function prioritizeProviderChain(preferredName) {
  const chain = getProviderChain();
  return [preferredName, ...chain].filter((name, index, arr) => name && arr.indexOf(name) === index);
}

async function generateVariant({ request, user, requestId, strategy, providerNames, selectedModel }) {
  let lastError;
  let rateLimitError;
  for (const providerName of providerNames) {
    const provider = getProvider(providerName);
    if (!provider?.enabled) continue;
    const modelCandidates = provider.name === selectedModel.provider
      ? (selectedModel.providerModels?.length ? selectedModel.providerModels : [selectedModel.providerModel])
      : (provider.metadata.models[0]?.providerModels?.length ? provider.metadata.models[0].providerModels : [provider.metadata.models[0]?.providerModel || provider.model]);
    const prompt = buildGenerationPrompt(request, strategy);
    // Generate and Regenerate share one cache entry, so `fresh` is not part of the key.
    const { fresh, ...cacheRequest } = request;

    let attempted = 0;
    for (const modelForProvider of modelCandidates.filter(Boolean)) {
      if (provider.name === 'openrouter' && attempted >= env.OPENROUTER_MAX_MODEL_ATTEMPTS) break;
      attempted += 1;
      const key = makeCacheKey({ userId: user?.uid || 'anonymous', request: { ...cacheRequest, strategy: strategy.id }, provider: provider.name, model: modelForProvider, promptVersion: PROMPT_TEMPLATE_VERSION });
      // Regenerate (fresh) never reads the cache, but still writes its new draft below.
      const cached = fresh ? null : cacheGet(key);
      if (cached) return { ...cached, cached: true };

      try {
        // A random seed on Regenerate so a provider-side cache does not answer with the same draft.
        const seed = fresh ? crypto.randomInt(1, 2 ** 31 - 1) : undefined;
        const providerResult = await provider.generate({ prompt, temperature: request.creativity, timeoutMs: env.PROVIDER_TIMEOUT_MS, requestId, model: modelForProvider, ...(seed === undefined ? {} : { seed }) });
        const structured = parseProviderOutput(providerResult.text, request);
        if (!structured.content) throw new ProviderError('provider_empty_output', `${provider.name} returned empty content.`, true, { provider: provider.name });
        if (looksLikePromptLeak(structured.content)) {
          // Never log the content itself: it may hold the user's brand text.
          logger.warn('Provider reply echoed the prompt template; trying the next model', { requestId, provider: provider.name, model: modelForProvider });
          throw new ProviderError('provider_output_rejected', `${provider.name} returned the prompt instead of a post.`, true, { provider: provider.name });
        }
        const analysis = scorePlatformFit(structured.content, request);
        const variant = {
          id: crypto.randomUUID(),
          label: strategy.label,
          strategyId: strategy.id,
          content: structured.content,
          hook: structured.hook,
          CTA: structured.cta,
          hashtags: structured.hashtags,
          rationale: structured.rationale || `Generated with the ${strategy.label} strategy.`,
          strategy: { framework: structured.framework, audienceIntent: structured.audienceIntent, contentGoal: structured.contentGoal },
          analysis,
          provider: { name: providerResult.provider, model: providerResult.model, latencyMs: providerResult.latencyMs, finishReason: providerResult.finishReason, usage: providerResult.usage, local: provider.metadata?.local === true },
          cached: false,
        };
        cacheSet(key, variant);
        return variant;
      } catch (err) {
        lastError = err;
        if (err?.code === 'provider_rate_limited' && !rateLimitError) rateLimitError = err;
        if (!(err instanceof ProviderError) || err.retryable === false) break;
      }
    }
  }

  // A rate limit on the free tier is the useful story; a later fallback's network error is not.
  if (rateLimitError) {
    throw new ApiError('ai_busy', rateLimitError.message, 503, true, { provider: rateLimitError.details?.provider || null, retryAfterMs: rateLimitError.details?.retryAfterMs || null, tried: providerNames });
  }
  const timedOut = lastError?.code === 'provider_timeout';
  throw new ApiError(
    timedOut ? 'ai_timeout' : 'ai_unavailable',
    timedOut ? 'The AI took too long to answer. Try again, or shorten the brief.' : 'Every AI provider failed for this request. Try again in a minute.',
    503,
    true,
    { provider: lastError?.details?.provider || null, providerCode: lastError?.code || null, tried: providerNames },
  );
}
