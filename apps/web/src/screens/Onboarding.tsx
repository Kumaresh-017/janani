import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../AppContext';
import { Avatar } from '../components/Avatar';
import { MicButton } from '../components/MicButton';
import { type Language, type TranslationKey, t } from '../i18n';
import { isSupported, listen } from '../voice/recognition';
import { cancelSpeech, speak } from '../voice/tts';
import { loadDeviceMother, saveDeviceMother, withAlert, type MotherRecord } from '../lib/mothers';
import { emptyPlan } from '../birthplan/flow';
import { parseName, parseWeeks, parseYesNo } from '../birthplan/answers';
import { type FieldKind, normalizePhone, validateField } from '../birthplan/validate';
import { checkSafety } from '../safety/rules';
import { colors } from '../theme';
import { DangerOverlay } from './DangerOverlay';

type Mode = 'asking' | 'listening' | 'speaking' | 'confirming';

type QuestionKey =
  | 'name' | 'phone' | 'pregnancy'
  | 'transport' | 'companionName' | 'companionRelation' | 'companionPhone'
  | 'money' | 'hospital' | 'bloodDonor'
  | 'rchHave' | 'rchNumber';

type Values = Record<QuestionKey, string>;

interface Question {
  key: QuestionKey;
  ttsKey: TranslationKey; // recorded phrase spoken for this question
  label: string;
  hint?: string;
  hintKey?: TranslationKey;
  placeholder: string;
  kind: FieldKind;
  inputType: 'text' | 'tel' | 'yesno';
  required: boolean;
}

const EMPTY: Values = {
  name: '', phone: '', pregnancy: '',
  transport: '', companionName: '', companionRelation: '', companionPhone: '',
  money: '', hospital: '', bloodDonor: '',
  rchHave: '', rchNumber: '',
};

function buildQuestions(lang: Language, values: Values): Question[] {
  const ph = (en: string, hi: string, mr: string, gu: string, ta: string) =>
    lang === 'hi' ? hi : lang === 'mr' ? mr : lang === 'gu' ? gu : lang === 'ta' ? ta : en;
  const cName = values.companionName.trim();
  const phonePh = ph('10-digit number', '10 अंकों का नंबर', '10 अंकी नंबर', '10 અંકનો નંબર', '10 இலக்க எண்');
  return [
    { key: 'name', ttsKey: 'flow.ask.name', label: t('flow.ask.name', {}, lang), placeholder: ph('e.g. Sunita Devi', 'जैसे: सुनीता देवी', 'उदा: सुनीता देवी', 'દા.ત. સુનીતા દેવી', 'எ.கா. சுனிதா தேவி'), kind: 'name', inputType: 'text', required: true },
    { key: 'phone', ttsKey: 'onb.ask.phone', label: t('onb.ask.phone', {}, lang), placeholder: phonePh, kind: 'phone', inputType: 'tel', required: true },
    { key: 'pregnancy', ttsKey: 'onb.ask.pregnancy', label: t('onb.ask.pregnancy', {}, lang), placeholder: ph('e.g. 28', 'जैसे: 28', 'उदा: 28', 'દા.ત. 28', 'எ.கா. 28'), kind: 'weeks', inputType: 'text', required: false },
    { key: 'transport', ttsKey: 'flow.ask.transport', label: t('flow.ask.transport', {}, lang), placeholder: ph('e.g. auto, husband\'s bike, ambulance', 'जैसे: ऑटो, पति की गाड़ी', 'उदा: रिक्षा, नवऱ्याची गाडी', 'ઉ.દ.: ઓટો, ખાનગી ગાડી', 'எ.கா.: ஆட்டோ, கணவர் வாகனம்'), kind: 'text', inputType: 'text', required: false },
    { key: 'companionName', ttsKey: 'onb.ask.companionName', label: t('onb.ask.companionName', {}, lang), placeholder: ph('e.g. Ramesh', 'जैसे: रमेश', 'उदा: रमेश', 'ઉ.દ.: રમેશ', 'எ.கா.: ரமேஷ்'), kind: 'name', inputType: 'text', required: false },
    { key: 'companionRelation', ttsKey: 'onb.ask.companionRelation', label: cName ? t('onb.ask.companionRelationNamed', { name: cName }, lang) : t('onb.ask.companionRelation', {}, lang), placeholder: ph('e.g. husband, mother-in-law', 'जैसे: पति, सास', 'उदा: नवरा, सासू', 'ઉ.દ.: પતિ, સાસુ', 'எ.கா.: கணவர், மாமியார்'), kind: 'text', inputType: 'text', required: false },
    { key: 'companionPhone', ttsKey: 'onb.ask.companionPhone.generic', label: cName ? t('onb.ask.companionPhone', { name: cName }, lang) : t('onb.ask.companionPhone.generic', {}, lang), placeholder: phonePh, kind: 'phone', inputType: 'tel', required: false },
    { key: 'money', ttsKey: 'flow.ask.money', label: t('flow.ask.money', {}, lang), placeholder: ph('e.g. savings, JSY scheme', 'जैसे: बचत, JSY योजना', 'उदा: बचत, JSY योजना', 'ઉ.દ.: બચત, JSY', 'எ.கா.: சேமிப்பு, JSY'), kind: 'text', inputType: 'text', required: false },
    { key: 'hospital', ttsKey: 'flow.ask.hospital', label: t('flow.ask.hospital', {}, lang), placeholder: ph('e.g. District Hospital, PHC', 'जैसे: जिला अस्पताल', 'उदा: जिल्हा रुग्णालय', 'ઉ.દ.: જિલ્લા હોસ્પિટલ', 'எ.கா.: மாவட்ட மருத்துவமனை'), kind: 'text', inputType: 'text', required: false },
    { key: 'bloodDonor', ttsKey: 'flow.ask.bloodDonor', label: t('flow.ask.bloodDonor', {}, lang), hint: t('onb.why.bloodDonor', {}, lang), hintKey: 'onb.why.bloodDonor', placeholder: ph('Name of donor', 'रक्तदाता का नाम', 'रक्तदात्याचे नाव', 'રક્તદાતાનું નામ', 'இரத்ததானி பெயர்'), kind: 'text', inputType: 'text', required: false },
    { key: 'rchHave', ttsKey: 'onb.ask.rchHave', label: t('onb.ask.rchHave', {}, lang), placeholder: '', kind: 'yesno', inputType: 'yesno', required: false },
    { key: 'rchNumber', ttsKey: 'onb.ask.rchNumber', label: t('onb.ask.rchNumber', {}, lang), placeholder: ph('e.g. 123456789012', 'जैसे: 123456789012', 'उदा: 123456789012', 'ઉ.દ.: 123456789012', 'எ.கா. 123456789012'), kind: 'rch', inputType: 'text', required: false },
  ];
}

