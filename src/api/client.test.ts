import { ApiClientError, apiRequest, deleteAccount, describeApiError, downloadAccountData, explainApiError, isQuotaExceeded } from './client';

const jsonHeaders = { 'content-type': 'application/json' };

describe('api client', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('downloadAccountData sends the token and returns the file with its server filename', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"format":"postl-export"}', {
      status: 200,
      headers: { ...jsonHeaders, 'content-disposition': 'attachment; filename="postl-data-2026-12-04.json"' },
    }) as any);
    const { blob, filename } = await downloadAccountData('token-1');
    expect(filename).toBe('postl-data-2026-12-04.json');
    expect(await blob.text()).toBe('{"format":"postl-export"}');
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/account\/export$/);
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer token-1');
  });

  it('downloadAccountData turns an error envelope into an ApiClientError', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: null, error: { code: 'rate_limited', message: 'Slow down', retryable: true } }), {
      status: 429,
      headers: { ...jsonHeaders, 'retry-after': '42' },
    }) as any);
    await expect(downloadAccountData('token-1')).rejects.toMatchObject({ code: 'rate_limited', status: 429, retryAfterSeconds: 42 });
  });

  it('deleteAccount sends the fixed confirm string and nothing else', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: { deleted: {}, authDeleted: true }, error: null }), { status: 200, headers: jsonHeaders }) as any);
    await deleteAccount('token-1');
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/account\/delete$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ confirm: 'DELETE MY ACCOUNT' });
  });

  it('returns data from successful envelopes', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: { ok: true }, error: null }), { status: 200, headers: jsonHeaders }) as any);
    await expect(apiRequest('/health')).resolves.toEqual({ ok: true });
  });

  it('normalizes API errors', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: null, error: { code: 'bad', message: 'Nope', requestId: 'r1', retryable: false } }), { status: 400, headers: jsonHeaders }) as any);
    await expect(apiRequest('/bad')).rejects.toBeInstanceOf(ApiClientError);
  });

  it('normalizes network failures with a request id', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed')) as any;
    await expect(apiRequest('/offline')).rejects.toMatchObject({
      code: 'network_unavailable',
      status: 0,
      retryable: true,
    });
  });

  it('uses backend request id and retry metadata when present', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: null, error: { code: 'quota_exceeded', message: 'Daily quota reached.', retryable: false, retryAfterSeconds: 120 } }), {
      status: 429,
      headers: { ...jsonHeaders, 'x-request-id': 'backend-rid', 'retry-after': '120' },
    }) as any);
    await expect(apiRequest('/quota')).rejects.toMatchObject({
      code: 'quota_exceeded',
      requestId: 'backend-rid',
      retryAfterSeconds: 120,
    });
  });

  it('describes the per-user rate limit with the wait, and keeps the daily quota text', async () => {
    const limited = new ApiClientError(429, { code: 'rate_limited', message: 'server text', retryable: true, retryAfterSeconds: 42 });
    expect(describeApiError(limited)).toBe("You're going a little fast. Try again in 42 s.");
    expect(describeApiError(new ApiClientError(429, { code: 'rate_limited', message: 'server text', retryable: true }))).toBe("You're going a little fast. Try again in a minute.");
    expect(isQuotaExceeded(limited)).toBe(false);
    const wait = (retryAfterSeconds: number) => describeApiError(new ApiClientError(429, { code: 'rate_limited', message: 'x', retryAfterSeconds }));
    expect(wait(90)).toBe("You're going a little fast. Try again in 90 s.");
    expect(wait(900)).toBe("You're going a little fast. Try again in 15 minutes.");
    expect(wait(91)).toBe("You're going a little fast. Try again in 2 minutes.");

    const quota = new ApiClientError(429, { code: 'quota_exceeded', message: 'Daily quota reached.', retryable: false, retryAfterSeconds: 120, details: { limit: 25 } });
    expect(describeApiError(quota)).toBe("You've used today's quota (25 per day). It resets in 2 min (midnight UTC).");
    expect(isQuotaExceeded(quota)).toBe(true);
  });

  it('reads Retry-After from the header for a rate_limited reply', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: null, error: { code: 'rate_limited', message: 'Slow down.', retryable: true } }), {
      status: 429,
      headers: { ...jsonHeaders, 'retry-after': '17' },
    }) as any);
    const err = await apiRequest('/generate-post').catch((e) => e);
    expect(describeApiError(err)).toBe("You're going a little fast. Try again in 17 s.");
  });

  describe('explainApiError (spec 015)', () => {
    // Every code the app can show: the ones listed in spec 015, the ones describeApiError already mapped,
    // and the codes added since (account, ai_rate_limited).
    const CODES = [
      'ai_provider_unavailable', 'authentication_required', 'auth_service_unavailable', 'context_unavailable',
      'brand_not_found', 'campaign_not_found', 'invalid_platform_format', 'validation_error', 'quota_unavailable',
      'quota_persistence_failed', 'quota_state_invalid', 'voice_profile_unavailable', 'rate_limited', 'payload_too_large',
      'malformed_json', 'internal_error', 'api_not_configured', 'backend_deployment_invalid',
      'ai_timeout', 'request_timeout', 'ai_unavailable', 'free_models_temporarily_unavailable', 'ai_busy', 'ai_rate_limited',
      'quota_exceeded', 'network_unavailable', 'auth_missing_token', 'auth_invalid_token', 'account_initialization_failed',
      'account_data_unavailable', 'account_delete_incomplete', 'service_not_ready', 'unsupported_media_type', 'bad_request',
      'http_error', 'something_new',
    ];
    const ACTIONS = ['retry', 'sign-in', 'choose-brand', 'edit-brief', 'wait-for-quota', 'contact', 'none'];

    it.each(CODES)('%s: a plain message with a next step and a defined action', (code) => {
      const err = new ApiClientError(503, { code, message: `raw server text for ${code} with HTTP 503`, requestId: 'req-9', retryable: true });
      const { message, action } = explainApiError(err);
      expect(message.trim().length).toBeGreaterThan(10);
      expect(message).not.toContain(code);
      expect(message).not.toMatch(/undefined|HTTP|raw server text/);
      expect(message).not.toMatch(/\bbrand/i);
      expect(ACTIONS).toContain(action.type);
    });

    it('ai_busy with retryAfterMs 40000 says "40 s" and retries after 40 seconds', () => {
      const err = new ApiClientError(503, { code: 'ai_busy', message: 'Pollinations said no', retryable: true, details: { retryAfterMs: 40000 } });
      const { message, action } = explainApiError(err);
      expect(message).toContain('40 s');
      expect(action).toEqual({ type: 'retry', afterSeconds: 40 });
      // Without a wait from the server it says "in a minute" and does not invent a countdown.
      const unknown = explainApiError(new ApiClientError(503, { code: 'ai_busy', message: 'x' }));
      expect(unknown.message).toContain('in a minute');
      expect(unknown.action).toEqual({ type: 'retry' });
    });

    it('an unknown code shows the request id and offers contact', () => {
      const { message, action } = explainApiError(new ApiClientError(500, { code: 'weird_thing', message: 'Stack: at foo()', requestId: 'abc' }));
      expect(message).toContain('abc');
      expect(message).not.toContain('Stack');
      expect(action).toEqual({ type: 'contact', requestId: 'abc' });
    });

    it('maps sessions to sign-in, a missing voice to choose-brand, and keeps the quota reset time', () => {
      expect(explainApiError(new ApiClientError(401, { code: 'auth_invalid_token', message: 'x' })).action.type).toBe('sign-in');
      const voice = explainApiError(new ApiClientError(404, { code: 'brand_not_found', message: 'x' }));
      expect(voice.message).toMatch(/^That voice was not found/);
      expect(voice.action.type).toBe('choose-brand');
      const quota = explainApiError(new ApiClientError(429, { code: 'quota_exceeded', message: 'x', retryAfterSeconds: 120, details: { limit: 25 } }));
      expect(quota.message).toBe("You've used today's quota (25 per day). It resets in 2 min (midnight UTC).");
      expect(quota.action.type).toBe('wait-for-quota');
      const limited = explainApiError(new ApiClientError(429, { code: 'rate_limited', message: 'x', retryAfterSeconds: 900 }));
      expect(limited.message).toBe("You're going a little fast. Try again in 15 minutes.");
      expect(limited.action).toEqual({ type: 'retry', afterSeconds: 900 });
    });

    it('validation errors name the field, and Repurpose says its 8,000-character cap', () => {
      const generate = explainApiError(new ApiClientError(400, { code: 'validation_error', message: 'Generation request is invalid.', details: [{ path: ['prompt'], message: '"prompt" is required' }, { path: ['tone'], message: 'x' }] }));
      expect(generate.message).toContain('brief and tone');
      expect(generate.action.type).toBe('edit-brief');
      const tooLong = 'Your source text is over 8,000 characters. Shorten it and try again.';
      // With details (dev) and without (production strips them; the message is the server's own sentence).
      expect(explainApiError(new ApiClientError(400, { code: 'validation_error', message: tooLong, details: [{ path: ['sourceText'], message: tooLong }] })).message).toBe(tooLong);
      expect(explainApiError(new ApiClientError(400, { code: 'validation_error', message: tooLong })).message).toBe(tooLong);
      expect(explainApiError(new ApiClientError(400, { code: 'validation_error', message: 'Repurpose request is invalid.' })).message).toMatch(/Check your brief/);
    });

    it('setup problems offer contact with the request id, never "Try again"', () => {
      for (const code of ['backend_configuration_error', 'api_not_configured']) {
        const { message, action } = explainApiError(new ApiClientError(503, { code, message: 'x', requestId: 'rid-7' }));
        expect(action).toEqual({ type: 'contact', requestId: 'rid-7' });
        expect(message).toContain('rid-7');
        expect(message).not.toMatch(/try again/i);
      }
    });

    it('a non-API error is a connection problem with retry', () => {
      expect(explainApiError(new TypeError('Failed to fetch'))).toEqual({ message: expect.stringContaining("can't reach"), action: { type: 'retry' } });
    });

    it('describeApiError uses explainApiError\'s wording and never the server\'s raw text', () => {
      const e = (code: string, extra: Record<string, unknown> = {}) => new ApiClientError(503, { code, message: 'raw', ...extra });
      for (const code of ['ai_timeout', 'ai_unavailable', 'ai_busy', 'auth_invalid_token', 'quota_exceeded', 'rate_limited', 'brand_not_found']) {
        expect(describeApiError(e(code))).toBe(explainApiError(e(code)).message);
        expect(describeApiError(e(code))).not.toMatch(/raw|AI engine/);
      }
      expect(describeApiError(e('ai_busy', { details: { retryAfterMs: 40000 } }))).toBe('The free AI is busy. Try again in 40 s.');
      expect(describeApiError(e('auth_invalid_token'))).toBe('Your session expired. Sign in again to continue.');
      expect(describeApiError(e('network_unavailable'), 'fallback')).toBe('fallback');
      expect(describeApiError(e('internal_error', { requestId: 'abc' }))).toContain('abc');
      expect(describeApiError(e('internal_error'))).not.toBe('raw');
    });
  });

  it('reports HTML backend pages as deployment invalid', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('<html>not found</html>', { status: 404, headers: { 'content-type': 'text/html' } }) as any);
    await expect(apiRequest('/models')).rejects.toMatchObject({
      code: 'backend_deployment_invalid',
      status: 404,
      retryable: true,
    });
  });

  it('reports malformed JSON as deployment invalid', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{ nope', { status: 502, headers: jsonHeaders }) as any);
    await expect(apiRequest('/models')).rejects.toMatchObject({
      code: 'backend_deployment_invalid',
      status: 502,
      retryable: true,
    });
  });
});
