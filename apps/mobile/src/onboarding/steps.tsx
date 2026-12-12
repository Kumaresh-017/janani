import { cleanAnswer, isDontKnow, nearestState, parseMonths, parseName, phoneForReadback, type LangCode } from '@janani/shared';
import { Contact } from 'expo-contacts';
import * as Device from 'expo-device';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';

import { api, ApiError, type Me, type OnbAnswer, type Relation } from '@/lib/api';
import { env } from '@/lib/env';
import { logger } from '@/lib/log';
import { cleanPhoto } from '@/lib/photo';
import { BigButton, Field, Heard, lineText, MicButton, Prompt, s, Screen, Tile, Tiles } from '@/ui/kit';
import { say, sayLines, type Line, type SpokenOption } from '@/voice/player';
import { useVoiceRecorder } from '@/voice/recorder';
import { matchOption, useAsk, yesNo } from './useAsk';

export type StepProps = {
  lang: LangCode;
  me: Me;
  /** Save one answer; resolves once the server has it (the screen then moves on). */
  submit: (a: OnbAnswer) => Promise<void>;
  /** For steps that save through their own route (contact, uploads). */
  setMe: (m: Me) => void;
  progress: { done: number; total: number };
};

type Option<K extends string> = { key: K; label: string; icon?: string; tone?: 'yes' | 'no' };

const YES_NO: Option<'yes' | 'no'>[] = [
  { key: 'yes', label: 'common.yes', icon: '✅', tone: 'yes' },
  { key: 'no', label: 'common.no', icon: '❌', tone: 'no' },
];
const YES_NO_UNSURE: Option<'yes' | 'no' | 'unsure'>[] = [...YES_NO, { key: 'unsure', label: 'common.notSure', icon: '🤔' }];

/**
 * A question answered by voice or tapping a tile. Always speaks the prompt, then reads each
 * selectable option aloud while highlighting its tile so she knows which one to tap or say,
 * and auto-listens for her spoken answer.
 */
function Choice<K extends string>({ p, lines, reask, options, spokenOptions, onActiveOption, columns = 2, parse, onChoose, footer }: {
  p: StepProps; lines: Line[]; reask?: string; options: Option<K>[];
  spokenOptions?: readonly SpokenOption[]; onActiveOption?: (i: number) => void;
  columns?: 1 | 2 | 3; parse?: (text: string) => K | null; onChoose: (k: K) => Promise<void> | void; footer?: ReactNode;
}) {
  const { lang } = p;
  const [chosen, setChosen] = useState<K | null>(null);
  const [active, setActive] = useState(-1);
  const busy = useRef(false);
  const choose = async (k: K, spoken = false) => {
    if (busy.current) return;
    busy.current = true;
    setChosen(k);
    setActive(-1);
    onActiveOption?.(-1);
    try {
      // Fire-and-forget the tile's own label so the tap advances immediately (no blocking TTS wait).
      const opt = options.find((o) => o.key === k);
      if (!spoken && opt) void say(opt.label, lang);
      await onChoose(k);
    } finally {
      busy.current = false;
    }
  };
  const q = useAsk<K>({
    lang, lines, reask,
    options: spokenOptions ?? options.map((o) => ({ id: o.label })),
    onOption: (i) => { setActive(i); onActiveOption?.(i); },
    autoListen: true,
    parse: (t) => parse?.(t) ?? matchOption(t, lang, options),
    onAnswer: (k) => void choose(k, true),
  });
  const text = lines.map((l) => lineText(l.id, lang, l.params)).join(' ');
  return (
    <Screen progress={p.progress} footer={<>
      {!q.tilesOnly ? <MicButton {...q.mic} onPress={q.mic.start} label={micLabel(q.mic.phase, lang)} /> : null}
      {footer}
    </>}>
      <Prompt text={text} mood={q.speaking ? 'speaking' : q.mic.phase === 'listening' ? 'listening' : q.thinking ? 'thinking' : 'idle'} onReplay={q.replay} />
      {q.heard ? <Heard text={q.heard} /> : null}
      <Tiles columns={columns}>
        {options.map((o, i) => (
          <Tile key={o.key} testID={`opt-${o.key}`} label={lineText(o.label, lang)} icon={o.icon} tone={o.tone}
            active={active === i} selected={chosen === o.key} onPress={() => { q.touch(); void choose(o.key); }} />
        ))}
      </Tiles>
    </Screen>
  );
}

