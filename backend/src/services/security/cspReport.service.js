// Spec 009: reduce browser CSP violation reports to a few fields that are safe to log.
// Kept: violated directive, effective directive, blocked URI as an origin (or a keyword such as
// 'inline'), document URI as a path, and disposition. Dropped: query strings, fragments, full URLs,
// script samples, line numbers, user agents. The caller never logs IPs or user ids.

export const CSP_REPORT_CONTENT_TYPES = ['application/csp-report', 'application/reports+json'];
export const MAX_REPORTS_PER_REQUEST = 20;

const DIRECTIVE = /^[a-z][a-z-]{0,39}$/;
const BLOCKED_KEYWORDS = new Set(['inline', 'eval', 'wasm-eval', 'data', 'blob', 'self', 'trusted-types-policy', 'trusted-types-sink']);

function directive(value) {
  if (typeof value !== 'string') return null;
  // report-uri reports may carry the whole directive ("script-src 'self' https://x"); keep the name.
  const name = value.trim().split(/\s+/)[0].toLowerCase();
  return DIRECTIVE.test(name) ? name : null;
}

export function reduceBlockedUri(value) {
  if (typeof value !== 'string' || !value.trim()) return 'none';
  const raw = value.trim().toLowerCase();
  if (BLOCKED_KEYWORDS.has(raw)) return raw;
  if (raw.startsWith('data:')) return 'data';
  if (raw.startsWith('blob:')) return 'blob';
  try {
    const url = new URL(value.trim());
    if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'wss:' || url.protocol === 'ws:') return url.origin;
    return url.protocol.replace(/:$/, '').slice(0, 20);
  } catch {
    return 'other';
  }
}

export function reduceDocumentUri(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    return new URL(value.trim()).pathname.slice(0, 200);
  } catch {
    return null;
  }
}

function disposition(value) {
  return value === 'enforce' || value === 'report' ? value : null;
}

/** One summary per report. `body` is the parsed JSON of either supported content type. */
export function summarizeCspReports(body) {
  const summaries = [];
  // application/csp-report (report-uri): { "csp-report": { "violated-directive": ..., ... } }
  if (body && typeof body === 'object' && !Array.isArray(body) && body['csp-report'] && typeof body['csp-report'] === 'object') {
    const r = body['csp-report'];
    summaries.push({
      violatedDirective: directive(r['violated-directive']),
      effectiveDirective: directive(r['effective-directive']) || directive(r['violated-directive']),
      blocked: reduceBlockedUri(r['blocked-uri']),
      documentPath: reduceDocumentUri(r['document-uri']),
      disposition: disposition(r.disposition),
    });
  }
  // application/reports+json (report-to): [{ type: "csp-violation", body: { effectiveDirective, ... } }]
  if (Array.isArray(body)) {
    for (const report of body.slice(0, MAX_REPORTS_PER_REQUEST)) {
      if (!report || report.type !== 'csp-violation' || !report.body || typeof report.body !== 'object') continue;
      const r = report.body;
      summaries.push({
        violatedDirective: directive(r.violatedDirective) || directive(r.effectiveDirective),
        effectiveDirective: directive(r.effectiveDirective),
        blocked: reduceBlockedUri(r.blockedURL),
        documentPath: reduceDocumentUri(r.documentURL || report.url),
        disposition: disposition(r.disposition),
      });
    }
  }
  return summaries;
}
