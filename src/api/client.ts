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

export function describeApiError(err: unknown, fallback = 'POSTL could not reach the backend. Check that the API server is running.') {
  if (!(err instanceof ApiClientError)) return fallback;
  switch (err.code) {
    case 'ai_timeout':
    case 'request_timeout':
      return 'The AI engine took too long to answer. Try again, or shorten the brief.';
    case 'ai_unavailable':
    case 'free_models_temporarily_unavailable':
      return 'The AI engine is busy right now. Try again in a moment.';
    case 'ai_busy':
      return err.message || 'The free AI engine allows one reply about every 45 seconds. Try again shortly.';
    case 'quota_exceeded':
      return describeQuotaExceeded(err);
    case 'rate_limited':
      // A short burst limit (per user, or the global per-IP one), not the daily quota (see isQuotaExceeded).
      return `You're going a little fast. Try again ${describeRateLimitWait(err.retryAfterSeconds)}.`;
    case 'network_unavailable':
      return fallback;
    case 'auth_missing_token':
    case 'auth_invalid_token':
      return 'Your session expired. Sign in again to continue.';
    default:
      return err.message || `Request failed (${err.code})`;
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
