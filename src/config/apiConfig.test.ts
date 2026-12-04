import { describe, expect, it } from 'vitest';
import { validateApiBaseUrl } from './apiConfig';

describe('validateApiBaseUrl', () => {
  it('uses same-origin /api only in development when unset', () => {
    expect(validateApiBaseUrl('', false)).toMatchObject({ ready: true, baseUrl: '/api', code: 'ok' });
  });

  it('requires an explicit production backend URL when unset', () => {
    expect(validateApiBaseUrl('', true)).toMatchObject({ ready: false, code: 'missing' });
  });

  it('spec 009: a production build accepts same-origin /api only with VITE_ALLOW_RELATIVE_API=true', () => {
    // Without the opt-in (every Vercel build), production validation is unchanged.
    expect(validateApiBaseUrl('', true, false)).toMatchObject({ ready: false, code: 'missing' });
    expect(validateApiBaseUrl('/api', true, false)).toMatchObject({ ready: false, code: 'invalid_url' });
    // With it (scripts/serve-dist.mjs --build), the empty default and a relative path become /api.
    expect(validateApiBaseUrl('', true, true)).toMatchObject({ ready: true, baseUrl: '/api', code: 'ok' });
    expect(validateApiBaseUrl('/api/', true, true)).toMatchObject({ ready: true, baseUrl: '/api', code: 'ok' });
    // It does not loosen absolute URLs: localhost and plain http are still refused.
    expect(validateApiBaseUrl('http://localhost:4000', true, true)).toMatchObject({ ready: false, code: 'localhost_in_production' });
    expect(validateApiBaseUrl('http://api.example.com', true, true)).toMatchObject({ ready: false, code: 'insecure_url' });
  });

  it('requires HTTPS in production', () => {
    expect(validateApiBaseUrl('http://api.example.com', true)).toMatchObject({ ready: false, code: 'insecure_url' });
  });

  it('rejects localhost in production', () => {
    expect(validateApiBaseUrl('https://localhost:4000/', true)).toMatchObject({ ready: false, code: 'localhost_in_production' });
  });

  it('appends exactly one /api segment for valid backend origins', () => {
    expect(validateApiBaseUrl('https://postl.onrender.com///', true)).toMatchObject({ ready: true, baseUrl: 'https://postl.onrender.com/api', code: 'ok' });
  });

  it('preserves a single /api segment', () => {
    expect(validateApiBaseUrl('https://postl.onrender.com/api/', true)).toMatchObject({ ready: true, baseUrl: 'https://postl.onrender.com/api', code: 'ok' });
  });

  it('rejects duplicated /api segments', () => {
    expect(validateApiBaseUrl('https://postl.onrender.com/api/api', true)).toMatchObject({ ready: false, code: 'duplicate_api_prefix' });
  });

  it('prevents localhost production URLs even with /api', () => {
    expect(validateApiBaseUrl('https://127.0.0.1:4000/api', true)).toMatchObject({ ready: false, code: 'localhost_in_production' });
  });
});
