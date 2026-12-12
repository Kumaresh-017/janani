/**
 * Delete a mother (all dependent rows, mother row, profile, and Supabase auth user) by phone number.
 * Usage:
 *   npm run db:delete-mother -- +919789261207
 */
import { createClient } from '@supabase/supabase-js';

const raw = process.argv[2]?.trim();
if (!raw) {
  console.error('Usage: npm run db:delete-mother -- +919876543210');
  process.exit(1);
}
const phone = raw.startsWith('+') ? raw : `+91${raw.replace(/\D/g, '').slice(-10)}`;
const clean = phone.replace(/^\+/, '');

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env');
  process.exit(1);
}

const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const DEPENDENT_TABLES = [
  'event_log',
  'sos_events',
  'alerts',
  'chat_messages',
  'visits',
  'checkins',
  'mother_schemes',
  'insurance',
  'checkups',
  'birth_plan',
  'emergency_contacts',
] as const;

async function main() {
  console.log(`Looking up mother for ${phone}…`);

  // 1. Find mother row(s) by phone
  const { data: mothers, error: mErr } = await sb
    .from('mothers')
    .select('id, user_id, name, phone')
    .in('phone', [phone, clean]);
  if (mErr) throw mErr;

  const userIds = new Set<string>();
  for (const m of mothers ?? []) {
    console.log(`  Found mother row: id=${m.id} name=${m.name ?? '(none)'} user_id=${m.user_id ?? '(none)'}`);
    if (m.user_id) userIds.add(m.user_id);
    for (const table of DEPENDENT_TABLES) {
      const { error } = await sb.from(table).delete().eq('mother_id', m.id);
      if (error && !error.message.includes('does not exist')) {
        console.warn(`  Warn deleting from ${table}: ${error.message}`);
      }
    }
    const { error: delM } = await sb.from('mothers').delete().eq('id', m.id);
    if (delM) throw delM;
    console.log(`  Deleted mother row ${m.id} and dependent records.`);
  }

  // 2. Find profile row(s) by phone
  const { data: profiles } = await sb.from('profiles').select('id').in('phone', [phone, clean]);
  for (const p of profiles ?? []) userIds.add(p.id);

  // 3. Find auth user(s) by phone
  const { data: listed } = await sb.auth.admin.listUsers({ perPage: 1000 });
  for (const u of listed?.users ?? []) {
    if (u.phone === phone || u.phone === clean) userIds.add(u.id);
  }

  // 4. Delete profiles & auth users
  for (const uid of userIds) {
    await sb.from('profiles').delete().eq('id', uid);
    const { error: delU } = await sb.auth.admin.deleteUser(uid);
    if (delU) console.warn(`  Warn deleting auth user ${uid}: ${delU.message}`);
    else console.log(`  Deleted auth user & profile ${uid}.`);
  }

  if ((mothers?.length ?? 0) === 0 && userIds.size === 0) {
    console.log(`No mother or auth account found for ${phone}.`);
  } else {
    console.log(`Done — ${phone} cleanly removed.`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