export function micLabel(phase: string, lang: LangCode): string {
  return phase === 'listening' ? lineText('ui.listening', lang) : phase === 'thinking' ? lineText('ui.oneMoment', lang) : '';
}

const yn = (t: string) => { const v = yesNo(t); return v == null ? null : v ? 'yes' : 'no'; };
const ynu = (t: string) => (isDontKnow(t) ? 'unsure' : yn(t));

// ── Door A: "Are you Lakshmi from Melur? Selvi akka added you." ──────────────────────────
export function DoorA(p: StepProps) {
  const m = p.me.mother!;
  const lines: Line[] = [
    ...(p.me.onboarding!.remaining === 2 ? [{ id: 'onb.missingOnly' }] : []),
    { id: 'doorA.ask', params: { name: m.name ?? '', village: m.village ?? '', asha: p.me.asha?.name ?? '' } },
  ];
  return (
    <Choice p={p} lines={lines} options={YES_NO} parse={yn} onChoose={async (k) => {
      if (k === 'no') await say('doorA.notMe', p.lang);
      await p.submit({ step: 'doorA', confirmed: k === 'yes' });
    }} />
  );
}

// ── 1. Name: voice, read back, or typed ─────────────────────────────────────────────────
export function NameStep(p: StepProps) {
  const { lang } = p;
  const [heardName, setHeardName] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const intro = p.me.onboarding!.door === 'B' && p.progress.done === 0;
  const q = useAsk<string>({
    lang, lines: [...(intro ? [{ id: 'onb.intro' }] : []), { id: 'onb.name.ask' }], reask: 'onb.name.reask',
    parse: parseName, onAnswer: (n) => setHeardName(n),
  });
  const save = async (name: string) => { setBusy(true); try { await p.submit({ step: 'name', name }); } finally { setBusy(false); } };

  if (heardName) {
    return (
      <Choice key={heardName} p={p} lines={[{ id: 'onb.name.readback', params: { name: heardName } }]} options={YES_NO} parse={yn}
        onChoose={async (k) => { if (k === 'yes') await save(heardName); else { setHeardName(null); setTyping(false); } }}
        footer={<BigButton kind="quiet" label={lineText('ui.typeInstead', lang)} icon="⌨️" onPress={() => { setHeardName(null); setTyping(true); }} />} />
    );
  }
  return (
    <Screen progress={p.progress} footer={typing || q.tilesOnly
      ? <BigButton label={lineText('ui.next', lang)} icon="➜" onPress={() => void save(typed.trim())} disabled={!cleanAnswer(typed)} busy={busy} />
      : <>
          <MicButton {...q.mic} onPress={q.mic.start} label={q.mic.phase === 'listening' ? lineText('ui.listening', lang) : ''} />
          <BigButton kind="quiet" label={lineText('ui.typeInstead', lang)} icon="⌨️" onPress={() => { q.touch(); setTyping(true); }} />
        </>}>
      <Prompt text={lineText('onb.name.ask', lang)} mood={q.speaking ? 'speaking' : q.mic.phase === 'listening' ? 'listening' : 'idle'} onReplay={q.replay} />
      {q.heard ? <Heard text={q.heard} /> : null}
      {typing || q.tilesOnly ? <Field value={typed} onChangeText={setTyped} autoFocus autoCapitalize="words" maxLength={60} testID="name" onSubmitEditing={(e) => { const t = e.nativeEvent.text; if (cleanAnswer(t)) void save(t.trim()); }} /> : null}
    </Screen>
  );
}

