// `npm run scan:secrets`: runs gitleaks over the full git history and over the working tree.
// The working-tree scan covers tracked files plus untracked files that are not .gitignored, so local
// secrets such as .env.local are never read. Config: .gitleaks.toml; reviewed exceptions: .gitleaksignore.
// Uses a `gitleaks` binary on PATH if there is one, otherwise Docker. Output is always redacted.
// Keep GITLEAKS_VERSION in step with the `secrets` job in .github/workflows/ci.yml.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GITLEAKS_VERSION = '8.28.0';
const IMAGE = `ghcr.io/gitleaks/gitleaks:v${GITLEAKS_VERSION}`;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function has(command, args) {
  const result = spawnSync(command, args, { stdio: 'ignore' });
  return !result.error && result.status === 0;
}

function pickRunner() {
  if (has('gitleaks', ['version'])) return 'binary';
  // `docker version` exits non-zero when the client exists but the daemon is not running.
  if (has('docker', ['version'])) return 'docker';
  return null;
}

// Build the gitleaks invocation for a scan of `hostPath` with the given subcommand ('git' or 'dir').
function command(runner, subcommand, hostPath) {
  const flags = ['--redact', '--no-banner', '--exit-code', '1'];
  if (runner === 'binary') {
    return {
      cmd: 'gitleaks',
      args: [
        subcommand, hostPath,
        '--config', path.join(root, '.gitleaks.toml'),
        '--gitleaks-ignore-path', path.join(root, '.gitleaksignore'),
        ...flags,
      ],
    };
  }
  const mounts = ['-v', `${root}:/repo:ro`];
  let target = '/repo';
  if (hostPath !== root) {
    mounts.push('-v', `${hostPath}:/scan:ro`);
    target = '/scan';
  }
  return {
    cmd: 'docker',
    args: [
      'run', '--rm', ...mounts, IMAGE,
      subcommand, target,
      '--config', '/repo/.gitleaks.toml',
      '--gitleaks-ignore-path', '/repo/.gitleaksignore',
      ...flags,
    ],
  };
}

function run({ cmd, args }) {
  const result = spawnSync(cmd, args, { stdio: 'inherit' });
  if (result.error) {
    console.error(`scan-secrets: could not run ${cmd}: ${result.error.message}`);
    return 1;
  }
  return result.status ?? 1;
}

// Copy tracked and non-ignored untracked files into a temp dir, so `gitleaks dir` never sees
// .gitignored files (.env.local, service-account.json, dist/, node_modules/).
function stageWorkingTree() {
  const listed = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (listed.status !== 0) throw new Error(`git ls-files failed: ${listed.stderr}`);
  const files = [...new Set(listed.stdout.split('\0').filter(Boolean))];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'postl-scan-'));
  let copied = 0;
  for (const rel of files) {
    const src = path.join(root, rel);
    let stat;
    try {
      stat = fs.lstatSync(src);
    } catch {
      continue; // tracked but deleted in the working tree
    }
    if (!stat.isFile()) continue;
    const dest = path.join(dir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    copied += 1;
  }
  return { dir, copied };
}

function main() {
  const runner = pickRunner();
  if (!runner) {
    console.error(
      [
        'scan-secrets: neither a `gitleaks` binary nor a running Docker daemon was found.',
        `Install gitleaks v${GITLEAKS_VERSION} (https://github.com/gitleaks/gitleaks/releases) and put it on PATH,`,
        `or start Docker so the script can run ${IMAGE}.`,
      ].join('\n'),
    );
    return 1;
  }

  const commits = spawnSync('git', ['rev-list', '--count', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();
  console.log(`scan-secrets: using ${runner === 'binary' ? 'gitleaks on PATH' : IMAGE}`);
  console.log(`scan-secrets: [1/2] git history (${commits} commits on HEAD)`);
  const historyStatus = run(command(runner, 'git', root));

  const { dir, copied } = stageWorkingTree();
  let treeStatus;
  try {
    console.log(`scan-secrets: [2/2] working tree (${copied} tracked or non-ignored files)`);
    treeStatus = run(command(runner, 'dir', dir));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const failed = historyStatus !== 0 || treeStatus !== 0;
  console.log(
    `scan-secrets: history ${historyStatus === 0 ? 'clean' : 'FINDINGS'}, working tree ${treeStatus === 0 ? 'clean' : 'FINDINGS'}`,
  );
  return failed ? 1 : 0;
}

process.exit(main());
