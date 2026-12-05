import { validateApiBaseUrl } from '../config/apiConfig';

export interface ApiEnvelope<T> {
  data: T | null;
  error: null | { code: string; message: string; requestId?: string; retryable?: boolean; details?: unknown; provider?: string; retryAfterSeconds?: number };
}

export class ApiClientError extends Error {
  code: string;
  requestId?: string;
  retryable: boolean;
  status: number;
  details?: unknown;
  provider?: string;
  retryAfterSeconds?: number;

  constructor(status: number, error: NonNullable<ApiEnvelope<unknown>['error']>) {
    super(error.message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = error.code;
    this.requestId = error.requestId;
    this.retryable = Boolean(error.retryable);
    this.details = error.details;
    this.provider = error.provider;
    this.retryAfterSeconds = error.retryAfterSeconds;
  }
}

const apiBaseUrlState = validateApiBaseUrl(
  import.meta.env.VITE_API_BASE_URL,
  Boolean(import.meta.env.PROD),
  import.meta.env.VITE_ALLOW_RELATIVE_API === 'true',
);
export const apiConfigError = apiBaseUrlState.ready ? '' : apiBaseUrlState.error;
const API_BASE_URL = apiBaseUrlState.baseUrl;

export async function apiRequest<T>(path: string, options: RequestInit & { token?: string | null; timeoutMs?: number } = {}): Promise<T> {
  const requestId = crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`;
  if (apiConfigError) {
    throw new ApiClientError(503, { code: 'api_not_configured', message: apiConfigError, requestId, retryable: false });
  }

  const controller = new AbortController();
  // Use AbortSignal.any when available to combine caller and timeout signals safely.
  const signal = options.signal && typeof (AbortSignal as any).any === 'function'
    ? (AbortSignal as any).any([options.signal, controller.signal])
    : controller.signal;
  const timeout = window.setTimeout(() => controller.abort(), options.timeoutMs ?? 60000);
  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');
  headers.set('x-request-id', requestId);
  if (options.token) headers.set('Authorization', `Bearer ${options.token}`);

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers, signal });
    const responseRequestId = response.headers.get('x-request-id') || requestId;
    const retryAfterSeconds = Number(response.headers.get('retry-after') || '') || undefined;
    const contentType = response.headers.get('content-type') || '';
    const rawBody = await response.text();
    if (!rawBody.trim()) {
      throw new ApiClientError(response.status || 502, { code: 'backend_deployment_invalid', message: `Backend returned an empty response with HTTP ${response.status}.`, requestId: responseRequestId, retryable: response.status >= 500 || response.status === 404 });
    }
    if (!contentType.toLowerCase().includes('application/json')) {
      const looksHtml = /^\s*<!doctype html|^\s*<html/i.test(rawBody);
      throw new ApiClientError(response.status || 502, { code: 'backend_deployment_invalid', message: looksHtml ? `Backend returned an HTML page instead of JSON with HTTP ${response.status}. Check the backend deployment and API base URL.` : `Backend returned non-JSON content with HTTP ${response.status}.`, requestId: responseRequestId, retryable: response.status >= 500 || response.status === 404 });
    }
    let envelope: ApiEnvelope<T>;
    try {
      envelope = JSON.parse(rawBody) as ApiEnvelope<T>;
    } catch {
      throw new ApiClientError(response.status || 502, { code: 'backend_deployment_invalid', message: `Backend returned malformed JSON with HTTP ${response.status}.`, requestId: responseRequestId, retryable: response.status >= 500 || response.status === 404 });
    }
    if (!envelope || typeof envelope !== 'object' || !('data' in envelope) || !('error' in envelope)) {
      throw new ApiClientError(response.status || 502, { code: 'backend_deployment_invalid', message: `Backend returned an unexpected response schema with HTTP ${response.status}.`, requestId: responseRequestId, retryable: response.status >= 500 || response.status === 404 });
    }
    if (envelope.error) {
      envelope.error.requestId ||= responseRequestId;
      envelope.error.retryAfterSeconds ||= retryAfterSeconds;
    }
    if (!response.ok || envelope.error) {
      throw new ApiClientError(response.status, envelope.error || { code: 'http_error', message: `Request failed with ${response.status}`, requestId: responseRequestId, retryable: response.status >= 500, retryAfterSeconds });
    }
    return envelope.data as T;
  } catch (err: any) {
    if (err instanceof ApiClientError) throw err;
    if (err.name === 'AbortError') throw new ApiClientError(408, { code: 'request_timeout', message: 'The request timed out.', requestId, retryable: true });
    if (err instanceof TypeError) throw new ApiClientError(0, { code: 'network_unavailable', message: 'POSTL could not reach the backend API.', requestId, retryable: true });
    throw err;
  } finally {
    window.clearTimeout(timeout);
  }
}

/** A character limit from the server: 'platform' is the platform's own limit, 'guide' is POSTL's suggested length. */
export interface CharLimit {
  max: number;
  kind: 'platform' | 'guide';
}

export interface GenerationVariant {
  id: string;
  label: string;
  /** Which strategy wrote this variant: 'authority' | 'story' | 'conversion'. */
  strategyId?: string;
  content: string;
  hook?: string;
  CTA?: string;
  hashtags?: Record<string, string[]> | null;
  rationale?: string;
  strategy?: { framework?: string; audienceIntent?: string; contentGoal?: string };
  /** `charLimit` is the limit Platform Fit used; absent on responses cached before spec 003. */
  analysis?: { score: number; label: string; maxScore: number; factors: Array<{ key: string; score: number; max: number; explanation: string }>; charLimit?: CharLimit; disclaimer?: string };
  /** `local` is true only for a provider that runs on this machine (Ollama). */
  provider?: { name: string; model: string; latencyMs: number; finishReason?: string; usage?: unknown; local?: boolean };
  /** Present only when the draft was generated with a brand that has writing samples. */
  voiceMatch?: VoiceMatch;
}

export interface VoiceMatch {
  score: number;
  label: 'sounds-like-you' | 'close' | 'off-voice';
  notes: string[];
  revisionHints: string[];
  avoidHits: string[];
  signatureHits: string[];
  confidence: 'low' | 'medium' | 'high';
  profileVersion: string;
  /** What the score measures, written by the server. */
  measures: string;
}

export interface GenerationResponse {
  requestId: string;
  variants: GenerationVariant[];
  /** Variants that were asked for but did not come back, with the server's reason code. */
  failedVariants?: Array<{ strategyId: string; label: string; code: string }>;
  briefAnalysis: { score: number; status: string; missing: string[]; suggestions: string[] };
  benchmarkTiming: { timezone: string; source: string; recommendation: string; disclaimer: string };
}

export function generatePost(token: string | null, body: Record<string, unknown>, timeoutMs = 150000) {
  return apiRequest<GenerationResponse>('/generate-post', { method: 'POST', token, timeoutMs, body: JSON.stringify(body) });
}

export interface VoiceProfileSummary {
  sampleCount: number;
  confidence: 'low' | 'medium' | 'high';
  signatureWords: string[];
  version: string;
}

/** Compiles the brand's writing samples into a voice profile on the server and stores it on the brand. */
export function compileBrandVoice(token: string | null, brandId: string, timeoutMs = 10000) {
  return apiRequest<{ brandId: string; voiceProfile: VoiceProfileSummary | null; reason: string | null }>(
    `/brands/${encodeURIComponent(brandId)}/voice-profile`,
    { method: 'POST', token, timeoutMs },
  );
}

export function getModels() {
  return apiRequest<{ models: Array<{ id: string; label: string; capabilities: string[]; local: boolean; privacy?: string; provider?: string }>; platforms: Record<string, { label: string; formats: string[]; maxChars: number }>; objectives: string[]; tones: string[] }>('/models');
}

export interface RepurposeAsset {
  output: string;
  content: string;
  hook?: string;
  CTA?: string;
  hashtags?: Record<string, string[]> | null;
  rationale?: string;
  strategy?: { framework?: string };
  analysis?: { score: number; label: string };
  provider?: { name: string; model: string; latencyMs: number };
}

export interface RepurposeResponse {
  requestId: string;
  assets: RepurposeAsset[];
  failed?: Array<{ output: string; code: string; message: string }>;
}

export function repurposeContent(token: string | null, body: Record<string, unknown>, timeoutMs = 240000) {
  return apiRequest<RepurposeResponse>('/repurpose', { method: 'POST', token, timeoutMs, body: JSON.stringify(body) });
}

export function isQuotaExceeded(err: unknown): err is ApiClientError {
  return err instanceof ApiClientError && err.code === 'quota_exceeded';
}

/** HTTP 429 from /generate or /repurpose: say how many runs the plan allows and when it resets. */
function describeQuotaExceeded(err: ApiClientError) {
  const details = (err.details || {}) as { limit?: number };
  const limitText = typeof details.limit === 'number' && details.limit > 0 ? ` (${details.limit} per day)` : '';
  const seconds = err.retryAfterSeconds;
  let reset = 'tomorrow';
  if (seconds && seconds < 3600) reset = `in ${Math.max(1, Math.ceil(seconds / 60))} min`;
  else if (seconds && seconds < 86400) reset = `in about ${Math.ceil(seconds / 3600)} h`;
  return `You've used today's quota${limitText}. It resets ${reset} (midnight UTC).`;
}

/** "in 42 s" for short waits; "in 15 minutes" past 90 s (the per-IP limiter can ask for 900 s). */
function describeRateLimitWait(seconds?: number) {
  if (!seconds || seconds <= 0) return 'in a minute';
  if (seconds <= 90) return `in ${Math.ceil(seconds)} s`;
  const minutes = Math.ceil(seconds / 60);
  return `in ${minutes} minute${minutes === 1 ? '' : 's'}`;
}

/**
 * Spec 015: what the user can do about an error. `choose-brand` keeps its id; its button says
 * "Choose a voice". `contact` carries the request id to show and copy.
 */
export type ApiErrorAction =
  | { type: 'retry'; afterSeconds?: number }
  | { type: 'sign-in' }
  | { type: 'choose-brand' }
  | { type: 'edit-brief' }
  | { type: 'wait-for-quota' }
  | { type: 'contact'; requestId?: string }
  | { type: 'none' };

export interface ExplainedApiError {
  message: string;
  action: ApiErrorAction;
}

// Request fields the user can recognise, for validation errors that name the field (`details[].path`).
const FIELD_NAMES: Record<string, string> = {
  prompt: 'brief',
  topic: 'topic',
  platform: 'platform',
  contentType: 'format',
  tone: 'tone',
  creativity: 'creativity setting',
  variants: 'number of drafts',
  strategies: 'draft styles',
  modelId: 'AI engine',
  objective: 'goal',
  audience: 'audience',
  callToAction: 'call to action',
  brandProfileId: 'voice',
  campaignId: 'campaign',
  sourceText: 'source text',
  sourceType: 'source type',
  outputs: 'platforms to write for',
  message: 'message',
};

function invalidFields(details: unknown): string[] {
  if (!Array.isArray(details)) return [];
  const names = details
    .map((d) => (d && Array.isArray((d as { path?: unknown }).path) ? String((d as { path: unknown[] }).path[0] ?? '') : ''))
    .map((key) => FIELD_NAMES[key])
    .filter((name): name is string => Boolean(name));
  return [...new Set(names)];
}

const listWords = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

const REPURPOSE_TOO_LONG = 'Your source text is over 8,000 characters. Shorten it and try again.';

function describeValidation(err: ApiClientError): ExplainedApiError {
  const details = Array.isArray(err.details) ? (err.details as Array<{ path?: unknown[]; message?: string }>) : [];
  // Repurpose's 8,000-character cap: the server's own sentence, or its detail on sourceText.
  const tooLong = /8,000 characters/.test(err.message || '')
    || details.some((d) => Array.isArray(d.path) && d.path[0] === 'sourceText' && /8,000 characters/.test(d.message || ''));
  if (tooLong) return { message: REPURPOSE_TOO_LONG, action: { type: 'edit-brief' } };
  const fields = invalidFields(err.details);
  const message = fields.length
    ? `POSTL couldn't use the ${listWords(fields)} as entered. Check ${fields.length === 1 ? 'it' : 'them'} and try again.`
    : 'Something in this request was not accepted. Check your brief and settings, then try again.';
  return { message, action: { type: 'edit-brief' } };
}

/** Seconds to wait from `ai_busy` details (retryAfterMs) or the Retry-After header; undefined if unknown. */
function busyWaitSeconds(err: ApiClientError) {
  const ms = Number((err.details as { retryAfterMs?: unknown } | undefined)?.retryAfterMs);
  if (Number.isFinite(ms) && ms > 0) return Math.ceil(ms / 1000);
  if (err.retryAfterSeconds && err.retryAfterSeconds > 0) return Math.ceil(err.retryAfterSeconds);
  return undefined;
}

const contact = (err: ApiClientError, lead: string): ExplainedApiError => ({
  message: err.requestId
    ? `${lead} Try again; if it keeps happening, send us this code: ${err.requestId}.`
    : `${lead} Try again; if it keeps happening, let us know what you were doing.`,
  action: { type: 'contact', requestId: err.requestId },
});

// A setup problem on our side: trying again cannot fix it, so the message does not suggest it.
const contactOnly = (err: ApiClientError, lead: string): ExplainedApiError => ({
  message: err.requestId
    ? `${lead} Send us this code so we can fix it: ${err.requestId}.`
    : `${lead} Let us know so we can fix it.`,
  action: { type: 'contact', requestId: err.requestId },
});

/**
 * Spec 015: a plain message that ends in what to do, and the action a notice can offer.
 * Never shows the server's raw text, an HTTP status or a code name (except the request id).
 */
export function explainApiError(err: unknown): ExplainedApiError {
  if (!(err instanceof ApiClientError)) {
    return { message: "POSTL can't reach its server. Check your internet connection, then try again.", action: { type: 'retry' } };
  }
  switch (err.code) {
    case 'ai_busy':
    case 'ai_rate_limited': {
      const seconds = busyWaitSeconds(err);
      return {
        message: `The free AI is busy. Try again ${describeRateLimitWait(seconds)}.`,
        action: seconds ? { type: 'retry', afterSeconds: seconds } : { type: 'retry' },
      };
    }
    case 'ai_timeout':
    case 'request_timeout':
      return { message: 'The AI took too long to answer. Try again; a shorter brief can help.', action: { type: 'retry' } };
    case 'ai_unavailable':
    case 'ai_provider_unavailable':
    case 'free_models_temporarily_unavailable':
      return { message: "The free AI isn't answering right now. Try again in a minute.", action: { type: 'retry' } };
    case 'quota_exceeded':
      return { message: describeQuotaExceeded(err), action: { type: 'wait-for-quota' } };
    case 'rate_limited': {
      const seconds = err.retryAfterSeconds && err.retryAfterSeconds > 0 ? Math.ceil(err.retryAfterSeconds) : undefined;
      return {
        message: `You're going a little fast. Try again ${describeRateLimitWait(seconds)}.`,
        action: seconds ? { type: 'retry', afterSeconds: seconds } : { type: 'retry' },
      };
    }
    case 'quota_unavailable':
    case 'quota_persistence_failed':
    case 'quota_state_invalid':
      return { message: "POSTL couldn't check your daily allowance. Try again in a minute.", action: { type: 'retry' } };
    case 'backend_configuration_error':
      return contactOnly(err, "POSTL's server can't check your daily allowance because of a setup problem on our side.");
    case 'network_unavailable':
      return { message: "POSTL can't reach its server. Check your internet connection, then try again.", action: { type: 'retry' } };
    case 'auth_missing_token':
    case 'auth_invalid_token':
    case 'authentication_required':
      return { message: 'Your session expired. Sign in again to continue.', action: { type: 'sign-in' } };
    case 'account_initialization_failed':
      return { message: "POSTL couldn't find your account. Sign in again to continue.", action: { type: 'sign-in' } };
    case 'auth_service_unavailable':
      return contact(err, "POSTL can't check sign-ins right now.");
    case 'context_unavailable':
      return { message: "POSTL couldn't load your voice just now. Try again in a moment.", action: { type: 'retry' } };
    case 'brand_not_found':
      return { message: "That voice was not found. It may have been deleted. Choose another voice, or generate without one.", action: { type: 'choose-brand' } };
    case 'campaign_not_found':
      return { message: 'That campaign was deleted. Generate again without it.', action: { type: 'retry' } };
    case 'voice_profile_unavailable':
      return { message: 'Your voice was saved, but its profile could not be built yet. It will be built when you generate with it.', action: { type: 'none' } };
    case 'validation_error':
      return describeValidation(err);
    case 'invalid_platform_format':
      return { message: "That format isn't available for this platform. Pick another format and try again.", action: { type: 'edit-brief' } };
    case 'payload_too_large':
      return { message: 'That is too much text to send at once. Shorten it and try again.', action: { type: 'edit-brief' } };
    case 'account_data_unavailable':
      return { message: "POSTL couldn't reach its data store just now. Trying again is safe.", action: { type: 'retry' } };
    case 'account_delete_incomplete':
      return { message: 'Your POSTL data was deleted, but your sign-in account could not be removed yet. Trying again is safe.', action: { type: 'retry' } };
    case 'service_not_ready':
      return { message: "POSTL's server is still starting. Try again in a minute.", action: { type: 'retry' } };
    case 'api_not_configured':
      return contactOnly(err, "This copy of POSTL isn't set up to reach its server.");
    case 'backend_deployment_invalid':
      return contact(err, "POSTL's server sent a reply it couldn't read.");
    case 'malformed_json':
    case 'unsupported_media_type':
    case 'bad_request':
      return contact(err, "POSTL's server couldn't read this request.");
    case 'internal_error':
    default:
      return contact(err, 'Something went wrong on our side.');
  }
}

export function describeApiError(err: unknown, fallback = "POSTL can't reach its server. Check your internet connection, then try again.") {
  if (!(err instanceof ApiClientError)) return fallback;
  // One wording for every code: explainApiError's message. Only these two differ for their callers.
  switch (err.code) {
    case 'network_unavailable':
      return fallback;
    case 'account_delete_incomplete':
      // Only the delete flow sees this, and it adds its own "pressing Delete again is safe" (Account.tsx).
      return 'Your POSTL data was deleted, but your sign-in account could not be removed yet.';
    default:
      // Spec 015: the plain message with a next step, never the server's raw text.
      return explainApiError(err).message;
  }
}

/** Spec 012: the export is a file, not a { data, error } envelope; errors still come back as an envelope. */
export async function downloadAccountData(token: string | null, timeoutMs = 60000): Promise<{ blob: Blob; filename: string }> {
  const requestId = crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`;
  if (apiConfigError) {
    throw new ApiClientError(503, { code: 'api_not_configured', message: apiConfigError, requestId, retryable: false });
  }
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  const headers = new Headers({ 'x-request-id': requestId });
  if (token) headers.set('Authorization', `Bearer ${token}`);
  try {
    const response = await fetch(`${API_BASE_URL}/account/export`, { method: 'GET', headers, signal: controller.signal, cache: 'no-store' });
    if (!response.ok) {
      let error: NonNullable<ApiEnvelope<unknown>['error']> = { code: 'http_error', message: `Request failed with ${response.status}`, requestId, retryable: response.status >= 500 };
      try {
        const envelope = (await response.json()) as ApiEnvelope<unknown>;
        if (envelope?.error) error = { ...envelope.error, requestId: envelope.error.requestId || requestId };
      } catch {
        // Not JSON: keep the generic error.
      }
      error.retryAfterSeconds ||= Number(response.headers.get('retry-after') || '') || undefined;
      throw new ApiClientError(response.status, error);
    }
    const disposition = response.headers.get('content-disposition') || '';
    const match = /filename="([^"]+)"/.exec(disposition);
    const filename = match?.[1] || `postl-data-${new Date().toISOString().slice(0, 10)}.json`;
    const blob = await response.blob();
    return { blob, filename };
  } catch (err: any) {
    if (err instanceof ApiClientError) throw err;
    if (err?.name === 'AbortError') throw new ApiClientError(408, { code: 'request_timeout', message: 'The download took too long. Try again.', requestId, retryable: true });
    if (err instanceof TypeError) throw new ApiClientError(0, { code: 'network_unavailable', message: 'POSTL could not reach the backend API.', requestId, retryable: true });
    throw err;
  } finally {
    window.clearTimeout(timeout);
  }
}

export interface AccountDeleteResult {
  deleted: Record<'posts' | 'brands' | 'campaigns' | 'feedback' | 'usageQuotas' | 'users', number>;
  authDeleted: boolean;
}

/** The server requires exactly this confirm string; the user types DELETE in the dialog. */
export const ACCOUNT_DELETE_CONFIRM = 'DELETE MY ACCOUNT';

export function deleteAccount(token: string | null, timeoutMs = 120000) {
  return apiRequest<AccountDeleteResult>('/account/delete', { method: 'POST', token, timeoutMs, body: JSON.stringify({ confirm: ACCOUNT_DELETE_CONFIRM }) });
}

export function sendFeedback(token: string | null, body: { type: 'like' | 'dislike' | 'bug' | 'idea' | 'general'; message?: string; rating?: number; variantId?: string; requestId?: string }) {
  return apiRequest<{ id: string; accepted: boolean }>('/feedback', { method: 'POST', token, timeoutMs: 15000, body: JSON.stringify(body) });
}
