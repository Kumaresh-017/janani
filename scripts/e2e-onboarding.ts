/**
 * End-to-end check of registration against a running API and the real Supabase project:
 * real phone-OTP logins (Supabase test numbers, no SMS sent), then both doors.
 *
 *   npm run e2e:onboarding -- --api http://localhost:8090
 *
 * Door A: Lakshmi (DEMO_MOTHER_PHONE) confirms, answers the shared-phone question → Home.
 * Door B: +919999900009 answers all 8 questions → her ASHA gets an "unverified" alert.
 * Afterwards the Door B mother and her login are deleted, and Lakshmi is reset by `npm run db:seed`.
 * Contacts use a made-up number, so the trial Twilio account skips the SMS (logged, not sent).
 */
import { createClient } from '@supabase/supabase-js';
import postgres from 'postgres';
import { flags } from './lib/content';

const DOOR_B_PHONE = '+919999900009';
const f = flags(process.argv.slice(2));
const API = String(f.flag('api') ?? 'http://localhost:8090').replace(/\/$/, '');
const need = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`${k} is not set`); return v; };

const sb = createClient(need('SUPABASE_URL'), need('SUPABASE_PUBLISHABLE_KEY'), { auth: { persistSession: false } });
const sql = postgres(need('SUPABASE_DB_URL'), { max: 1, onnotice: () => {} });

let failures = 0;
/** A tiny well-formed JPEG carrying an EXIF block, like a phone photo with GPS. */
function jpegWithExif(): Uint8Array {
  const seg = (marker: number, data: Buffer) => Buffer.concat([Buffer.from([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 0xff]), data]);
  return new Uint8Array(Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
    seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0GPS', 'latin1'), Buffer.alloc(2000, 7)])),
    seg(0xdb, Buffer.alloc(65, 1)),
    Buffer.from([0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 0x3f, 0]),
    Buffer.alloc(3000, 0x55),
    Buffer.from([0xff, 0xd9]),
  ]));
}

