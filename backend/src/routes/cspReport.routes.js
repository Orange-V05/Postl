import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { ApiError } from '../middleware/errorHandler.js';
import { receiveCspReport } from '../controllers/cspReport.controller.js';
import { CSP_REPORT_CONTENT_TYPES } from '../services/security/cspReport.service.js';

// Spec 009: POST /api/csp-report receives the browser's Content-Security-Policy reports (report-uri
// and report-to). No auth: browsers send reports without credentials. Mounted in app.js before CORS
// and the JSON-only rule, because reports use their own content types and come from the app's pages.

export const CSP_REPORT_MAX_BYTES = '16kb';
export const CSP_REPORT_RATE_WINDOW_MS = 60 * 1000;
export const CSP_REPORT_RATE_MAX = 30;

// Per IP (app.set('trust proxy', 1) makes req.ip the client on Render). The IP is used only as the
// in-memory counter key and is never logged.
const cspReportIpLimit = rateLimit({
  windowMs: CSP_REPORT_RATE_WINDOW_MS,
  limit: CSP_REPORT_RATE_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  statusCode: 429,
  message: (req) => ({
    data: null,
    error: { code: 'rate_limited', message: 'Too many reports.', requestId: req.requestId, retryable: true },
  }),
});

// The Reporting API (report-to) preflights cross-origin reports. The answer carries no data, so any
// origin may send one; no credentials are allowed.
function reportCors(req, res, next) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '86400');
    return res.status(204).end();
  }
  return next();
}

function requireReportContentType(req, _res, next) {
  if (!req.is(CSP_REPORT_CONTENT_TYPES)) {
    return next(new ApiError('unsupported_media_type', `CSP reports must use ${CSP_REPORT_CONTENT_TYPES.join(' or ')}.`, 415, false));
  }
  return next();
}

const parseReport = express.json({ type: CSP_REPORT_CONTENT_TYPES, limit: CSP_REPORT_MAX_BYTES, strict: true });

const router = Router();
router.options('/csp-report', reportCors);
router.post('/csp-report', reportCors, cspReportIpLimit, requireReportContentType, parseReport, receiveCspReport);

export default router;
