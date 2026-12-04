// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Spec 009: the headers Vercel sends with the app shell and assets. A change that drops a header or an
// origin the app needs, or that loosens script-src, fails here before it reaches production.

type HeaderRule = { source: string; headers: { key: string; value: string }[] };
const vercel = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../vercel.json'), 'utf8')) as {
  headers?: HeaderRule[];
  rewrites?: { source: string; destination: string }[];
};

const rule = (vercel.headers || []).find((r) => r.source === '/(.*)');
const header = (name: string) => rule?.headers.find((h) => h.key.toLowerCase() === name.toLowerCase())?.value;

function parseCsp(value: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const part of value.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/).filter(Boolean);
    if (name) directives.set(name.toLowerCase(), sources);
  }
  return directives;
}

describe('vercel.json security headers', () => {
  it('applies one header rule to every path, next to the SPA rewrite', () => {
    expect(rule).toBeDefined();
    expect(vercel.rewrites).toEqual([{ source: '/(.*)', destination: '/index.html' }]);
  });

  it('sends every required header with the agreed value', () => {
    expect(header('Strict-Transport-Security')).toBe('max-age=63072000; includeSubDomains');
    expect(header('Strict-Transport-Security')).not.toMatch(/preload/);
    expect(header('X-Content-Type-Options')).toBe('nosniff');
    expect(header('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(header('X-Frame-Options')).toBe('DENY');
    expect(header('Cross-Origin-Opener-Policy')).toBe('same-origin-allow-popups');
    const permissions = header('Permissions-Policy') || '';
    for (const feature of ['camera=()', 'microphone=()', 'geolocation=()', 'payment=()', 'usb=()', 'clipboard-write=(self)']) {
      expect(permissions).toContain(feature);
    }
  });

  // Report-Only until a clean report window on Render; then rename the header (DEPLOYMENT.md).
  // X-Frame-Options DENY carries clickjacking protection meanwhile (frame-ancestors is ignored in Report-Only).
  it('sends the CSP as Report-Only for now, with no enforcing CSP header yet', () => {
    expect(header('Content-Security-Policy-Report-Only')).toBeTruthy();
    expect(header('Content-Security-Policy')).toBeUndefined();
  });

  const cspValue = header('Content-Security-Policy-Report-Only') || '';
  const csp = parseCsp(cspValue);

  it('reports violations to the backend by report-uri and report-to', () => {
    expect(csp.get('report-uri')).toEqual(['https://postl.onrender.com/api/csp-report']);
    expect(csp.get('report-to')).toEqual(['csp-endpoint']);
    expect(header('Reporting-Endpoints')).toBe('csp-endpoint="https://postl.onrender.com/api/csp-report"');
  });
  const sources = (name: string) => csp.get(name) || [];

  it('keeps script-src tight: no unsafe-eval, no unsafe-inline, no wildcard or scheme-only source', () => {
    const scripts = sources('script-src');
    // apis.google.com: Firebase Auth's gapi iframe loader, which runs on every page (qa-user found it under Report-Only).
    expect(scripts).toEqual(["'self'", 'https://apis.google.com', 'https://www.googletagmanager.com']);
    expect(cspValue).not.toContain("'unsafe-eval'");
    for (const source of scripts) {
      expect(source).not.toContain('*');
      expect(['https:', 'http:', 'data:', 'blob:', "'unsafe-inline'"]).not.toContain(source);
    }
    // default-src is the fallback for script-src elem/attr variants, so it must be tight too.
    expect(sources('default-src')).toEqual(["'self'"]);
  });

  it('locks down framing, plugins, base and forms', () => {
    expect(sources('frame-ancestors')).toEqual(["'none'"]);
    expect(sources('object-src')).toEqual(["'none'"]);
    expect(sources('base-uri')).toEqual(["'self'"]);
    expect(sources('form-action')).toEqual(["'self'"]);
    // Would break the local http:// test server (scripts/serve-dist.mjs); HSTS covers production.
    expect(csp.has('upgrade-insecure-requests')).toBe(false);
  });

  it('allows every origin the app uses (spec 009 table)', () => {
    const connect = sources('connect-src');
    for (const origin of [
      "'self'",
      'https://postl.onrender.com', // Render API (VITE_API_BASE_URL)
      'https://identitytoolkit.googleapis.com', // Firebase Auth REST
      'https://securetoken.googleapis.com', // Firebase token refresh
      'https://firestore.googleapis.com', // Firestore WebChannel over HTTPS
      'https://firebase.googleapis.com', // Analytics config
      'https://firebaseinstallations.googleapis.com', // Analytics installations
      'https://*.google-analytics.com',
      'https://*.analytics.google.com',
      'https://*.googletagmanager.com',
    ]) {
      expect(connect).toContain(origin);
    }
    expect(sources('style-src')).toEqual(expect.arrayContaining(["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com']));
    expect(sources('font-src')).toEqual(expect.arrayContaining(["'self'", 'https://fonts.gstatic.com']));
    expect(sources('img-src')).toEqual(expect.arrayContaining(["'self'", 'data:', 'blob:', 'https://*.google-analytics.com', 'https://*.googletagmanager.com']));
    expect(sources('frame-src')).toEqual(['https://postl-0.firebaseapp.com']);
  });

  it('has no source anywhere that allows any host', () => {
    for (const [, list] of csp) {
      expect(list).not.toContain('*');
      expect(list).not.toContain('https:');
      expect(list).not.toContain('http:');
    }
  });
});
