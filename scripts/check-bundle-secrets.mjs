#!/usr/bin/env node
// Fails if any secret from the root .env (or a known secret pattern) appears in the exported app bundle.
// Usage: npm run check:secrets   (exports the Android + iOS JS bundles first, then scans them)
// Prints key NAMES only, never values.
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mobile = join(root, 'apps/mobile');
const out = join(mobile, 'dist/secret-scan');

const SECRET_KEYS = [
  'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_DB_URL', 'SUPABASE_ACCESS_TOKEN', 'ELEVENLABS_API_KEY', 'ANTHROPIC_API_KEY',
  'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'EXPO_ACCESS_TOKEN', 'JOBS_SECRET', 'LOC_TOKEN_SECRET',
  'JANANI_UPLOAD_STORE_PASSWORD', 'JANANI_UPLOAD_KEY_PASSWORD',
];
const PATTERNS = [
  ['Anthropic key', /sk-ant-[A-Za-z0-9_-]{10,}/],
  // A real key is long random text with digits; this skips library strings that Hermes stores
  // next to each other (e.g. "sb_secret_" + "storedError"). Our own key is also checked by value above.
  ['Supabase secret key', /sb_secret_(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{20,}/],
  ['Twilio account SID', /\bAC[0-9a-f]{32}\b/],
  ['Postgres URL with password', /postgres(?:ql)?:\/\/[^:\s"']+:[^@\s"']+@/],
];

const env = {};
for (const line of readFileSync(join(root, '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const secrets = SECRET_KEYS.map((k) => [k, env[k] ?? '']).filter(([, v]) => v.length >= 8 && !v.startsWith('${'));

if (!process.argv.includes('--no-export')) {
  console.log('exporting bundles…');
  execSync(`npx expo export --platform android --platform ios --output-dir ${out}`, { cwd: mobile, stdio: ['ignore', 'ignore', 'inherit'] });
}
if (!existsSync(out)) {
  console.error(`no export at ${out}`);
  process.exit(2);
}

const files = [];
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(hbc|js|json|map)$/.test(f)) files.push(p);
  }
};
walk(out);

const hits = [];
for (const f of files) {
  const text = readFileSync(f).toString('latin1');
  for (const [k, v] of secrets) if (text.includes(v)) hits.push(`${k} in ${f.replace(root + '/', '')}`);
  for (const [name, re] of PATTERNS) if (re.test(text)) hits.push(`${name} pattern in ${f.replace(root + '/', '')}`);
}

console.log(`scanned ${files.length} file(s) for ${secrets.length} secret value(s) and ${PATTERNS.length} patterns`);
if (hits.length) {
  console.error('SECRET LEAK:\n  ' + hits.join('\n  '));
  process.exit(1);
}
console.log('no secrets in the app bundle');
