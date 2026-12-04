// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { contentTypeFor, createServer, headersFromVercelConfig } from './serve-dist.mjs';

// Spec 009: the local server that serves dist/ with the vercel.json headers and proxies /api.

const vercel = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../vercel.json'), 'utf8'));
const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

function tempDist(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'postl-serve-'));
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
  fs.writeFileSync(path.join(dir, 'assets', 'app.js'), 'console.log(1)');
  fs.writeFileSync(path.join(dir, 'assets', 'app.css'), 'body{}');
  const outside = path.join(path.dirname(dir), 'postl-serve-outside.txt');
  fs.writeFileSync(outside, 'outside');
  cleanups.push(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outside, { force: true });
  });
  return dir;
}

function stop(server: http.Server): Promise<void> {
  server.closeAllConnections();
  return new Promise<void>((resolve) => server.close(() => resolve()));
}

async function listen(server: http.Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => stop(server));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe('headersFromVercelConfig', () => {
  it('sends every vercel.json header except HSTS, with the CSP unchanged', () => {
    const { sent, omitted } = headersFromVercelConfig(vercel);
    expect(omitted.map((h: { key: string }) => h.key)).toEqual(['Strict-Transport-Security']);
    const all = vercel.headers[0].headers.filter((h: { key: string }) => h.key !== 'Strict-Transport-Security');
    expect(sent).toEqual(all);
  });

  it('refuses a source pattern other than /(.*), naming it', () => {
    expect(() => headersFromVercelConfig({ headers: [{ source: '/assets/(.*)', headers: [] }] })).toThrow(/headers\[\]\.source "\/assets\/\(\.\*\)"/);
    expect(() => headersFromVercelConfig({ rewrites: [{ source: '/app', destination: '/index.html' }] })).toThrow(/rewrites\[\]\.source "\/app"/);
  });
});

describe('contentTypeFor', () => {
  it('maps the build output types', () => {
    expect(contentTypeFor('a/index.html')).toMatch(/^text\/html/);
    expect(contentTypeFor('a/x.js')).toMatch(/^text\/javascript/);
    expect(contentTypeFor('a/x.css')).toMatch(/^text\/css/);
    expect(contentTypeFor('a/x.woff2')).toBe('font/woff2');
  });
});

describe('createServer', () => {
  it('serves files and the SPA fallback with the headers, proxies /api, and 502s when the backend is down', async () => {
    const dist = tempDist();
    const seen: { method?: string; url?: string; auth?: string; origin?: string; body?: string }[] = [];
    const backend = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, origin: req.headers.origin, body });
        res.writeHead(req.url === '/api/missing' ? 404 : 200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ data: { status: 'ok' }, error: null }));
      });
    });
    const backendUrl = await listen(backend);
    const { sent } = headersFromVercelConfig(vercel);
    const base = await listen(createServer({ distDir: dist, headers: sent, apiTarget: backendUrl }));

    const page = await fetch(`${base}/dashboard`);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toMatch(/^text\/html/);
    expect(await page.text()).toContain('id="root"');
    for (const { key, value } of sent) expect(page.headers.get(key)).toBe(value);
    expect(page.headers.get('strict-transport-security')).toBeNull();

    const js = await fetch(`${base}/assets/app.js`);
    expect(js.headers.get('content-type')).toMatch(/^text\/javascript/);
    expect(js.headers.get('content-security-policy-report-only')).toBe(sent.find((h: { key: string }) => h.key === 'Content-Security-Policy-Report-Only').value);
    expect(await js.text()).toBe('console.log(1)');

    // No path traversal out of dist/: falls back to index.html.
    const traversal = await fetch(`${base}/..%2fpostl-serve-outside.txt`);
    expect(await traversal.text()).toContain('id="root"');

    const health = await fetch(`${base}/api/health?x=1`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ data: { status: 'ok' }, error: null });

    const post = await fetch(`${base}/api/generate`, {
      method: 'POST',
      headers: { authorization: 'Bearer t', origin: 'http://127.0.0.1:3005', 'content-type': 'application/json' },
      body: '{"a":1}',
    });
    expect(post.status).toBe(200);
    expect(seen.at(-1)).toEqual({ method: 'POST', url: '/api/generate', auth: 'Bearer t', origin: 'http://127.0.0.1:3005', body: '{"a":1}' });
    expect(seen[0].url).toBe('/api/health?x=1');
    expect((await fetch(`${base}/api/missing`)).status).toBe(404);

    await stop(backend);
    const down = await fetch(`${base}/api/health`);
    expect(down.status).toBe(502);
    const body = await down.json();
    expect(body.data).toBeNull();
    expect(body.error.code).toBe('backend_unavailable');
  });
});
