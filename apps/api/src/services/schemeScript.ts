import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_REL_PATH = 'content/schemes/government-schemes-chat-script.md';
let cachedScript: string | null = null;

function resolveScriptPath(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, '../../../../', SCRIPT_REL_PATH),
    resolve(here, '../../../', SCRIPT_REL_PATH),
    resolve(process.cwd(), SCRIPT_REL_PATH),
    resolve(process.cwd(), '../../', SCRIPT_REL_PATH),
  ];
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return candidates[0]!;
}

/**
 * Loads the saved Government Schemes Chat Script markdown file from
 * `content/schemes/government-schemes-chat-script.md` so it can be passed into
 * Claude's system prompt before answering a mother's scheme queries.
 */
export function loadGovernmentSchemesScript(): string {
  if (cachedScript !== null) return cachedScript;
  const path = resolveScriptPath();
  cachedScript = readFileSync(path, 'utf8');
  return cachedScript;
}

export function clearGovernmentSchemesScriptCache(): void {
  cachedScript = null;
}