// ── 2. Months, and the date ladder when she doesn't know ───────────────────────────────
const MONTHS = Array.from({ length: 9 }, (_, i) => ({ key: String(i + 1), label: `onb.month.${i + 1}`, icon: String(i + 1) }));
const DK = { key: 'dk', label: 'common.dontKnow', icon: '🤷‍♀️' } as const;

export function MonthsStep(p: StepProps) {
  return (
    <Choice p={p} lines={[{ id: 'onb.months.ask' }]} reask="onb.months.reask" columns={3}
      options={[...MONTHS, DK]}
      parse={(t) => (isDontKnow(t) ? 'dk' : (() => { const n = parseMonths(t); return n && n >= 1 && n <= 9 ? String(n) : null; })())}
      onChoose={(k) => p.submit({ step: 'months', months: k === 'dk' ? 'unknown' : Number(k) })} />
  );
}

// Calendar months with a festival or season to remember them by.
const CAL_ICON = ['🪁', '💐', '🎨', '🌾', '☀️', '🌧️', '☔', '🦚', '🐘', '🏹', '🪔', '❄️'];
export function LmpMonthStep(p: StepProps) {
  const options = CAL_ICON.map((icon, i) => ({ key: String(i + 1), label: `date.month.${i + 1}`, icon }));
  return (
    <Choice p={p} lines={[{ id: 'date.lmp.ask' }]} columns={3} options={[...options, DK]}
      parse={(t) => (isDontKnow(t) ? 'dk' : null)}
      onChoose={(k) => p.submit({ step: 'lmpMonth', month: k === 'dk' ? 'unknown' : Number(k) })} />
  );
}

export function LmpPartStep(p: StepProps) {
  return (
    <Choice p={p} lines={[{ id: 'date.lmp.part' }]} columns={3}
      options={[{ key: 'early', label: 'date.part.early', icon: '◔' }, { key: 'middle', label: 'date.part.middle', icon: '◑' }, { key: 'late', label: 'date.part.late', icon: '◕' }]}
      onChoose={async (k) => {
        // Speak before submitting: the next question would cut this line off.
        await say('date.approx', p.lang);
        await p.submit({ step: 'lmpPart', part: k as 'early' | 'middle' | 'late' });
      }} />
  );
}

export function SignStep(p: StepProps & { which: 'moving' | 'belly' }) {
  return (
    <Choice key={p.which} p={p} lines={[{ id: `date.${p.which}.ask` }]} options={YES_NO_UNSURE} columns={3} parse={ynu}
      onChoose={async (k) => {
        const value = k === 'unsure' ? null : k === 'yes';
        // The ladder ends after this answer when the baby moves, or at the belly question.
        if (p.which === 'belly' || value === true) await say('date.approx', p.lang);
        await p.submit({ step: p.which, value });
      }} />
  );
}

// ── 3. First baby ───────────────────────────────────────────────────────────────────────
export function FirstStep(p: StepProps) {
  return (
    <Choice p={p} lines={[{ id: 'onb.first.ask' }]} options={YES_NO_UNSURE} columns={3} parse={ynu}
      onChoose={async (k) => {
        if (k !== 'unsure') await say(k === 'yes' ? 'onb.first.yes' : 'onb.first.no', p.lang);
        await p.submit({ step: 'first', value: k === 'unsure' ? null : k === 'yes' });
      }} />
  );
}

// ── 4. Place: "Are you in Melur?" from GPS, else she says or types the village ─────────────
type Pos = { lat: number; lng: number };
async function currentPosition(ask: boolean): Promise<Pos | null> {
  try {
    const perm = ask ? await Location.requestForegroundPermissionsAsync() : await Location.getForegroundPermissionsAsync();
    if (!perm.granted) return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 });
    const pos = last ?? await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((r) => setTimeout(() => r(null), 8000)),
    ]);
    return pos ? { lat: pos.coords.latitude, lng: pos.coords.longitude } : null;
  } catch (e) {
    logger.warn('app', 'location failed', { error: String(e) });
    return null;
  }
}

