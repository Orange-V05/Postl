import { ApiClientError, apiRequest, deleteAccount, describeApiError, downloadAccountData, isQuotaExceeded } from './client';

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