/** Questions that apply given the answers so far: no companion details without a companion, no RCH number without a card. */
function visibleQuestions(all: Question[], values: Values): Question[] {
  return all.filter((q) => {
    if (q.key === 'companionRelation' || q.key === 'companionPhone') return !!values.companionName.trim();
    if (q.key === 'rchNumber') return parseYesNo(values.rchHave) === 'yes';
    return true;
  });
}

function buildMother(v: Values, prev: MotherRecord | null): MotherRecord {
  const relation = v.companionRelation.trim();
  const companion = v.companionName.trim() ? `${v.companionName.trim()}${relation ? ` (${relation})` : ''}` : '';
  const p = emptyPlan();
  if (v.transport.trim()) p.transport = { status: 'confirmed', value: v.transport.trim() };
  if (companion) p.companion = { status: 'confirmed', value: companion };
  if (v.money.trim()) p.money = { status: 'confirmed', value: v.money.trim() };
  if (v.hospital.trim()) p.hospital = { status: 'confirmed', value: v.hospital.trim() };
  if (v.bloodDonor.trim()) p.bloodDonor = { status: 'confirmed', value: v.bloodDonor.trim() };
  const rchNumber = parseYesNo(v.rchHave) === 'yes' ? v.rchNumber.trim() : '';

  return {
    id: prev?.id ?? 'device-' + Date.now(),
    name: parseName(v.name) ?? prev?.name ?? 'Mother',
    village: prev?.village ?? '',
    phone: normalizePhone(v.phone) ?? undefined,
    rchNumber: rchNumber || undefined,
    companionName: v.companionName.trim() || undefined,
    companionPhone: normalizePhone(v.companionPhone) ?? undefined,
    weeksPregnant: parseWeeks(v.pregnancy),
    plan: p,
    flags: {
      urgent: prev?.flags.urgent ?? false,
      sos: prev?.flags.sos ?? false,
      needsVisit: prev?.flags.needsVisit ?? false,
      rchMissing: !rchNumber,
      noTransport: !v.transport.trim(),
      askedMedical: prev?.flags.askedMedical ?? false,
      planNeedsReview: false,
    },
    alert: prev?.alert,
    location: prev?.location,
    updatedAt: new Date().toISOString(),
    thisDevice: true,
  };
}

