/**
 * Writes the two values pg_cron's sweep needs into Supabase Vault:
 *   janani_api_base_url  ← PUBLIC_API_BASE_URL   (cloudflared tunnel URL)
 *   janani_jobs_secret   ← JOBS_SECRET
 * Run after changing either value:  npm run db:vault   (db:seed runs it too). Prints no values.
 */
import { connect, env, isMain, type Sql } from './lib/db';

const SECRETS = [
  { name: 'janani_api_base_url', key: 'PUBLIC_API_BASE_URL', description: 'Janani API base URL called by pg_cron' },
  { name: 'janani_jobs_secret', key: 'JOBS_SECRET', description: 'x-jobs-secret header for /jobs/*' },
] as const;

export async function syncVault(sql: Sql): Promise<void> {
  for (const s of SECRETS) {
    const value = env(s.key);
    if (!value) {
      console.warn(`  vault: ${s.key} is empty, skipped`);
      continue;
    }
    const [row] = await sql<{ id: string }[]>`select id from vault.secrets where name = ${s.name}`;
    if (row) await sql`select vault.update_secret(${row.id}::uuid, ${value})`;
    else await sql`select vault.create_secret(${value}, ${s.name}, ${s.description})`;
    console.log(`  vault: ${s.name} ${row ? 'updated' : 'created'}`);
  }
  const url = env('PUBLIC_API_BASE_URL');
  const live = /^https:\/\//i.test(url) && !/:\/\/(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.)/i.test(url);
  console.log(
    live
      ? '  pg_cron sweep: active (POST /jobs/sweep every minute)'
      : '  pg_cron sweep: idle until PUBLIC_API_BASE_URL is a public https URL (npm run tunnel)',
  );
}

if (isMain(import.meta.url)) {
  const sql = connect();
  try {
    await syncVault(sql);
  } finally {
    await sql.end();
  }
}
