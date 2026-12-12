/**
 * End-to-end check of SOS, the ASHA side, chat, Ask and check-in against a running API and the
 * real Supabase project (test-number logins, no SMS sent: start the API with TWILIO_VERIFIED_NUMBERS=
 * so every Twilio send is skipped and logged).
 *
 *   npm run e2e:care -- --api http://localhost:8090      then  npm run db:seed  to reset.
 */
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { flags } from './lib/content';

const ADDED = '+919999900008';
const f = flags(process.argv.slice(2));
const API = String(f.flag('api') ?? 'http://localhost:8090').replace(/\/$/, '');
const need = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`${k} is not set`); return v; };
const sb = createClient(need('SUPABASE_URL'), need('SUPABASE_PUBLISHABLE_KEY'), { auth: { persistSession: false } });
const sql = postgres(need('SUPABASE_DB_URL'), { max: 1, onnotice: () => {} });
let failures = 0;
function check(what: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? '  ✓' : '  ✗'} ${what}${!ok && detail !== undefined ? `  → ${JSON.stringify(detail).replace(/\+\d{8,}/g, "+…").slice(0, 400)}` : ''}`);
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
  return async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${API}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as any };
  };
}

async function main() {
  const mom = client(await login(need('DEMO_MOTHER_PHONE')));
  const asha = client(await login(need('DEMO_ASHA_PHONE_TN')));

  console.log('SOS');
  const id = randomUUID();
  let r = await mom('POST', '/sos', { id, category: 'bleeding', lat: 10.0302, lng: 78.3394, accuracy: 20 });
  check('mother starts SOS', r.status === 200 && r.json.created === true, r.json);
  check('trial: Twilio sends skipped, not failed', Object.values(r.json.channels ?? {}).every((c: any) => c.status !== 'failed'), r.json.channels);
  r = await mom('POST', '/sos', { id, category: 'bleeding' });
  check('replay is idempotent', r.status === 200 && r.json.created === false, r.json);
  r = await asha('GET', '/asha/today');
  check('ASHA Today lists the SOS', r.status === 200 && r.json.emergencies.some((e: any) => e.payload?.sosId === id), r.json.emergencies);
  r = await asha('GET', `/sos/${id}`);
  check('ASHA sees who and where', r.status === 200 && !!r.json.mother?.name && r.json.at?.lat > 10, { mother: r.json.mother?.name, at: r.json.at });
  r = await asha('POST', `/sos/${id}/ack`);
  check('ASHA: I\'m going', r.status === 200 && r.json.ticks?.ashaComing === true, r.json);
  r = await mom('GET', `/sos/${id}`);
  check('mother sees ASHA coming', r.json.ticks?.ashaComing === true && r.json.mother === undefined, r.json);
  r = await mom('POST', `/sos/${id}/resolve`, { outcome: 'false_alarm' });
  check('mother closes: mistake', r.status === 200 && r.json.status === 'resolved', r.json);

  console.log('Chat');
  r = await mom('POST', '/chat/send', { text: 'எனக்கு நிறைய ரத்தம் வருது', lang: 'ta' });
  check('danger words in chat raise an urgent alert', r.status === 200 && r.json.danger === 'bleeding', r.json);
  r = await asha('GET', '/asha/today');
  const lakshmi = r.json.mothers?.find((m: any) => m.name === 'Lakshmi')?.id;
  check('unread chat shows on Today', r.json.unreadChats?.some((c: any) => c.motherId === lakshmi), r.json.unreadChats);
  r = await asha('GET', `/chat?motherId=${lakshmi}`);
  check('ASHA reads the thread', r.status === 200 && r.json.messages.length > 0, r.json);
  r = await asha('POST', '/chat/send', { motherId: lakshmi, text: 'நான் வர்றேன்', lang: 'ta' });
  check('ASHA replies', r.status === 200, r.json);
  r = await mom('GET', '/chat');
  check('mother gets the reply', r.json.messages?.some((m: any) => m.sender_role === 'asha'), r.json);

  console.log('Ask and check-in');
  r = await mom('POST', '/ask', { text: 'Can I eat papaya?', lang: 'en' });
  check('papaya → reviewed FAQ', r.status === 200 && r.json.faq === 'faq.food.papaya', r.json);
  r = await mom('POST', '/ask', { text: 'I have a bad headache and my face is swollen', lang: 'en' });
  check('headache + swelling → danger', r.status === 200 && r.json.danger === 'pre_eclampsia', r.json);
  r = await mom('POST', '/ask', { text: 'Which tablet should I take for fever?', lang: 'en' });
  check('medicine question escalates', r.status === 200 && r.json.escalate === true && !r.json.faq, r.json);
  r = await mom('POST', '/checkins', { mood: 'low', phoneTime: 'evening' });
  check('check-in saved', r.status === 200, r.json);

  console.log('ASHA side');
  r = await asha('GET', `/asha/mothers/${lakshmi}`);
  check('mother detail with asks and alerts', r.status === 200 && r.json.asks.length >= 1 && r.json.alerts.some((a: any) => a.type === 'low_mood'), { asks: r.json.asks?.length, alerts: r.json.alerts?.map((a: any) => a.type) });
  const ck = r.json.bundle?.checkups?.find((c: any) => !c.doneAt) ?? r.json.bundle?.checkups?.[0];
  r = await asha('POST', `/asha/mothers/${lakshmi}/close`, { kind: 'checkup', checkupId: ck?.id, values: { hb: '10.8' } });
  check('closer: check-up done', r.status === 200, r.json);
  r = await asha('POST', `/asha/mothers/${lakshmi}/close`, { kind: 'visit', note: 'BP normal. Told her to take iron daily.' });
  check('closer: visit logged', r.status === 200, r.json);
  r = await asha('GET', `/asha/mothers/00000000-0000-4000-8000-000300000099`);
  check('another ASHA\'s mother is hidden', r.status === 404, r.status);
  await sql`delete from public.mothers where phone = ${ADDED}`;
  r = await asha('POST', '/asha/mothers', { name: 'Test Meena', phone: ADDED, village: 'Melur', months: 3 });
  check('add mother → invite (SMS skipped in trial)', r.status === 200 && r.json.id, r.json);
  r = await mom('GET', '/asha/today');
  check('a mother cannot open ASHA Today', r.status === 403, r.status);
  await sql`delete from public.mothers where phone = ${ADDED}`;
}

main().catch((e) => { console.error(e); failures++; }).finally(async () => {
  await sql.end();
  console.log(failures ? `\n${failures} failed` : '\nall passed');
  process.exit(failures ? 1 : 0);
});
