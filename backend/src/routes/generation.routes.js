import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { aiUserLimit } from '../middleware/rateLimit.js';
import { generatePost } from '../controllers/generation.controller.js';

const router = Router();
// The per-user limit runs after authenticate (it keys on the verified uid) and before the controller,
// so a limited request never reserves daily quota.
router.post('/generate-post', authenticate, aiUserLimit, generatePost);
export default router;
