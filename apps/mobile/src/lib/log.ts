import Storage from 'expo-sqlite/kv-store';

/**
 * In-app debug log: a ring buffer of recent events (voice, network, SOS, push) shown on the
 * hidden debug screen. M10 adds SQLite persistence for SOS entries and Share/export.
 * Never log secrets, OTPs, or full phone numbers.
 */
export type LogArea = 'app' | 'voice' | 'net' | 'sos' | 'push' | 'safety' | 'outbox';
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogEntry = { at: string; level: LogLevel; area: LogArea; msg: string; data?: Record<string, unknown> };

const MAX = 500;
const KEY = 'janani.log';
// Kept across restarts (SQLite key-value store) so a failed SOS drill can be read afterwards.
const buffer: LogEntry[] = (() => {
  try { return (JSON.parse(Storage.getItemSync(KEY) ?? '[]') as LogEntry[]).slice(-MAX); } catch { return []; }
})();
let saveTimer: ReturnType<typeof setTimeout> | null = null;
function persistSoon() {
  saveTimer ??= setTimeout(() => {
    saveTimer = null;
    try { Storage.setItemSync(KEY, JSON.stringify(buffer)); } catch { /* full or unavailable: memory only */ }
  }, 2000);
}

/** Plain text for Share (phones are already masked by callers). */
export function exportText(): string {
  return buffer.map((e) => `${e.at} ${e.level.toUpperCase()} [${e.area}] ${e.msg}${e.data ? ` ${JSON.stringify(e.data)}` : ''}`).join('\n');
}
export function clearLog(): void { buffer.length = 0; Storage.removeItemSync(KEY); listeners.forEach((l) => l()); }
const listeners = new Set<() => void>();

export function maskPhone(p: string): string {
  const d = p.replace(/\D/g, '');
  return d.length >= 4 ? `••••${d.slice(-4)}` : '••••';
}

export function log(level: LogLevel, area: LogArea, msg: string, data?: Record<string, unknown>): void {
  const entry: LogEntry = { at: new Date().toISOString(), level, area, msg, ...(data ? { data } : {}) };
  buffer.push(entry);
  if (buffer.length > MAX) buffer.shift();
  if (__DEV__ || level === 'error' || level === 'warn') {
    // Forwarded to Metro / adb logcat / simulator log stream
    console[level === 'debug' ? 'log' : level](`[janani:${area}] ${msg}`, data ?? '');
  }
  persistSoon();
  listeners.forEach((l) => l());
}

export const logger = {
  debug: (area: LogArea, msg: string, data?: Record<string, unknown>) => log('debug', area, msg, data),
  info: (area: LogArea, msg: string, data?: Record<string, unknown>) => log('info', area, msg, data),
  warn: (area: LogArea, msg: string, data?: Record<string, unknown>) => log('warn', area, msg, data),
  error: (area: LogArea, msg: string, data?: Record<string, unknown>) => log('error', area, msg, data),
};

let snapshot: readonly LogEntry[] = [...buffer];
listeners.add(() => { snapshot = [...buffer]; });
export function entries(): readonly LogEntry[] {
  return snapshot;
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
