import { defineConfig } from 'vitest/config';

// Firestore security rules tests. They need the Firestore emulator, so they are not part of
// `npm run test:unit`. Run them with `npm run test:rules`, which starts the emulator around them.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/rules/**/*.test.ts'],
    globals: false,
    testTimeout: 20000,
    hookTimeout: 60000,
    // One emulator, one rules file: run the files one after another.
    fileParallelism: false,
  },
});
