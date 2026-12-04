import { Router } from 'express';
import { getFirebaseAdminState, getFirestoreCheckState, refreshFirestoreCheckIfStale } from '../config/firebaseAdmin.js';
import { cacheStats } from '../services/cache/cache.service.js';
import { getProvider, getProviderChain, getProviderStatus } from '../services/providers/providerRegistry.js';

const router = Router();

router.get('/health', (_req, res) => {
  res.json({
    data: {
      status: 'ok',
      version: '4.1',
      engine: 'POSTL Core',
      aiProviders: getProviderChain(),
      requestJson: true,
      openRouterKeyPresent: getProvider('openrouter')?.validateConfig().includes('OPENROUTER_API_KEY is required') === false,
      cache: cacheStats(),
    },
    error: null,
  });
});

router.get('/ready', async (_req, res) => {
  const firebase = getFirebaseAdminState();
  const providers = getProviderStatus();
  const openrouter = getProvider('openrouter');
  const openrouterHealth = openrouter ? await openrouter.health() : { ok: false, code: 'openrouter_provider_missing' };
  const openrouterReady = Boolean(openrouterHealth.ok);
  // Any working provider in the chain is enough to serve generation.
  const aiChecks = await Promise.all(getProviderChain().map(async (name) => {
    const provider = getProvider(name);
    if (!provider?.enabled) return { name, ok: false, code: 'disabled' };
    try {
      const h = name === 'openrouter' ? openrouterHealth : await provider.health();
      return { name, ok: Boolean(h.ok), code: h.code || (h.ok ? 'ok' : 'unhealthy') };
    } catch (err) {
      return { name, ok: false, code: err.code || 'health_check_failed' };
    }
  }));
  const aiReady = aiChecks.some((check) => check.ok);
  // Serve the cached Firestore check; a stale one starts a single background re-check that is not awaited.
  refreshFirestoreCheckIfStale();
  const firestoreCheck = getFirestoreCheckState();
  const firestoreFailed = firestoreCheck.status === 'error' || firestoreCheck.status === 'skipped';
  const ready = firebase.initialized && !firestoreFailed && aiReady;
  res.status(ready ? 200 : 503).json({
    data: {
      status: ready ? 'ready' : 'not_ready',
      firebaseAdmin: {
        ready: firebase.initialized,
        code: firebase.initialized ? 'ok' : (firebase.unavailableReason || 'firebase_admin_not_configured'),
        projectId: firebase.projectId || null,
        emulated: Boolean(firebase.emulated),
      },
      firestore: {
        ready: firestoreCheck.status === 'ok',
        status: firestoreCheck.status,
        code: firestoreCheck.code == null ? null : String(firestoreCheck.code),
        checkedAt: firestoreCheck.checkedAt,
      },
      ai: { ready: aiReady, providers: aiChecks },
      openRouter: {
        ready: openrouterReady,
        code: openrouterHealth.code,
        keyPresent: Boolean(openrouterHealth.keyPresent),
        verifiedFreeModels: openrouterHealth.verifiedFreeModels || [],
        paidModelsAllowed: false,
      },
      providers,
    },
    error: ready ? null : {
      code: 'service_not_ready',
      message: 'POSTL backend is running but production dependencies are not fully configured.',
      requestId: res.getHeader('x-request-id'),
      retryable: true,
    },
  });
});

export default router;
