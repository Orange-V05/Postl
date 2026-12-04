// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const script = path.resolve(__dirname, 'check-dist-no-emulators.mjs');
const dirs: string[] = [];

function distWith(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'postl-dist-'));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

function check(dir: string) {
  return spawnSync(process.execPath, [script, dir], { encoding: 'utf8' });
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('check-dist-no-emulators', () => {
  it('passes a clean build, including the production validator naming the flag it refuses', () => {
    const result = check(distWith({
      'index.html': '<div id="root"></div>',
      'assets/index.js': 'a&&("true"===O(e,"VITE_USE_FIREBASE_EMULATORS")&&a.push("VITE_USE_FIREBASE_EMULATORS"))',
    }));
    expect(result.status).toBe(0);
  });

  it.each([
    ['the emulator host', 'connect("http://127.0.0.1:9099")'],
    ['the dev log line', 'console.info("POSTL: using Firebase emulators (project demo-postl)")'],
    ['the flag baked in as on', 'const env={VITE_USE_FIREBASE_EMULATORS:"true",BASE_URL:"/"}'],
  ])('fails the build when a file contains %s', (_label, text) => {
    const result = check(distWith({ 'assets/nested/chunk.js': text }));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('chunk.js');
  });

  it('fails when dist does not exist', () => {
    const result = check(path.join(os.tmpdir(), 'postl-dist-missing-xyz'));
    expect(result.status).toBe(1);
  });
});
