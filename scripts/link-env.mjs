#!/usr/bin/env node
// Makes apps/mobile/.env a link to the root .env, because Expo only reads .env from the app folder.
// Runs on `npm install` (postinstall) and `npm run setup:env`. Safe to run any number of times.
import { copyFileSync, existsSync, lstatSync, mkdirSync, readlinkSync, symlinkSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const rootEnv = join(root, '.env');
const example = join(root, '.env.example');
const link = join(root, 'apps/mobile/.env');
const target = '../../.env';

if (!existsSync(rootEnv)) {
  copyFileSync(example, rootEnv);
  console.log('created .env from .env.example — fill in your keys');
}

let stat = null;
try {
  stat = lstatSync(link);
} catch {
  // missing
}

if (stat?.isSymbolicLink() && readlinkSync(link) === target) process.exit(0);

if (stat && !stat.isSymbolicLink()) {
  // An old app-level env file: keep a copy out of git before replacing it with the link.
  const backup = join(root, 'credentials', `mobile-env-backup-${Date.now()}.env`);
  mkdirSync(dirname(backup), { recursive: true });
  copyFileSync(link, backup);
  console.log(`moved old apps/mobile/.env to ${backup} — copy any values you need into the root .env`);
}
if (stat) unlinkSync(link);
symlinkSync(target, link);
console.log('linked apps/mobile/.env → ../../.env');
