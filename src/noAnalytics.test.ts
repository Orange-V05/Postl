import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Google Analytics used to start for every visitor without consent (src/firebase.ts). Analytics
// returns only through spec 025: EU-hosted, consent first, off by default.
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|js|jsx)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

describe('no analytics without consent', () => {
  it('nothing in src/ loads Firebase Analytics or Google tag scripts', () => {
    const offenders = sourceFiles(__dirname).filter((file) =>
      /firebase\/analytics|getAnalytics|gtag\(|googletagmanager|google-analytics/.test(readFileSync(file, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
