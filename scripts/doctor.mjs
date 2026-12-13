#!/usr/bin/env node
// Janani doctor: checks build tools and env keys. Usage: npm run doctor
// Prints names of missing keys only — never their values.
import { execSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ANDROID_HOME = process.env.ANDROID_HOME || join(homedir(), 'Library/Android/sdk');
let failures = 0;
let warnings = 0;

const ok = (label, detail = '') => console.log(`  ✓ ${label}${detail ? `  ${detail}` : ''}`);
const bad = (label, fix) => { failures++; console.log(`  ✗ ${label}\n      fix: ${fix}`); };
const warn = (label, note) => { warnings++; console.log(`  ! ${label}\n      ${note}`); };

function run(cmd) {
  try {
    return execSync(cmd, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 20000 }).trim();
  } catch (e) {
    const out = `${e.stdout ?? ''}${e.stderr ?? ''}`.trim();
    return out ? { error: out } : { error: 'not found' };
  }
}
const firstLine = (s) => (typeof s === 'string' ? s.split('\n')[0] : '');

// ── Tools ────────────────────────────────────────────────────────────────────
console.log('\nTools');

const [maj, min] = process.versions.node.split('.').map(Number);
if (maj > 22 || (maj === 22 && min >= 13)) ok('node', process.versions.node);
else bad(`node ${process.versions.node}`, 'install Node 22.13 or newer');

const xcode = run('xcodebuild -version');
if (typeof xcode === 'string' && /Xcode (\d+)\.(\d+)/.test(xcode)) {
  const [, xm, xn] = xcode.match(/Xcode (\d+)\.(\d+)/).map(Number);
  if (xm > 26 || (xm === 26 && xn >= 4)) ok('Xcode', firstLine(xcode));
  else bad(`Xcode ${xm}.${xn}`, 'Expo SDK 58 needs Xcode 26.4+: update from the App Store');
} else {
  bad('Xcode (full app)', 'install Xcode from the App Store, then: sudo xcode-select -s /Applications/Xcode.app/Contents/Developer && sudo xcodebuild -license accept && xcodebuild -runFirstLaunch && xcodebuild -downloadPlatform iOS');
}

const sims = run('xcrun simctl list devices available');
if (typeof sims === 'string' && /iPhone/.test(sims)) ok('iOS simulators', `${(sims.match(/iPhone[^(]*/g) || []).length} iPhone devices`);
else bad('iOS simulators', 'after installing Xcode: xcodebuild -downloadPlatform iOS');

const java = run('/usr/libexec/java_home -v 17');
if (typeof java === 'string' && java.startsWith('/')) ok('JDK 17', java);
else bad('JDK 17', 'brew install --cask zulu@17   (asks for your password), then add to ~/.zshrc: export JAVA_HOME=$(/usr/libexec/java_home -v 17)');

const tools = [
  ['git', 'git --version', 'xcode-select --install'],
  ['CocoaPods', 'pod --version', 'brew install cocoapods'],
  ['watchman', 'watchman --version', 'brew install watchman'],
  ['ffmpeg', 'ffmpeg -version', 'brew install ffmpeg'],
  ['cloudflared', 'cloudflared --version', 'brew install cloudflared'],
  ['psql', 'psql --version', 'brew install libpq && add /opt/homebrew/opt/libpq/bin to PATH'],
];
for (const [name, cmd, fix] of tools) {
  const out = run(cmd);
  if (typeof out === 'string') ok(name, firstLine(out));
  else bad(name, fix);
}

if (existsSync(ANDROID_HOME)) ok('Android SDK', ANDROID_HOME);
else bad('Android SDK', 'install Android Studio or brew install --cask android-commandlinetools');

