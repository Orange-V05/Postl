// @vitest-environment node
import assert from 'node:assert/strict';
import { afterAll, afterEach, beforeAll, describe, test, vi } from 'vitest';

// Spec 009: POST /api/csp-report through the real app (createApp), with Firebase Admin stubbed out.
vi.mock('../src/config/firebaseAdmin.js', async (importOriginal) => ({
  ...(await importOriginal()),
  initializeFirebaseAdmin: () => ({ initialized: false }),
  getFirebaseAdmin: () => null,
  getFirebaseFirestore: () => null,
}));

const { createApp } = await import('../src/app.js');
const { CSP_REPORT_RATE_MAX } = await import('../src/routes/cspReport.routes.js');
const { reduceBlockedUri, reduceDocumentUri, summarizeCspReports } = await import('../src/services/security/cspReport.service.js');

let server;
let base;
beforeAll(async () => {
  await new Promise((resolve) => { server = createApp().listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));

let warnSpy;
afterEach(() => warnSpy?.mockRestore());
function captureWarnings() {
  const lines = [];
  warnSpy = vi.spyOn(console, 'warn').mockImplementation((line) => { lines.push(String(line)); });
  return lines;
}
const cspLines = (lines) => lines.map((l) => JSON.parse(l)).filter((l) => l.scope === 'csp-report');

let ipCounter = 0;
// Each test uses its own client IP (trust proxy 1) so the per-IP limit of one test does not affect another.
const send = (body, contentType, ip = `203.0.113.${++ipCounter}`) => fetch(`${base}/api/csp-report`, {
  method: 'POST',
  headers: { 'content-type': contentType, 'x-forwarded-for': ip, origin: 'https://postl.vercel.app' },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

const legacyReport = {
  'csp-report': {
    'document-uri': 'https://postl.vercel.app/dashboard?brand=secret#frag',
    referrer: 'https://postl.vercel.app/login?email=a@b.c',
    'violated-directive': "script-src-elem 'self' https://www.googletagmanager.com",
    'effective-directive': 'script-src-elem',
    'original-policy': "default-src 'self'",
    'blocked-uri': 'https://evil.example.com/x.js?token=abc',
    disposition: 'report',
    'script-sample': 'alert(document.cookie)',
    'status-code': 200,
  },
};

describe('POST /api/csp-report', () => {
  test('application/csp-report: 204, one log line with only the reduced fields', async () => {
    const lines = captureWarnings();
    const res = await send(legacyReport, 'application/csp-report');
    assert.equal(res.status, 204);
    const logged = cspLines(lines);
    assert.equal(logged.length, 1);
    const { ts, level, scope, message, ...fields } = logged[0];
    assert.equal(message, 'CSP violation');
    assert.deepEqual(fields, {
      violatedDirective: 'script-src-elem',
      effectiveDirective: 'script-src-elem',
      blocked: 'https://evil.example.com',
      documentPath: '/dashboard',
      disposition: 'report',
    });
    const raw = lines.join('\n');
    for (const leak of ['secret', 'token=abc', 'cookie', 'email', '203.0.113', 'frag']) assert.ok(!raw.includes(leak), `log leaked ${leak}`);
  });

  test('application/reports+json: one line per csp-violation report, other report types ignored', async () => {
    const lines = captureWarnings();
    const res = await send([
      { type: 'csp-violation', url: 'https://postl.vercel.app/history?x=1', body: { documentURL: 'https://postl.vercel.app/history?x=1', effectiveDirective: 'style-src-elem', blockedURL: 'inline', disposition: 'report' } },
      { type: 'csp-violation', body: { documentURL: 'https://postl.vercel.app/', effectiveDirective: 'img-src', blockedURL: 'data:image/png;base64,AAAA', disposition: 'enforce' } },
      { type: 'deprecation', body: { id: 'x' } },
    ], 'application/reports+json');
    assert.equal(res.status, 204);
    const logged = cspLines(lines).map(({ ts, level, scope, message, ...f }) => f);
    assert.deepEqual(logged, [
      { violatedDirective: 'style-src-elem', effectiveDirective: 'style-src-elem', blocked: 'inline', documentPath: '/history', disposition: 'report' },
      { violatedDirective: 'img-src', effectiveDirective: 'img-src', blocked: 'data', documentPath: '/', disposition: 'enforce' },
    ]);
  });

  test('other content types get 415 and log nothing; application/json is not accepted here', async () => {
    const lines = captureWarnings();
    for (const type of ['application/json', 'text/plain']) {
      const res = await send(legacyReport, type);
      assert.equal(res.status, 415);
      assert.equal((await res.json()).error.code, 'unsupported_media_type');
    }
    assert.equal(cspLines(lines).length, 0);
  });

  test('bodies over 16 kb get 413', async () => {
    const big = { 'csp-report': { ...legacyReport['csp-report'], 'script-sample': 'x'.repeat(17 * 1024) } };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await send(big, 'application/csp-report');
    assert.equal(res.status, 413);
    vi.mocked(console.error).mockRestore();
  });

  test('needs no auth, answers the CORS preflight, and is rate limited per IP', async () => {
    const preflight = await fetch(`${base}/api/csp-report`, {
      method: 'OPTIONS',
      headers: { origin: 'https://postl.vercel.app', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
    assert.match(preflight.headers.get('access-control-allow-headers') || '', /content-type/i);

    captureWarnings();
    const ip = '198.51.100.7';
    for (let i = 0; i < CSP_REPORT_RATE_MAX; i += 1) {
      assert.equal((await send(legacyReport, 'application/csp-report', ip)).status, 204);
    }
    assert.equal((await send(legacyReport, 'application/csp-report', ip)).status, 429);
    // Another IP is not affected.
    assert.equal((await send(legacyReport, 'application/csp-report', '198.51.100.8')).status, 204);
  });

  test('the JSON-only rule still applies to every other route', async () => {
    const res = await fetch(`${base}/api/generate-post`, { method: 'POST', headers: { 'content-type': 'application/csp-report' }, body: '{}' });
    assert.equal(res.status, 415);
  });
});

describe('report reduction', () => {
  test('blocked URIs become origins or keywords; document URIs become paths', () => {
    assert.equal(reduceBlockedUri('eval'), 'eval');
    assert.equal(reduceBlockedUri('inline'), 'inline');
    assert.equal(reduceBlockedUri('blob:https://postl.vercel.app/uuid'), 'blob');
    assert.equal(reduceBlockedUri('wss://x.example.com/socket?k=1'), 'wss://x.example.com');
    assert.equal(reduceBlockedUri(''), 'none');
    assert.equal(reduceBlockedUri('not a url'), 'other');
    assert.equal(reduceDocumentUri('https://postl.vercel.app/a/b?q=1#h'), '/a/b');
    assert.equal(reduceDocumentUri('garbage'), null);
  });

  test('ignores malformed bodies and caps reports per request', () => {
    assert.deepEqual(summarizeCspReports(null), []);
    assert.deepEqual(summarizeCspReports({ foo: 1 }), []);
    const many = Array.from({ length: 50 }, () => ({ type: 'csp-violation', body: { effectiveDirective: 'img-src', blockedURL: 'https://a.example' } }));
    assert.equal(summarizeCspReports(many).length, 20);
    // A directive that is not a plain name is dropped rather than logged.
    assert.equal(summarizeCspReports({ 'csp-report': { 'violated-directive': '<script>' } })[0].violatedDirective, null);
  });
});
