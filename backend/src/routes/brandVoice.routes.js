import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { compileBrandVoice } from '../controllers/brandVoice.controller.js';

const router = Router();
router.post('/brands/:brandId/voice-profile', authenticate, compileBrandVoice);
export default router;