function check(what: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? '  ✓' : '  ✗'} ${what}${!ok && detail !== undefined ? `  → ${JSON.stringify(detail)}` : ''}`);
  if (!ok) failures++;
}

async function login(phone: string): Promise<string> {
  await sb.auth.signOut();
  const sent = await sb.auth.signInWithOtp({ phone });
  if (sent.error) throw new Error(`otp send: ${sent.error.message}`);
  const v = await sb.auth.verifyOtp({ phone, token: need('DEMO_OTP'), type: 'sms' });
  if (v.error || !v.data.session) throw new Error(`otp verify: ${v.error?.message}`);
  return v.data.session.access_token;
}

function client(token: string) {
  return async (method: string, path: string, body?: unknown, type = 'application/json') => {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': type } : {}) },
      body: body === undefined ? undefined : type === 'application/json' ? JSON.stringify(body) : (body as BodyInit),
    });
    const json = (await res.json().catch(() => ({}))) as any;
    return { status: res.status, json };
  };
}

async function doorA() {
  console.log('Door A — Lakshmi');
  const call = client(await login(need('DEMO_MOTHER_PHONE')));
  let r = await call('GET', '/me');
  check('/me: mother, Door A, not yet consented', r.status === 200 && r.json.onboarding?.door === 'A' && !r.json.onboarding.consented, r.json);
  check('/me: two steps (confirm, shared phone)', r.json.onboarding?.next === 'doorA' && r.json.onboarding.remaining === 2, r.json.onboarding);
  check('/me: her ASHA is Selvi, contact number masked', r.json.asha?.name === 'Selvi' && /^••••\d{4}$/.test(r.json.onboarding?.contacts?.[0]?.phone ?? ''), r.json);
  r = await call('PUT', '/onboarding', { answer: { step: 'shared', value: false } });
  check('answers refused before consent', r.status === 409 && r.json.error === 'consent_required', r.json);
  r = await call('PUT', '/onboarding', { lang: 'ta', consent: { version: 'v1' } });
  check('consent saved', r.status === 200 && r.json.onboarding.consented, r.json);
  r = await call('PUT', '/onboarding', { answer: { step: 'doorA', confirmed: true } });
  check('confirmed → next: shared', r.json.onboarding?.next === 'shared', r.json);
  r = await call('PUT', '/onboarding', { answer: { step: 'shared', value: false } });
  check('done: onboarded, active, exact month', r.json.onboarding?.next === 'done' && r.json.mother?.onboarded && r.json.mother.status === 'active' && !r.json.mother.approx, r.json.mother);
  const [m] = await sql`select consent_version, lang, onboarded_at from public.mothers where phone = ${need('DEMO_MOTHER_PHONE')}`;
  check('database: consent v1, Tamil, onboarded_at set', m?.consent_version === 'v1' && m.lang === 'ta' && !!m.onboarded_at, m);
}

async function doorB() {
  console.log('Door B — new number');
  const [{ id: SELVI }] = await sql`select id from public.ashas where name = 'Selvi'`;
  const call = client(await login(DOOR_B_PHONE));
  let r = await call('GET', '/me');
  check('/me: Door B, nothing stored yet', r.json.onboarding?.door === 'B' && r.json.mother === null && r.json.onboarding.next === 'name', r.json);
  r = await call('PUT', '/onboarding', { lang: 'ta', consent: { version: 'v1' } });
  check('consent creates her record', r.status === 200 && !!r.json.mother?.id, r.json);
  const steps: [string, object][] = [
    ['name', { step: 'name', name: 'Test Meena' }],
    ['months: don\'t know', { step: 'months', months: 'unknown' }],
    ['last period: July', { step: 'lmpMonth', month: 7 }],
    ['early in the month', { step: 'lmpPart', part: 'early' }],
    ['first baby', { step: 'first', value: true }],
  ];
  for (const [what, answer] of steps) {
    r = await call('PUT', '/onboarding', { answer });
    check(what, r.status === 200, r.json);
  }
  check('rough due date from the ladder', r.json.mother?.month != null && r.json.mother.approx === true, r.json.mother);
  const place = await call('GET', '/onboarding/place?lat=10.031&lng=78.338');
  check('GPS near Melur → "Are you in Melur?"', place.json.place?.village === 'Melur' && place.json.place.state === 'TN', place.json);
  r = await call('PUT', '/onboarding', { answer: { step: 'place', village: 'Melur', state: 'TN', district: 'Madurai', lat: 10.031, lng: 78.338 } });
  check('next: landmark', r.json.onboarding?.next === 'landmark', r.json.onboarding);
  r = await call('POST', '/onboarding/file?kind=landmark', new Uint8Array(4000).fill(7), 'audio/mp4');
  check('landmark clip stored in voice/', r.status === 200 && r.json.onboarding?.next === 'asha', r.json);
  const ashas = await call('GET', '/onboarding/ashas');
  check('ASHA cards near her: Selvi first', ashas.json.ashas?.[0]?.name === 'Selvi', ashas.json);
  r = await call('PUT', '/onboarding', { answer: { step: 'asha', ashaId: ashas.json.ashas?.[0]?.id } });
  check('next: contact', r.json.onboarding?.next === 'contact', r.json.onboarding);
  const c = await call('POST', '/onboarding/contact', { name: 'Ravi', relation: 'husband', phone: '9000000009' });
  check('contact saved; trial Twilio skips the unverified number', c.status === 200 && c.json.sms === 'skipped_unverified', c.json);
  r = await call('POST', '/onboarding/file?kind=card', jpegWithExif(), 'image/jpeg');
  check('MCP card photo stored in papers/ → next: shared', r.status === 200 && r.json.onboarding?.next === 'shared', r.json);
  r = await call('PUT', '/onboarding', { answer: { step: 'shared', value: true } });
  check('done, shared-phone mode on', r.json.onboarding?.next === 'done' && r.json.mother?.onboarded && r.json.mother.sharedPhone, r.json.mother);

  const id = r.json.mother?.id;
  const [m] = await sql`select edd_source, gravida, asha_id, landmark_audio_url, mcp_photo_url from public.mothers where id = ${id}`;
  check('database: lmp_month date, first baby, ASHA, both files', m?.edd_source === 'lmp_month' && m.gravida === 1 && m.asha_id === SELVI && !!m.landmark_audio_url && !!m.mcp_photo_url, m);
  const alerts = await sql`select type, asha_id from public.alerts where mother_id = ${id}`;
  check('Selvi has an "unverified" alert (Verify queue)', alerts.some((a) => a.type === 'unverified' && a.asha_id === SELVI), alerts);
  const ups = await sql`select kind from public.checkups where mother_id = ${id} order by due_date`;
  check('check-up plan created', ups.length >= 2, ups);
  const admin0 = createClient(need('SUPABASE_URL'), need('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const card = m?.mcp_photo_url ? await admin0.storage.from('papers').download(m.mcp_photo_url) : null;
  const cardBytes = card?.data ? Buffer.from(await card.data.arrayBuffer()) : null;
  check('stored card photo has no EXIF (no GPS)', !!cardBytes && !cardBytes.includes(Buffer.from('Exif')) && cardBytes[0] === 0xff && cardBytes[1] === 0xd8, cardBytes?.length);
  const ev = await sql`select kind from public.event_log where mother_id = ${id}`;
  check('event log: started, uploads, SMS skip, done', ['onboarding.started', 'upload.landmark', 'twilio.skipped_unverified', 'onboarding.done'].every((k) => ev.some((e) => e.kind === k)), ev.map((e) => e.kind));

  // Clean up: her files, her record (cascades), her login.
  const files = await sql`select name, bucket_id from storage.objects where name like ${id + '/%'}`;
  const admin = createClient(need('SUPABASE_URL'), need('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  for (const b of ['voice', 'papers']) {
    const names = files.filter((x) => x.bucket_id === b).map((x) => x.name);
    if (names.length) await admin.storage.from(b).remove(names);
  }
  await sql`delete from public.mothers where id = ${id}`;
  const [u] = await sql`select id from auth.users where phone = ${DOOR_B_PHONE.slice(1)}`;
  if (u) await admin.auth.admin.deleteUser(u.id);
  console.log('  (Door B test mother, files and login removed)');
}

try {
  const h = await fetch(`${API}/healthz`).then((r) => r.json()).catch(() => null);
  if (!h?.ok) throw new Error(`API not reachable at ${API}`);
  await doorA();
  await doorB();
} catch (e) {
  console.error('✗', (e as Error).message);
  failures++;
} finally {
  await sb.auth.signOut();
  await sql.end();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed — run `npm run db:seed` to reset Lakshmi');
process.exit(failures ? 1 : 0);
