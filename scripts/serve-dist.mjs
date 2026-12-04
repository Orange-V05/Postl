// Spec 009: serve the production build in dist/ with the exact headers from vercel.json, on the same
// origin as the dev server (http://127.0.0.1:3005), so the Content Security Policy can be tested in a
// browser before it reaches Vercel. /api/* is proxied to the local backend, like vite.config.ts.
//
//   node scripts/serve-dist.mjs            serve the existing dist/
//   node scripts/serve-dist.mjs --build    first run a production build that calls same-origin /api
//   --api http://localhost:4001            proxy target (default http://localhost:4000, or POSTL_API_TARGET)
//
// Strict-Transport-Security is left out because browsers ignore it over http. Everything else,
// including the Content-Security-Policy, is sent unchanged. No dependencies beyond Node.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const HOST = '127.0.0.1';
export const PORT = 3005;
export const DEFAULT_API_TARGET = 'http://localhost:4000';
const SUPPORTED_SOURCE = '/(.*)';
const OMITTED_HEADERS = ['strict-transport-security'];

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

export function contentTypeFor(filePath) {
  return CONTENT_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

/**
 * Reads the headers from a parsed vercel.json. Throws, naming the pattern, if a headers[] or
 * rewrites[] source is anything but "/(.*)": this server does not implement Vercel's path matching.
 */
export function headersFromVercelConfig(config) {
  const unsupported = [
    ...(config.headers || []).map((rule) => ['headers', rule.source]),
    ...(config.rewrites || []).map((rule) => ['rewrites', rule.source]),
  ].filter(([, source]) => source !== SUPPORTED_SOURCE);
  if (unsupported.length > 0) {
    const list = unsupported.map(([kind, source]) => `${kind}[].source "${source}"`).join(', ');
    throw new Error(`vercel.json uses a pattern this server does not support: ${list}. Only "${SUPPORTED_SOURCE}" is supported.`);
  }
  const sent = [];
  const omitted = [];
  for (const rule of config.headers || []) {
    for (const { key, value } of rule.headers || []) {
      (OMITTED_HEADERS.includes(key.toLowerCase()) ? omitted : sent).push({ key, value });
    }
  }
  return { sent, omitted };
}

function sendJson(res, status, body, headers = []) {
  for (const { key, value } of headers) res.setHeader(key, value);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function proxyToApi(req, res, apiTarget) {
  const target = new URL(req.url, apiTarget);
  const upstream = http.request(target, { method: req.method, headers: req.headers }, (apiRes) => {
    res.writeHead(apiRes.statusCode || 502, apiRes.statusMessage, apiRes.headers);
    apiRes.pipe(res);
  });
  upstream.on('error', (err) => {
    if (res.headersSent) {
      res.destroy(err);
      return;
    }
    sendJson(res, 502, {
      data: null,
      error: {
        code: 'backend_unavailable',
        message: `The local backend at ${apiTarget} did not answer (${err.code || err.message}). Start it, then retry.`,
        retryable: true,
      },
    });
  });
  req.pipe(upstream);
}

function resolveStaticFile(distDir, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const file = path.resolve(distDir, `.${path.posix.normalize(`/${decoded}`)}`);
  if (file !== distDir && !file.startsWith(distDir + path.sep)) return null;
  try {
    return fs.statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

/** Creates (does not start) the server. */
export function createServer({ distDir, headers, apiTarget = DEFAULT_API_TARGET }) {
  const dist = path.resolve(distDir);
  const indexFile = path.join(dist, 'index.html');
  return http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/api' || urlPath.startsWith('/api/')) {
      proxyToApi(req, res, apiTarget);
      return;
    }
    for (const { key, value } of headers) res.setHeader(key, value);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD', 'content-type': 'text/plain; charset=utf-8' });
      res.end('Method not allowed');
      return;
    }
    // Like Vercel: a real file wins, any other path gets index.html (the SPA rewrite).
    const file = resolveStaticFile(dist, urlPath) || indexFile;
    fs.readFile(file, (err, body) => {
      if (err) {
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
        res.end(`Could not read ${path.relative(dist, file)}. Run with --build first.`);
        return;
      }
      res.writeHead(200, { 'content-type': contentTypeFor(file), 'content-length': body.length });
      res.end(req.method === 'HEAD' ? undefined : body);
    });
  });
}

function runBuild() {
  // A true production build (PROD, Analytics, terser) whose API base is same-origin /api.
  // VITE_ALLOW_RELATIVE_API is the only opt-in (src/config/apiConfig.ts); Vercel never sets it.
  // The emulator variables are removed: production builds never connect to emulators (spec 020),
  // and check-dist-no-emulators runs afterwards exactly as in `npm run build`.
  const env = { ...process.env, VITE_ALLOW_RELATIVE_API: 'true', VITE_API_BASE_URL: '/api' };
  for (const name of Object.keys(env)) {
    if (/^VITE_(USE_FIREBASE_EMULATORS|FIREBASE_.*EMULATOR)/.test(name)) delete env[name];
  }
  const steps = [
    [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--mode', 'production'],
    [path.join(root, 'scripts', 'check-dist-no-emulators.mjs')],
  ];
  for (const args of steps) {
    const result = spawnSync(process.execPath, args, { cwd: root, env, stdio: 'inherit' });
    if (result.status !== 0) {
      console.error(`serve-dist: ${path.basename(args[0])} failed (exit ${result.status}).`);
      process.exit(result.status || 1);
    }
  }
}

function parseArgs(argv) {
  const options = { build: false, apiTarget: process.env.POSTL_API_TARGET || DEFAULT_API_TARGET };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--build') options.build = true;
    else if (argv[i] === '--api') options.apiTarget = argv[++i];
    else throw new Error(`Unknown option ${argv[i]}. Use --build and/or --api <url>.`);
  }
  const url = new URL(options.apiTarget);
  if (url.protocol !== 'http:') throw new Error('--api must be an http:// URL of the local backend.');
  return options;
}

function main() {
  let options;
  let headers;
  try {
    options = parseArgs(process.argv.slice(2));
    const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
    headers = headersFromVercelConfig(config);
  } catch (err) {
    console.error(`serve-dist: ${err.message}`);
    process.exit(1);
  }
  if (options.build) runBuild();

  const distDir = path.join(root, 'dist');
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    console.error('serve-dist: dist/index.html is missing. Run `node scripts/serve-dist.mjs --build`.');
    process.exit(1);
  }

  const server = createServer({ distDir, headers: headers.sent, apiTarget: options.apiTarget });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`serve-dist: ${HOST}:${PORT} is busy. Stop \`npm run dev\` (or \`npm run dev:emulated:web\`) first.`);
    } else {
      console.error(`serve-dist: ${err.message}`);
    }
    process.exit(1);
  });
  server.listen(PORT, HOST, () => {
    console.log(`serve-dist: dist/ on http://${HOST}:${PORT} with ${headers.sent.length} headers from vercel.json`);
    for (const { key } of headers.omitted) console.log(`serve-dist: left out ${key} (browsers ignore it over http)`);
    console.log(`serve-dist: /api/* is proxied to ${options.apiTarget}`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
