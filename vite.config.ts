import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { configDefaults } from 'vitest/config';
import { EMULATOR_MODE, EMULATOR_WEB_ENV } from './src/config/emulatorWebEnv';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // `vite --mode emulator`: point the app at the local Firebase emulators (project demo-postl).
  // VITE_ variables already in process.env take priority over every .env file, including .env.local.
  // The app connects only in a dev server (src/config/firebaseEmulators.ts), and a production build
  // with these values is "not configured" (src/config/firebaseConfig.ts).
  if (mode === EMULATOR_MODE) Object.assign(process.env, EMULATOR_WEB_ENV);

  return {
    plugins: [react()],
    server: {
      port: 3005,
      host: '127.0.0.1',
      proxy: {
        '/api': 'http://localhost:4000',
      },
    },
    build: {
      outDir: 'dist',
      minify: 'terser',
      sourcemap: mode === 'development',
      rollupOptions: {
        output: {
          manualChunks: (id) => {
            if (id.includes('node_modules')) {
              if (id.includes('react') || id.includes('react-dom')) {
                return 'vendor';
              }
              if (id.includes('firebase') || id.includes('@firebase')) {
                return 'firebase';
              }
              if (id.includes('framer-motion') || id.includes('lucide-react') || id.includes('react-icons')) {
                return 'ui';
              }
              if (id.includes('axios') || id.includes('react-router-dom') || id.includes('@remix-run') || id.includes('zustand')) {
                return 'app-core';
              }
              return 'libs';
            }
          },
        },
      },
    },
    define: {
      __APP_VERSION__: JSON.stringify(process.env.npm_package_version),
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/setupTests.ts'],
      globals: true,
      // The voice engine test is a plain Node script: run it with `node backend/scripts/voice-profile.test.mjs`.
      // The Firestore rules tests need the emulator: run them with `npm run test:rules`.
      // The *.emulator.test.mjs files need the Auth and Firestore emulators: `npm run test:emulator`.
      exclude: [...configDefaults.exclude, 'backend/scripts/voice-profile.test.mjs', 'backend/scripts/*.emulator.test.mjs', 'tests/rules/**'],
    },
  };
});