export function PlaceStep(p: StepProps) {
  const { lang } = p;
  const [stage, setStage] = useState<'locating' | 'confirm' | 'ask'>('locating');
  const [found, setFound] = useState<{ village: string; district: string | null; state: string; pos: Pos } | null>(null);
  const [pos, setPos] = useState<Pos | null>(null);

  useEffect(() => {
    void (async () => {
      const here = await currentPosition(true);
      setPos(here);
      if (here) {
        const r = await api.placeNear(here).catch(() => null);
        if (r?.place) { setFound({ ...r.place, pos: here }); setStage('confirm'); return; }
      }
      setStage('ask');
    })();
  }, []);

  if (stage === 'locating') return <Screen progress={p.progress}><Prompt text={lineText('ui.oneMoment', lang)} mood="thinking" /></Screen>;
  if (stage === 'confirm' && found) {
    return (
      <Choice p={p} lines={[{ id: 'onb.place.ask', params: { village: found.village } }]} options={YES_NO} parse={yn}
        onChoose={async (k) => {
          if (k === 'yes') await p.submit({ step: 'place', village: found.village, district: found.district, state: found.state, lat: found.pos.lat, lng: found.pos.lng });
          else setStage('ask');
        }} />
    );
  }
  const state = pos ? nearestState(pos.lat, pos.lng) : p.me.mother?.state ?? env.demoState;
  return <TextAnswer p={p} lineId="onb.place.askNoGps" maxLength={80}
    onDone={(village) => p.submit({ step: 'place', village, state: state ?? null, lat: pos?.lat ?? null, lng: pos?.lng ?? null })} />;
}

/** A free answer she says (the words are shown in the box to check) or types. */
function TextAnswer({ p, lineId, onDone, maxLength }: { p: StepProps; lineId: string; onDone: (text: string) => Promise<void>; maxLength: number }) {
  const { lang } = p;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const q = useAsk<string>({ lang, lines: [{ id: lineId }], parse: cleanAnswer, onAnswer: (t) => setText(t) });
  const ok = !!cleanAnswer(text);
  // Return passes the field's own text: state can still be a keystroke behind when she presses it.
  const send = async (value = text) => {
    if (!cleanAnswer(value) || busy) return;
    setBusy(true);
    try { await onDone(value.trim()); } finally { setBusy(false); }
  };
  return (
    <Screen progress={p.progress} footer={<>
      {!q.tilesOnly ? <MicButton {...q.mic} onPress={q.mic.start} label={q.mic.phase === 'listening' ? lineText('ui.listening', lang) : ''} /> : null}
      <BigButton label={lineText('ui.next', lang)} icon="➜" disabled={!ok} busy={busy} onPress={() => void send()} />
    </>}>
      <Prompt text={lineText(lineId, lang)} mood={q.speaking ? 'speaking' : 'idle'} onReplay={q.replay} />
      <Field value={text} onChangeText={(t) => { q.touch(); setText(t); }} maxLength={maxLength} autoCapitalize="words" testID="text" onSubmitEditing={(e) => void send(e.nativeEvent.text)} />
    </Screen>
  );
}

