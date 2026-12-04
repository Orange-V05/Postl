import { Router } from 'express';
import { isFlagEnabled } from '../config/flags.js';
import { authenticate } from '../middleware/authenticate.js';
import { accountDeleteUserLimit, accountExportUserLimit } from '../middleware/rateLimit.js';
import { deleteAccount, exportAccountData } from '../controllers/account.controller.js';

// Spec 012 (flag dataControls). With the flag off, both routes fall through to the app's
// notFound handler, so they answer exactly like an unknown route (404 not_found).
function requireDataControls(_req, _res, next) {
  return isFlagEnabled('dataControls') ? next() : next('route');
}

const router = Router();
router.get('/account/export', requireDataControls, authenticate, accountExportUserLimit, exportAccountData);
router.post('/account/delete', requireDataControls, authenticate, accountDeleteUserLimit, deleteAccount);
export default router;
