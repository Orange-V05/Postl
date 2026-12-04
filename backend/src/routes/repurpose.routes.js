import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { aiUserLimit } from '../middleware/rateLimit.js';
import { repurposeContent } from '../controllers/repurpose.controller.js';

const router = Router();
// Shares the 'ai' bucket with /generate-post; runs before the controller so a limited request costs no quota.
router.post('/repurpose', authenticate, aiUserLimit, repurposeContent);
export default router;
