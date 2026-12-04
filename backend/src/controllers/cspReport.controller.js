import { createLogger } from '../utils/logger.js';
import { summarizeCspReports } from '../services/security/cspReport.service.js';

const logger = createLogger('csp-report');

// Spec 009: one log line per violation, with only the reduced fields. Never the IP, user, query string
// or full URL. Always 204: the browser does not read the answer.
export function receiveCspReport(req, res) {
  for (const summary of summarizeCspReports(req.body)) {
    logger.warn('CSP violation', summary);
  }
  res.status(204).end();
}