const adbPath = existsSync(join(ANDROID_HOME, 'platform-tools/adb')) ? join(ANDROID_HOME, 'platform-tools/adb') : null;
const adbOnPath = typeof run('adb version') === 'string';
if (adbOnPath) ok('adb on PATH');
else if (adbPath) bad('adb not on PATH', `add to ~/.zshrc: export ANDROID_HOME=${ANDROID_HOME}; export PATH=$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH`);
else bad('adb', 'install Android platform-tools');

// sdkmanager needs a JDK to run, so check for the file rather than executing it
const sdkm = [
  join(ANDROID_HOME, 'cmdline-tools/latest/bin/sdkmanager'),
  '/opt/homebrew/share/android-commandlinetools/cmdline-tools/latest/bin/sdkmanager',
  ...(process.env.PATH || '').split(':').map((d) => join(d, 'sdkmanager')),
].some((p) => existsSync(p));
if (sdkm) ok('sdkmanager');
else bad('Android cmdline-tools (sdkmanager)', 'brew install --cask android-commandlinetools, or Android Studio → SDK Manager → SDK Tools → Command-line Tools');

if (adbPath || adbOnPath) {
  const devs = run(`${adbOnPath ? 'adb' : adbPath} devices`);
  const list = typeof devs === 'string' ? devs.split('\n').slice(1).filter((l) => /\tdevice$/.test(l)) : [];
  if (list.length) ok('Android phone connected', `${list.length} device(s)`);
  else warn('No Android phone connected', 'plug in the phone with USB debugging on (Developer options) and accept the prompt');
}

// ── Env files ────────────────────────────────────────────────────────────────
console.log('\nEnv keys (values are never printed)');

function parseEnv(file) {
  const out = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

const OPTIONAL = new Set([
  'JANANI_UPLOAD_STORE_FILE', 'JANANI_UPLOAD_STORE_PASSWORD', 'JANANI_UPLOAD_KEY_PASSWORD',
  'ELEVENLABS_VOICE_BY_LANG', 'GOOGLE_TRANSLATE_API_KEY',
]);

const envFile = join(root, '.env');
if (!existsSync(envFile)) {
  bad('.env', 'cp .env.example .env and fill it in (or run: npm run setup:env)');
} else {
  const want = Object.keys(parseEnv(`${envFile}.example`));
  const have = parseEnv(envFile);
  // "${OTHER}" reuses another key: it counts as set when OTHER is set
  const value = (k, depth = 0) => {
    const v = have[k] ?? '';
    const ref = v.match(/^\$\{([A-Z0-9_]+)\}$/);
    return ref && depth < 5 ? value(ref[1], depth + 1) : v;
  };
  const missing = want.filter((k) => !value(k) && !OPTIONAL.has(k));
  const optionalMissing = want.filter((k) => !value(k) && OPTIONAL.has(k));
  if (missing.length === 0) ok('.env', 'all required keys set');
  else bad(`.env: ${missing.length} key(s) empty`, missing.join(', '));
  if (optionalMissing.length) warn('.env: optional keys empty', optionalMissing.join(', '));

  const extra = Object.keys(have).filter((k) => !want.includes(k));
  if (extra.length) warn('.env has keys not in .env.example', extra.join(', '));

  const link = join(root, 'apps/mobile/.env');
  let linked = false;
  try { linked = lstatSync(link).isSymbolicLink() && readlinkSync(link) === '../../.env'; } catch { /* missing */ }
  if (linked) ok('apps/mobile/.env → root .env');
  else bad('apps/mobile/.env is not linked to the root .env', 'npm run setup:env');

  const gsj = resolve(join(root, 'apps/mobile'), value('GOOGLE_SERVICES_JSON') || '../../credentials/google-services.json');
  if (existsSync(gsj)) ok('google-services.json present');
  else bad('google-services.json', `download from Firebase (Android app com.janani.app) to ${gsj}`);
}

console.log(`\n${failures === 0 ? 'Ready.' : `${failures} problem(s)`}${warnings ? `, ${warnings} warning(s)` : ''}\n`);
process.exit(failures === 0 ? 0 : 1);
