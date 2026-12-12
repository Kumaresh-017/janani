import postgres from 'postgres';

/** Postgres connection for scripts (seed, vault, RLS tests). Uses SUPABASE_DB_URL; never logs it. */
export function connect() {
  const url = process.env.SUPABASE_DB_URL;
  if (!url) throw new Error('SUPABASE_DB_URL is empty in .env');
  return postgres(url, { max: 1, prepare: false, connect_timeout: 15, onnotice: () => {} });
}

export type Sql = ReturnType<typeof connect>;

export function env(name: string, opts: { required?: boolean } = {}): string {
  const v = (process.env[name] ?? '').trim();
  if (!v && opts.required) throw new Error(`${name} is empty in .env`);
  return v;
}

/** True when this module is the script being run (not imported). */
export function isMain(metaUrl: string): boolean {
  return process.argv[1] ? metaUrl === new URL(`file://${process.argv[1]}`).href : false;
}