// ── 4b. Landmark: a short voice clip for the ambulance; never transcribed ─────────────────
export function LandmarkStep(p: StepProps) {
  const { lang } = p;
  const [busy, setBusy] = useState(false);
  const q = useAsk({ lang, lines: [{ id: 'onb.landmark.ask' }] });
  const rec = useVoiceRecorder(async (r) => {
    if (!r) { void say('common.notHeard', lang); return; }
    setBusy(true);
    try {
      const me = await api.upload('landmark', r.uri, 'audio/mp4');
      await say('onb.landmark.thanks', lang);
      p.setMe(me);
    } catch (e) {
      logger.warn('app', 'landmark upload failed', { code: e instanceof ApiError ? e.code : String(e) });
      void say('common.tryAgain', lang);
    } finally { setBusy(false); }
  });
  // No microphone: she can't record the landmark here; her ASHA notes it on her visit.
  useEffect(() => {
    if (rec.phase === 'denied') void say('common.ashaWillHelp', lang).then(() => p.submit({ step: 'landmark', skipped: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec.phase]);
  return (
    <Screen progress={p.progress} footer={<>
      <MicButton phase={busy ? 'thinking' : rec.phase} level={rec.level} onPress={() => { q.touch(); void rec.start(); }} label={rec.phase === 'listening' ? lineText('ui.listening', lang) : ''} />
      <BigButton kind="quiet" label={lineText('ui.later', lang)} onPress={() => void p.submit({ step: 'landmark', skipped: true })} />
    </>}>
      <Prompt text={lineText('onb.landmark.ask', lang)} mood={rec.phase === 'listening' ? 'listening' : q.speaking ? 'speaking' : 'idle'} onReplay={q.replay} />
      <Text style={[s.heard, { fontSize: 44 }]}>🛕 🏫 🌳</Text>
    </Screen>
  );
}

// ── 5. ASHA: photo cards of ASHAs near her ──────────────────────────────────────────────
export function AshaStep(p: StepProps) {
  const { lang } = p;
  const [ashas, setAshas] = useState<{ id: string; name: string; photoUrl: string | null; village: string | null }[] | null>(null);
  const [active, setActive] = useState(-1);
  // Respect a single in-flight choice: the footer tiles submit directly, so guard them too.
  const picking = useRef(false);
  const pick = async (ashaId: string, before?: () => Promise<void>) => {
    if (picking.current) return;
    picking.current = true;
    try { if (before) await before(); await p.submit({ step: 'asha', ashaId }); }
    finally { picking.current = false; }
  };
  useEffect(() => {
    void (async () => {
      const pos = await currentPosition(false);
      const r = await api.ashasNear(pos ?? undefined).catch(() => ({ ashas: [] }));
      setAshas(r.ashas);
    })();
  }, []);
  if (!ashas) return <Screen progress={p.progress}><Prompt text={lineText('ui.oneMoment', lang)} mood="thinking" /></Screen>;
  const options: Option<string>[] = ashas.map((a) => ({ key: a.id, label: a.name }));
  const spokenOptions: SpokenOption[] = [...ashas.map((a) => ({ text: a.name })), { id: 'common.dontKnow' }];
  return (
    <Choice p={p} lines={[{ id: 'onb.confirm.ashaExplain' }, { id: 'onb.asha.ask' }]} options={[]} spokenOptions={spokenOptions} onActiveOption={setActive} columns={2}
      parse={(t) => (isDontKnow(t) ? 'dk' : options.find((o) => t.toLowerCase().includes(o.label.toLowerCase()))?.key ?? null)}
      onChoose={async (k) => {
        await pick(k === 'dk' ? 'unknown' : k, k === 'dk' ? async () => { void say('onb.asha.dontKnow', lang); } : undefined);
      }}
      footer={
        <Tiles columns={2}>
          {[...ashas.map((a, i) => (
            <Tile key={a.id} testID={`asha-${a.name}`} label={a.name} sub={a.village ?? undefined} active={active === i}
              icon={a.photoUrl ? <Image source={{ uri: a.photoUrl }} style={{ width: 64, height: 64, borderRadius: 32 }} /> : <Initial name={a.name} />}
              onPress={() => void pick(a.id)} />
          )), (
            <Tile key="dk" label={lineText('common.dontKnow', lang)} icon="🤷‍♀️" active={active === ashas.length}
              onPress={() => void pick('unknown', async () => { void say('onb.asha.dontKnow', lang); })} />
          )]}
        </Tiles>
      } />
  );
}

function Initial({ name }: { name: string }) {
  return (
    <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: '#FBEADB', alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontSize: 28, fontWeight: '700', color: '#0C2D55' }}>{name.slice(0, 1).toUpperCase()}</Text>
    </View>
  );
}

// ── 6. Emergency contact: pick from the phone or type; relation; read back; SMS ────────────
const RELATIONS: Option<Relation>[] = [
  { key: 'husband', label: 'onb.relation.husband', icon: '👨' },
  { key: 'mother', label: 'onb.relation.mother', icon: '👩' },
  { key: 'motherInLaw', label: 'onb.relation.motherInLaw', icon: '👵' },
  { key: 'other', label: 'onb.relation.other', icon: '🧑' },
];

export function ContactStep(p: StepProps) {
  const { lang } = p;
  const [stage, setStage] = useState<'how' | 'type' | 'relation' | 'confirm'>('how');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [relation, setRelation] = useState<Relation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const q = useAsk({ lang, lines: [{ id: 'onb.contact.ask' }, { id: 'onb.contact.pick' }] });

  async function pick() {
    q.touch();
    try {
      const c = await Contact.presentPicker();
      if (!c) return;
      const [full, phones] = await Promise.all([c.getFullName().catch(() => ''), c.getPhones().catch(() => [])]);
      const num = phones.map((x) => x.number ?? '').find((n) => phoneForReadback(n));
      setName(full || '');
      if (!num) { setPhone(phones[0]?.number ?? ''); setStage('type'); return; }
      setPhone(num);
      setStage(full ? 'relation' : 'type');
    } catch (e) {
      logger.warn('app', 'contact picker failed', { error: String(e) });
      setStage('type');
    }
  }

  async function send() {
    setBusy(true); setError(null);
    try {
      const r = await api.addContact({ name: name.trim(), relation: relation!, phone });
      logger.info('app', 'contact added', { sms: r.sms });
      // Only promise a message when one actually went out (trial accounts skip unverified numbers).
      if (r.sms === 'sent') await say('onb.contact.sms', lang);
      p.setMe(r.me);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'failed';
      setError(lineText(code === 'invalid_phone' ? 'onb.err.phone' : 'common.tryAgain', lang));
      setStage(code === 'invalid_phone' ? 'type' : 'confirm');
    } finally { setBusy(false); }
  }

  if (stage === 'relation') {
    return <Choice key="rel" p={p} lines={[{ id: 'onb.contact.relation' }]} options={RELATIONS}
      onChoose={(k) => { setRelation(k); setStage('confirm'); }} />;
  }
  if (stage === 'confirm') {
    const spoken = phoneForReadback(phone) ?? phone;
    return <Choice key={`confirm-${error ?? ''}`} p={p} lines={[{ id: 'onb.contact.readback', params: { name: name.trim(), phone: spoken } }]} options={YES_NO} parse={yn}
      onChoose={async (k) => { if (k === 'yes') await send(); else setStage('type'); }}
      footer={busy || error ? <Text style={s.heard}>{busy ? lineText('ui.oneMoment', lang) : error}</Text> : null} />;
  }
  if (stage === 'type') {
    return (
      <Screen progress={p.progress} footer={<BigButton label={lineText('ui.next', lang)} icon="➜" disabled={!name.trim() || !phoneForReadback(phone)} onPress={() => setStage('relation')} />}>
        <Prompt text={lineText('onb.contact.ask', lang)} mood="idle" onReplay={() => void say('onb.contact.ask', lang)} />
        <Field value={name} onChangeText={setName} placeholder="👤" autoCapitalize="words" maxLength={60} testID="contact-name" />
        <Field big value={phone} onChangeText={(t) => setPhone(t.replace(/[^\d +]/g, '').slice(0, 16))} keyboardType="phone-pad" placeholder="98765 43210" testID="contact-phone" />
        {error ? <Text style={s.heard}>{error}</Text> : null}
      </Screen>
    );
  }
  return (
    <Screen progress={p.progress} footer={<BigButton kind="quiet" label={lineText('ui.later', lang)} onPress={() => void p.submit({ step: 'contact', skipped: true })} />}>
      <Prompt text={`${lineText('onb.contact.ask', lang)} ${lineText('onb.contact.pick', lang)}`} mood={q.speaking ? 'speaking' : 'idle'} onReplay={q.replay} />
      <Tiles columns={2}>
        <Tile label={lineText('ui.pickContact', lang)} icon="📇" testID="pick-contact" onPress={() => void say('ui.pickContact', lang).then(pick)} />
        <Tile label={lineText('ui.typeNumber', lang)} icon="🔢" testID="type-contact" onPress={() => { q.touch(); void say('ui.typeNumber', lang); setStage('type'); }} />
      </Tiles>
    </Screen>
  );
}

// ── 7. MCP card: yes → photo of the first page ───────────────────────────────────────────
export function CardStep(p: StepProps) {
  const { lang } = p;
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  async function photo() {
    await say('onb.card.photo', lang);
    // The iPhone simulator has no camera: choose from the photo library instead.
    const useCamera = Device.isDevice;
    const perm = useCamera ? await ImagePicker.requestCameraPermissionsAsync() : { granted: true };
    // Camera denied: don't dead-end on the photo prompt — move on (the card is deferred to Papers).
    if (!perm.granted) { void say('onb.card.no', lang); await p.submit({ step: 'card', value: 'unsure' }); return; }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6, allowsEditing: false, exif: false };
    const r = useCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    // Cancelled the camera: go on rather than leaving her staring at the photo prompt.
    if (r.canceled || !r.assets[0]) { await p.submit({ step: 'card', value: 'unsure' }); return; }
    const a = r.assets[0];
    setPreview(a.uri);
    setBusy(true);
    try {
      const me = await api.upload('card', await cleanPhoto(a.uri, a.width), 'image/jpeg');
      await say('onb.card.thanks', lang);
      p.setMe(me);
    } catch (e) {
      logger.warn('app', 'card upload failed', { code: e instanceof ApiError ? e.code : String(e) });
      void say('common.tryAgain', lang);
    } finally { setBusy(false); }
  }

  return (
    <Choice p={p} lines={[{ id: 'onb.card.ask' }]} options={YES_NO_UNSURE} columns={3} parse={ynu}
      onChoose={async (k) => {
        if (k === 'yes') return photo();
        await say('onb.card.no', lang);
        await p.submit({ step: 'card', value: k === 'no' ? 'no' : 'unsure' });
      }}
      footer={preview ? <View style={{ alignItems: 'center', gap: 8 }}>
        <Image source={{ uri: preview }} style={{ width: 120, height: 90, borderRadius: 10 }} contentFit="cover" />
        {busy ? <Text style={s.heard}>{lineText('ui.oneMoment', lang)}</Text> : null}
      </View> : <Text style={[s.heard, { fontSize: 44 }]}>📗</Text>} />
  );
}


// ── 8. Shared phone ─────────────────────────────────────────────────────────────────────
export function SharedStep(p: StepProps) {
  return (
    <Choice p={p} lines={[{ id: 'onb.shared.ask' }]} options={YES_NO} parse={yn}
      onChoose={async (k) => {
        if (k === 'yes') await say('onb.shared.yes', p.lang);
        await p.submit({ step: 'shared', value: k === 'yes' });
      }} />
  );
}

/** The last words: "your ASHA will check" (self sign-up or a rough date), then Home. */
export async function sayDone(me: Me, lang: LangCode): Promise<void> {
  const lines: Line[] = [];
  if (me.onboarding?.door === 'B' || me.mother?.approx) lines.push({ id: 'onb.verify' });
  lines.push({ id: 'onb.done' });
  await sayLines(lines, lang);
}
