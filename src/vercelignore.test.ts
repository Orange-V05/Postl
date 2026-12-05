import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

// Vercel uploads the repo minus .vercelignore, which leaves out backend/. A frontend import of a
// backend file that isn't re-included there builds locally and in CI but fails on Vercel; that is
// what blocked the first M2 deploy (src/lib/voiceEngine.ts imports the voice engine).
const repo = resolve(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|js|jsx)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

describe('.vercelignore', () => {
  it('re-includes every backend file the frontend imports', () => {
    const allowed = new Set(
      readFileSync(join(repo, '.vercelignore'), 'utf8')
        .split(/\r?\n/)
        .filter((line) => line.startsWith('!backend/') && !line.endsWith('/'))
        .map((line) => line.slice(1)),
    );
    const imported = new Set<string>();
    for (const file of sourceFiles(join(repo, 'src'))) {
      for (const m of readFileSync(file, 'utf8').matchAll(/from\s+['"](\.{1,2}\/[^'"]+)['"]/g)) {
        const target = relative(repo, resolve(dirname(file), m[1])).split('\\').join('/');
        if (target.startsWith('backend/')) imported.add(target);
      }
    }
    expect(imported.size).toBeGreaterThan(0);
    for (const target of imported) expect(allowed, `${target} is imported by src/ but not re-included in .vercelignore`).toContain(target);
  });

  it('still leaves the rest of the backend out, secrets included', () => {
    const lines = readFileSync(join(repo, '.vercelignore'), 'utf8').split(/\r?\n/);
    expect(lines).toContain('backend/*');
    expect(lines).toContain('service-account.json');
    expect(lines).toContain('firebase-key.json');
    // The engine and its type declarations (so Vercel's tsc checks the import as strictly as CI).
    expect(lines.filter((line) => line.startsWith('!backend/') && !line.endsWith('/'))).toEqual([
      '!backend/src/services/voice/voiceProfile.js',
      '!backend/src/services/voice/voiceProfile.d.ts',
    ]);
  });
});
