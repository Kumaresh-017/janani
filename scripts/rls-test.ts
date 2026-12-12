/**
 * Row-level security tests against the real Supabase database:  npm run db:test-rls
 *
 * Everything runs inside ONE transaction that is always rolled back, so nothing is left behind.
 * It creates test ASHAs, mothers and auth users (+9100000090xx, not real numbers), then acts as
 * each user exactly like PostgREST does (role `authenticated` + JWT claims) and checks what they
 * can see and change.
 */
import type postgres from 'postgres';
import { connect } from './lib/db';

type Tx = postgres.TransactionSql;
type Outcome<T> = { ok: true; value: T } | { ok: false; error: string };

const ROLLBACK = Symbol('rollback');
const results: { name: string; pass: boolean; detail?: string }[] = [];
const check = (name: string, pass: boolean, detail?: string) => results.push({ name, pass, detail });

const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort();
const same = (a: string[], b: string[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

async function run(tx: Tx) {
  // ── setup (as postgres) ──
  const [asha1] = await tx<{ id: string }[]>`insert into public.ashas (phone, name, state) values ('+910000009001', 'Test ASHA 1', 'TN') returning id`;
  const [asha2] = await tx<{ id: string }[]>`insert into public.ashas (phone, name, state) values ('+910000009002', 'Test ASHA 2', 'UP') returning id`;
  const [mA] = await tx<{ id: string }[]>`insert into public.mothers (phone, name, asha_id, state) values ('+910000009101', 'Test A', ${asha1!.id}, 'TN') returning id`;
  const [mC] = await tx<{ id: string }[]>`insert into public.mothers (phone, name, asha_id, state) values ('+910000009103', 'Test C', ${asha2!.id}, 'UP') returning id`;

  const newUser = async (phone: string) => {
    const [u] = await tx<{ id: string }[]>`insert into auth.users (id, phone, aud, role) values (gen_random_uuid(), ${phone}, 'authenticated', 'authenticated') returning id`;
    return u!.id;
  };
  // auth stores phones without '+'; the trigger normalises
  const uAsha1 = await newUser('910000009001');
  const uAsha2 = await newUser('910000009002');
  const uA = await newUser('910000009101');
  const uB = await newUser('910000009102'); // self sign-up, no mother row yet
  const uC = await newUser('910000009103');
  const uStranger = await newUser('910000009199');

  // trigger results
  const prof = await tx<{ id: string; role: string; phone: string }[]>`select id, role, phone from public.profiles where id in ${tx([uAsha1, uA, uStranger])}`;
  const role = (u: string) => prof.find((p) => p.id === u)?.role;
  const [a1] = await tx<{ user_id: string }[]>`select user_id from public.ashas where id = ${asha1!.id}`;
  const [ma] = await tx<{ user_id: string }[]>`select user_id from public.mothers where id = ${mA!.id}`;
  check('trigger: allow-listed phone gets the asha role', role(uAsha1) === 'asha' && a1?.user_id === uAsha1);
  check('trigger: invited mother is linked by phone on first login', role(uA) === 'mother' && ma?.user_id === uA);
  check('trigger: unknown phone becomes a mother with no record', role(uStranger) === 'mother');
  check('trigger: phone stored as E.164', prof.find((p) => p.id === uA)?.phone === '+910000009101');

  // activity for A and C
  const sosA = crypto.randomUUID();
  const sosC = crypto.randomUUID();
  for (const [m, sos] of [[mA!.id, sosA], [mC!.id, sosC]] as const) {
    await tx`insert into public.checkups (mother_id, kind, due_date) values (${m}, 'ANC1', current_date)`;
    await tx`insert into public.alerts (mother_id, asha_id, type) values (${m}, ${m === mA!.id ? asha1!.id : asha2!.id}, 'missed_checkup')`;
    await tx`insert into public.sos_events (id, mother_id, category) values (${sos}, ${m}, 'bleeding')`;
    await tx`insert into public.chat_messages (mother_id, sender_role, orig_lang, orig_text) values (${m}, 'system', 'en', 'hello')`;
    await tx`insert into public.event_log (mother_id, sos_id, kind, channel) values (${m}, ${sos}, 'sos.started', 'app')`;
    await tx`insert into storage.objects (bucket_id, name) values ('papers', ${m + '/mcp.jpg'})`;
  }
  await tx`insert into public.devices (user_id, expo_push_token, platform) values (${uA}, 'ExponentPushToken[test-a]', 'android'), (${uC}, 'ExponentPushToken[test-c]', 'ios')`;

  // ── act as a user, inside a savepoint that is always rolled back ──
  async function as<T>(uid: string | null, fn: (q: Tx) => Promise<T>): Promise<Outcome<T>> {
    let value: T | undefined;
    try {
      await tx.savepoint(async (sp) => {
        const claims = JSON.stringify(uid ? { sub: uid, role: 'authenticated' } : { role: 'anon' });
        await sp`select set_config('request.jwt.claims', ${claims}, true)`;
        await sp.unsafe(uid ? 'set local role authenticated' : 'set local role anon');
        value = await fn(sp as unknown as Tx);
        throw ROLLBACK;
      });
    } catch (e) {
      if (e === ROLLBACK) return { ok: true, value: value as T };
      return { ok: false, error: (e as Error).message };
    }
    return { ok: true, value: value as T };
  }
  const rows = async (uid: string | null, table: string, extra = '') =>
    as(uid, (q) => q.unsafe<{ id: string }[]>(`select id::text as id from public.${table} ${extra}`));
  const count = async (uid: string | null, table: string) => {
    const r = await rows(uid, table);
    return r.ok ? r.value.length : -1;
  };
  const affected = async (uid: string, query: (q: Tx) => Promise<{ count: number }>) => {
    const r = await as(uid, query);
    return r.ok ? r.value.count : -1;
  };
  const fails = async (uid: string | null, query: (q: Tx) => Promise<unknown>) => !(await as(uid, query)).ok;

  // ── mother A ──
  const seenByA = await rows(uA, 'mothers');
  check('mother sees only her own record', seenByA.ok && same(ids(seenByA.value), [mA!.id]));
  for (const t of ['checkups', 'alerts', 'sos_events', 'chat_messages', 'event_log']) {
    check(`mother sees only her own ${t}`, (await count(uA, t)) === 1);
  }
  check('mother sees only her own devices', (await count(uA, 'devices')) === 1);
  const ashaSeen = await rows(uA, 'ashas');
  check('mother sees only her own ASHA', ashaSeen.ok && same(ids(ashaSeen.value), [asha1!.id]));
  check('mother cannot update another mother', (await affected(uA, (q) => q`update public.mothers set name = 'x' where id = ${mC!.id}`)) === 0);
  check('mother can update her own name', (await affected(uA, (q) => q`update public.mothers set name = 'Lakshmi T' where id = ${mA!.id}`)) === 1);
  check('mother cannot verify her own due date', await fails(uA, (q) => q`update public.mothers set edd_verified = true where id = ${mA!.id}`));
  check('mother cannot change her ASHA', await fails(uA, (q) => q`update public.mothers set asha_id = ${asha2!.id} where id = ${mA!.id}`));
  check('mother cannot make herself an ASHA', await fails(uA, (q) => q`update public.profiles set role = 'asha' where id = ${uA}`));
  check('mother cannot create an SOS directly (API only)', await fails(uA, (q) => q`insert into public.sos_events (id, mother_id, category) values (gen_random_uuid(), ${mA!.id}, 'other')`));
  check('mother cannot create alerts directly (API only)', await fails(uA, (q) => q`insert into public.alerts (mother_id, type) values (${mA!.id}, 'question')`));
  check('mother cannot write the audit log', await fails(uA, (q) => q`insert into public.event_log (mother_id, kind) values (${mA!.id}, 'fake')`));
  check('mother can add a location ping to her open SOS', !(await fails(uA, (q) => q`insert into public.location_pings (sos_id, lat, lng) values (${sosA}, 10.0, 78.3)`)));
  check('mother cannot add pings to another SOS', await fails(uA, (q) => q`insert into public.location_pings (sos_id, lat, lng) values (${sosC}, 10.0, 78.3)`));
  check('mother cannot mark a check-up verified', await fails(uA, (q) => q`insert into public.checkups (mother_id, kind, due_date, verified_by) values (${mA!.id}, 'USG', current_date, ${asha1!.id})`));
  check('mother can mark chat read', (await affected(uA, (q) => q`update public.chat_messages set read_at = now() where mother_id = ${mA!.id}`)) === 1);
  check('mother cannot edit chat text', await fails(uA, (q) => q`update public.chat_messages set orig_text = 'changed' where mother_id = ${mA!.id}`));
  const papersA = await as(uA, (q) => q<{ name: string }[]>`select name from storage.objects where bucket_id = 'papers'`);
  check('storage: mother sees only her own papers', papersA.ok && papersA.value.length === 1 && papersA.value[0]!.name.startsWith(mA!.id));

  // ── ASHA 1 ──
  const seenByAsha1 = await rows(uAsha1, 'mothers');
  check('ASHA sees only her assigned mothers', seenByAsha1.ok && same(ids(seenByAsha1.value), [mA!.id]));
  check("ASHA sees her mothers' audit log only", (await count(uAsha1, 'event_log')) === 1);
  check("ASHA sees her mothers' SOS only", (await count(uAsha1, 'sos_events')) === 1);
  check('ASHA can acknowledge her alert', (await affected(uAsha1, (q) => q`update public.alerts set ack_at = now(), ack_by = ${uAsha1} where mother_id = ${mA!.id}`)) === 1);
  check("ASHA cannot touch another ASHA's alert", (await affected(uAsha1, (q) => q`update public.alerts set ack_at = now() where mother_id = ${mC!.id}`)) === 0);
  check('ASHA cannot rewrite an alert', await fails(uAsha1, (q) => q`update public.alerts set severity = 'urgent' where mother_id = ${mA!.id}`));
  check('ASHA can verify her mother\'s due date', (await affected(uAsha1, (q) => q`update public.mothers set edd_verified = true where id = ${mA!.id}`)) === 1);
  check('ASHA can verify a check-up as herself', (await affected(uAsha1, (q) => q`update public.checkups set done_at = now(), verified_by = ${asha1!.id} where mother_id = ${mA!.id}`)) === 1);
  check('ASHA cannot verify as another ASHA', await fails(uAsha1, (q) => q`update public.checkups set verified_by = ${asha2!.id} where mother_id = ${mA!.id}`));
  check('ASHA cannot reassign a mother', await fails(uAsha1, (q) => q`update public.mothers set asha_id = ${asha2!.id} where id = ${mA!.id}`));
  check('ASHA cannot sign up as a mother', await fails(uAsha1, (q) => q`insert into public.mothers (user_id, name) values (${uAsha1}, 'x')`));
  const papersAsha1 = await as(uAsha1, (q) => q<{ name: string }[]>`select name from storage.objects where bucket_id = 'papers'`);
  check("storage: ASHA sees her mothers' papers only", papersAsha1.ok && papersAsha1.value.length === 1);

  // ── ASHA 2 ──
  const seenByAsha2 = await rows(uAsha2, 'mothers');
  check('second ASHA sees only her own mother', seenByAsha2.ok && same(ids(seenByAsha2.value), [mC!.id]));

  // ── self sign-up (mother B) ──
  check('self sign-up can create her own record', !(await fails(uB, (q) => q`insert into public.mothers (user_id, name, state) values (${uB}, 'Test B', 'MH')`)));
  check('self sign-up cannot pick an ASHA', await fails(uB, (q) => q`insert into public.mothers (user_id, name, asha_id) values (${uB}, 'Test B', ${asha1!.id})`));
  check('cannot create a record for someone else', await fails(uB, (q) => q`insert into public.mothers (user_id, name) values (${uStranger}, 'x')`));

  // ── outsiders ──
  check('logged-in stranger sees no mothers', (await count(uStranger, 'mothers')) === 0);
  check('logged-in stranger sees no check-ups', (await count(uStranger, 'checkups')) === 0);
  const anon = await rows(null, 'mothers');
  check('not logged in: no access to mothers', !anon.ok || anon.value.length === 0, anon.ok ? undefined : 'permission denied (expected)');
  check('not logged in: no access to facilities', (await count(null, 'facilities')) <= 0);
  check('logged in: reference data readable', (await as(uA, (q) => q`select 1 from public.state_numbers limit 1`)).ok);
}

const sql = connect();
try {
  await sql.begin(async (tx) => {
    await run(tx);
    throw ROLLBACK;
  });
} catch (e) {
  if (e !== ROLLBACK) {
    console.error('RLS test setup failed:', (e as Error).message);
    process.exitCode = 2;
  }
} finally {
  await sql.end();
}

if (results.length) {
  for (const r of results) console.log(`${r.pass ? '  ✓' : '  ✗'} ${r.name}${r.detail && !r.pass ? ` (${r.detail})` : ''}`);
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed}/${results.length} passed (all test rows rolled back)`);
  if (failed) process.exitCode = 1;
}