/** How an answer is read back to the mother before it is saved. */
function readback(q: Question, text: string, lang: Language): string {
  if (q.kind === 'weeks') {
    const weeks = parseWeeks(text);
    if (weeks != null) return t('onb.weeksReadback', { weeks }, lang);
  }
  if (q.kind === 'phone') {
    const d = normalizePhone(text);
    if (d) return `${d.slice(0, 5)} ${d.slice(5)}`;
  }
  if (q.kind === 'yesno') {
    const yn = parseYesNo(text);
    if (yn !== 'unclear') return t(yn === 'yes' ? 'onb.yes' : 'onb.no', {}, lang);
  }
  return text.trim();
}

export function Onboarding() {
  const nav = useNavigate();
  const { lang } = useApp();
  const [values, setValues] = useState<Values>(EMPTY);
  const [stepKey, setStepKey] = useState<QuestionKey>('name');
  const [mode, setMode] = useState<Mode>('asking');
  // Once the mother chooses to type, keep the text box open on every question.
  const [preferText, setPreferText] = useState(!isSupported);
  const [partial, setPartial] = useState('');
  const [error, setError] = useState<TranslationKey | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [candidate, setCandidate] = useState('');
  const [danger, setDanger] = useState(false);
  const runId = useRef(0);
  const motherRef = useRef<MotherRecord | null>(loadDeviceMother());

  const all = buildQuestions(lang, values);
  const visible = visibleQuestions(all, values);
  const idx = Math.max(0, visible.findIndex((q) => q.key === stepKey));
  const q = visible[idx];
  const val = values[q.key];
  const isLast = idx === visible.length - 1;
  const showText = preferText && q.inputType !== 'yesno' && mode !== 'confirming';

  useEffect(() => {
    setError(null);
    setNotice(null);
    setCandidate('');
    runId.current += 1;
    const id = runId.current;
    async function intro() {
      setMode('speaking');
      await speak(q.ttsKey, lang);
      if (runId.current !== id) return;
      if (q.hintKey) await speak(q.hintKey, lang);
      if (runId.current !== id) return;
      setMode('asking');
    }
    void intro();
    return () => { runId.current += 1; cancelSpeech(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepKey]);

  function setValue(v: string) {
    setError(null);
    setValues((prev) => ({ ...prev, [q.key]: v }));
  }

  function saveMother(v: Values, update?: (m: MotherRecord) => MotherRecord): MotherRecord {
    let m = buildMother(v, motherRef.current);
    if (update) m = update(m);
    motherRef.current = m;
    saveDeviceMother(m);
    return m;
  }

  async function say(key: TranslationKey) {
    setNotice(t(key, {}, lang));
    setMode('speaking');
    await speak(key, lang);
    setMode('asking');
  }

  /** Show and speak what is wrong with the answer, so she does not have to read it. */
  function showError(err: TranslationKey) {
    setError(err);
    void speak(err, lang);
  }

  /**
   * Safety rules run on every answer, spoken or typed, before anything else.
   * Returns true when the answer was handled as a safety event and must not be saved.
   */
  function handleSafety(text: string): boolean {
    const match = checkSafety(text, lang, q.key);
    if (!match) return false;
    // The words that triggered the rule are not an answer to this question: clear the field.
    const cleared = { ...values, [q.key]: '' };
    setValues(cleared);
    if (match === 'danger') {
      cancelSpeech();
      saveMother(cleared, (m) => withAlert(m, 'danger', text));
      setDanger(true);
      void speak('safety.dangerSigns', lang, { number: '108' });
      return true;
    }
    if (match === 'sos') {
      saveMother(cleared);
      nav('/sos');
      return true;
    }
    if (match === 'selfHarm') {
      saveMother(cleared, (m) => withAlert(m, 'selfHarm', text));
      void say('flow.lowMood');
      return true;
    }
    // A medicine question: never answer it, tell the ASHA instead.
    saveMother(cleared, (m) => ({ ...m, flags: { ...m.flags, askedMedical: true } }));
    void say('flow.medical');
    return true;
  }

  function goTo(nextValues: Values, direction: 1 | -1) {
    const vis = visibleQuestions(buildQuestions(lang, nextValues), nextValues);
    const i = vis.findIndex((x) => x.key === q.key);
    const next = vis[i + direction];
    if (next) setStepKey(next.key);
    else if (direction === 1) finish(nextValues);
    else nav('/meet');
  }

  /** Check and save one answer, then move on. Empty optional answers count as a skip. */
  function submit(text: string) {
    const v = text.trim();
    if (!v) {
      if (q.required) { showError('onb.required'); return; }
      goTo({ ...values, [q.key]: '' }, 1);
      return;
    }
    if (handleSafety(v)) return;
    const err = validateField(q.kind, v);
    if (err) {
      showError(err);
      setValues((prev) => ({ ...prev, [q.key]: v }));
      return;
    }
    const nextValues = { ...values, [q.key]: q.kind === 'yesno' ? parseYesNo(v) : v };
    setValues(nextValues);
    goTo(nextValues, 1);
  }

  async function startListening() {
    if (!isSupported) { setPreferText(true); return; }
    runId.current += 1;
    const id = runId.current;
    setError(null);
    setNotice(null);
    setMode('listening');
    setPartial('');
    const { text } = await listen(lang, setPartial);
    if (runId.current !== id) return;
    setPartial('');
    if (!text) { setMode('asking'); return; }
    if (handleSafety(text)) return;
    const err = validateField(q.kind, text);
    if (err) {
      // Show what was heard so she (or whoever is helping) can correct it.
      setValues((prev) => ({ ...prev, [q.key]: text }));
      showError(err);
      setPreferText(true);
      setMode('asking');
      return;
    }
    // Speech has no reliable confidence score, so every voice answer is read back before it is saved.
    setCandidate(text);
    setMode('confirming');
    // The heard answer is shown large on screen; the question is spoken from a recording.
    await speak('onb.confirm.title', lang);
  }

  function confirmCandidate() {
    cancelSpeech();
    setMode('asking');
    submit(candidate);
  }

  function retry() {
    cancelSpeech();
    setCandidate('');
    void startListening();
  }

  function skip() {
    if (q.required) return;
    goTo({ ...values, [q.key]: '' }, 1);
  }

  function back() {
    cancelSpeech();
    goTo(values, -1);
  }

  function finish(v: Values) {
    saveMother(v);
    nav('/home');
  }

  const avatarState = mode === 'speaking' ? 'speaking' : mode === 'listening' ? 'listening' : 'welcoming';

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: '4px 20px 22px', background: 'linear-gradient(#FFF7EE,#FCEBDA)', position: 'relative', animation: 'jnIn 0.3s ease both' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 44 }}>
        <button onClick={back} aria-label="Back" style={{ width: 40, height: 40, borderRadius: '50%', border: 'none', background: '#fff', cursor: 'pointer', fontSize: 20, color: colors.navy, boxShadow: '0 2px 8px rgba(12,45,85,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>‹</button>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontFamily: 'Mukta', fontSize: 16, fontWeight: 600, color: colors.navy }}>{t('onb.title', {}, lang)}</div>
          <div style={{ display: 'flex', gap: 4, alignItems: 'center', justifyContent: 'center', marginTop: 4 }}>
            {visible.map((_, i) => (
              <span key={i} style={{ width: i === idx ? 18 : 6, height: 6, borderRadius: 3, background: i <= idx ? colors.navy : colors.creamBorder, transition: 'all 0.3s' }} />
            ))}
          </div>
          <div style={{ fontFamily: 'Mukta', fontSize: 11, color: colors.textMuted, marginTop: 2 }}>{t('onb.progress', { n: idx + 1, total: visible.length }, lang)}</div>
        </div>
        {!q.required ? (
          <button onClick={skip} style={{ border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted }}>{t('onb.skip', {}, lang)}</button>
        ) : (
          <span style={{ width: 48 }} />
        )}
      </div>

      {/* Avatar + question */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, marginTop: 14 }}>
        <Avatar state={avatarState} size={100} />
        <div style={{ background: '#fff', borderRadius: '18px 18px 18px 4px', padding: '12px 16px', boxShadow: '0 4px 14px rgba(12,45,85,0.06)', textAlign: 'center', animation: 'jnRise 0.3s ease both' }}>
          <div style={{ fontFamily: 'Mukta', fontSize: 17, fontWeight: 600, color: colors.navy, lineHeight: 1.4 }}>{q.label}</div>
          {q.hint && <div style={{ fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted, lineHeight: 1.4, marginTop: 4 }}>{q.hint}</div>}
          {q.required && <div style={{ fontFamily: 'Mukta', fontSize: 11, color: colors.saffron, marginTop: 2 }}>{t('onb.requiredMark', {}, lang)}</div>}
        </div>
        {notice && (
          <div role="status" style={{ background: colors.orangeLight, borderRadius: 14, padding: '10px 14px', fontFamily: 'Mukta', fontSize: 14, lineHeight: 1.4, color: colors.saffronDeep, textAlign: 'center' }}>{notice}</div>
        )}
      </div>

      {/* Partial transcript */}
      {partial && <div style={{ marginTop: 10, textAlign: 'center', fontFamily: 'Mukta', fontSize: 14, color: colors.text, opacity: 0.7 }}>{partial}</div>}

      {/* Answer heard by voice, before typing is chosen */}
      {val && !showText && mode !== 'confirming' && q.inputType !== 'yesno' && (
        <div style={{ marginTop: 10, textAlign: 'center', fontFamily: 'Mukta', fontSize: 16, fontWeight: 600, color: colors.navy }}>{val}</div>
      )}

      {/* Controls */}
      <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
        {mode === 'confirming' ? (
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ textAlign: 'center', fontFamily: 'Mukta', fontSize: 14, color: colors.textMuted }}>{t('onb.confirm.title', {}, lang)}</div>
            <div style={{ textAlign: 'center', fontFamily: 'Mukta', fontSize: 20, fontWeight: 700, color: colors.navy, background: '#fff', borderRadius: 16, padding: '12px 14px' }}>{readback(q, candidate, lang)}</div>
            <div style={{ display: 'flex', gap: 12 }}>
              <button onClick={retry} style={{ flex: 1, height: 64, border: `2px solid ${colors.creamDeep}`, borderRadius: 32, background: '#fff', color: colors.navy, fontFamily: 'Mukta', fontSize: 17, fontWeight: 600, cursor: 'pointer' }}>{t('onb.confirm.again', {}, lang)}</button>
              <button onClick={confirmCandidate} style={{ flex: 1, height: 64, border: 'none', borderRadius: 32, background: colors.green, color: '#fff', fontFamily: 'Mukta', fontSize: 17, fontWeight: 600, cursor: 'pointer', boxShadow: '0 8px 18px rgba(35,122,35,0.28)' }}>{t('onb.confirm.yes', {}, lang)}</button>
            </div>
          </div>
        ) : (
          <>
            {!showText && (
              <>
                <div style={{ fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted }}>{mode === 'listening' ? t('talk.listening', {}, lang) : t('onb.hint', {}, lang)}</div>
                <MicButton state={mode === 'listening' ? 'listening' : mode === 'speaking' ? 'speaking' : 'idle'} onPress={startListening} />
                {q.inputType !== 'yesno' && (
                  <button onClick={() => setPreferText(true)} style={{ border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'Mukta', fontSize: 13, color: colors.saffron, textDecoration: 'underline' }}>{t('onb.typeInstead', {}, lang)}</button>
                )}
              </>
            )}

            {q.inputType === 'yesno' && (
              <div style={{ display: 'flex', gap: 12, width: '100%' }}>
                {(['yes', 'no'] as const).map((opt) => {
                  const active = parseYesNo(val) === opt;
                  return (
                    <button key={opt} onClick={() => setValue(opt)} style={{ flex: 1, height: 64, border: `2px solid ${active ? colors.green : colors.creamDeep}`, borderRadius: 32, background: active ? colors.greenLight : '#fff', color: active ? colors.green : colors.navy, fontFamily: 'Mukta', fontSize: 17, fontWeight: 600, cursor: 'pointer', transition: 'all 0.2s' }}>
                      {t(opt === 'yes' ? 'onb.yes' : 'onb.no', {}, lang)}
                    </button>
                  );
                })}
              </div>
            )}

            {showText && (
              <input
                autoFocus
                value={val}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submit(val)}
                placeholder={q.placeholder}
                type={q.inputType}
                inputMode={q.inputType === 'tel' ? 'tel' : q.kind === 'weeks' ? 'numeric' : 'text'}
                aria-invalid={!!error}
                style={{ width: '100%', height: 54, borderRadius: 16, border: `1.5px solid ${error ? colors.red : colors.creamDeep}`, padding: '0 16px', fontFamily: 'Mukta', fontSize: 17, color: colors.navy, background: '#fff', outline: 'none', boxSizing: 'border-box' }}
              />
            )}
            {error && (
              <div role="alert" style={{ width: '100%', fontFamily: 'Mukta', fontSize: 13, color: colors.redText, paddingLeft: 4 }}>{t(error, {}, lang)}</div>
            )}

            <button
              onClick={() => submit(val)}
              style={{ width: '100%', height: 64, border: 'none', borderRadius: 32, background: colors.green, color: '#fff', fontFamily: 'Mukta', fontSize: 17, fontWeight: 600, cursor: 'pointer', boxShadow: '0 8px 18px rgba(35,122,35,0.28)', transition: 'all 0.2s' }}>
              {isLast ? t('onb.finish', {}, lang) : t('onb.next', {}, lang)}
            </button>
          </>
        )}
      </div>

      {danger && <DangerOverlay name={parseName(values.name)} onClose={() => setDanger(false)} />}
    </div>
  );
}
