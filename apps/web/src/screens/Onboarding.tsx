import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../AppContext';
import { Avatar } from '../components/Avatar';
import { type Language, type TranslationKey, t } from '../i18n';
import { isSupported, listen } from '../voice/recognition';
import { cancelSpeech, speak, speakText } from '../voice/tts';
import { loadDeviceMother, saveDeviceMother, withAlert, type MotherRecord } from '../lib/mothers';
import { emptyPlan } from '../birthplan/flow';
import { parseName, parseWeeks, parseYesNo } from '../birthplan/answers';
import { type FieldKind, normalizePhone, validateField } from '../birthplan/validate';
import { checkSafety } from '../safety/rules';
import { colors } from '../theme';
import { DangerOverlay } from './DangerOverlay';

// ─── Types ───────────────────────────────────────────────────────────────────

type QuestionKey =
  | 'name' | 'phone' | 'pregnancy'
  | 'transport' | 'companionName' | 'companionRelation' | 'companionPhone'
  | 'money' | 'hospital' | 'bloodDonor'
  | 'rchHave' | 'rchNumber';

type Values = Record<QuestionKey, string>;

interface Question {
  key: QuestionKey;
  ttsKey: TranslationKey;
  label: string;
  hint?: string;
  placeholder: string;
  kind: FieldKind;
  inputType: 'text' | 'tel' | 'yesno';
  required: boolean;
  optionKeys?: TranslationKey[];
}

type MsgKind = 'question' | 'confirm' | 'error' | 'info';

type ChatMsg =
  | { id: string; from: 'janani'; text: string; kind: MsgKind }
  | { id: string; from: 'user'; text: string };

// ─── Questions ───────────────────────────────────────────────────────────────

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
    { key: 'transport', ttsKey: 'flow.ask.transport', label: t('flow.ask.transport', {}, lang), placeholder: ph('e.g. auto, husband\'s bike', 'जैसे: ऑटो, पति की गाड़ी', 'उदा: रिक्षा, नवऱ्याची गाडी', 'ઉ.દ.: ઓટો, ખાનગી ગાડી', 'எ.கா.: ஆட்டோ, கணவர் வாகனம்'), kind: 'text', inputType: 'text', required: false, optionKeys: ['onb.opt.transport.auto', 'onb.opt.transport.bike', 'onb.opt.transport.ambulance', 'onb.opt.transport.neighbour', 'onb.opt.transport.car'] },
    { key: 'companionName', ttsKey: 'onb.ask.companionName', label: t('onb.ask.companionName', {}, lang), placeholder: ph('e.g. Ramesh', 'जैसे: रमेश', 'उदा: रमेश', 'ઉ.દ.: રમेश', 'எ.கா.: ரமேஷ்'), kind: 'name', inputType: 'text', required: false },
    { key: 'companionRelation', ttsKey: 'onb.ask.companionRelation', label: cName ? t('onb.ask.companionRelationNamed', { name: cName }, lang) : t('onb.ask.companionRelation', {}, lang), placeholder: ph('e.g. husband, mother-in-law', 'जैसे: पति, सास', 'उदा: नवरा, सासू', 'ઉ.દ.: પતિ, સાસુ', 'எ.கா.: கணவர், மாமியார்'), kind: 'text', inputType: 'text', required: false, optionKeys: ['onb.opt.relation.husband', 'onb.opt.relation.mother', 'onb.opt.relation.motherInLaw', 'onb.opt.relation.sister', 'onb.opt.relation.father'] },
    { key: 'companionPhone', ttsKey: 'onb.ask.companionPhone.generic', label: cName ? t('onb.ask.companionPhone', { name: cName }, lang) : t('onb.ask.companionPhone.generic', {}, lang), placeholder: phonePh, kind: 'phone', inputType: 'tel', required: false },
    { key: 'money', ttsKey: 'flow.ask.money', label: t('flow.ask.money', {}, lang), placeholder: ph('e.g. savings, JSY scheme', 'जैसे: बचत, JSY योजना', 'उदा: बचत, JSY योजना', 'ઉ.દ.: બचत, JSY', 'எ.கா.: சேமிப்பு, JSY'), kind: 'text', inputType: 'text', required: false, optionKeys: ['onb.opt.money.jsy', 'onb.opt.money.savings', 'onb.opt.money.family', 'onb.opt.money.bank'] },
    { key: 'hospital', ttsKey: 'flow.ask.hospital', label: t('flow.ask.hospital', {}, lang), placeholder: ph('e.g. District Hospital, PHC', 'जैसे: जिला अस्पताल', 'उदा: जिल्हा रुग्णालय', 'ઉ.દ.: જિલ્લા હોસ્પિટલ', 'எ.கா.: மாவட்ட மருத்துவமனை'), kind: 'text', inputType: 'text', required: false, optionKeys: ['onb.opt.hospital.district', 'onb.opt.hospital.phc', 'onb.opt.hospital.chc', 'onb.opt.hospital.private'] },
    { key: 'bloodDonor', ttsKey: 'flow.ask.bloodDonor', label: t('flow.ask.bloodDonor', {}, lang), hint: t('onb.why.bloodDonor', {}, lang), placeholder: ph('Name of donor', 'रक्तदाता का नाम', 'रक्तदात्याचे नाव', 'રક્તદાતાનું નામ', 'இரத்ததானி பெயர்'), kind: 'text', inputType: 'text', required: false, optionKeys: ['onb.opt.donor.husband', 'onb.opt.donor.brother', 'onb.opt.donor.father', 'onb.opt.donor.neighbour', 'onb.opt.donor.arrange'] },
    { key: 'rchHave', ttsKey: 'onb.ask.rchHave', label: t('onb.ask.rchHave', {}, lang), placeholder: '', kind: 'yesno', inputType: 'yesno', required: false },
    { key: 'rchNumber', ttsKey: 'onb.ask.rchNumber', label: t('onb.ask.rchNumber', {}, lang), placeholder: ph('e.g. 123456789012', 'जैसे: 123456789012', 'उदा: 123456789012', 'ઉ.દ.: 123456789012', 'எ.கா. 123456789012'), kind: 'rch', inputType: 'text', required: false },
  ];
}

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

// ─── Component ───────────────────────────────────────────────────────────────

export function Onboarding() {
  const nav = useNavigate();
  const { lang } = useApp();

  const [values, setValues] = useState<Values>(EMPTY);
  const [stepKey, setStepKey] = useState<QuestionKey>('name');
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [inputVal, setInputVal] = useState('');
  const [partial, setPartial] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  // voice confirmation: holds a captured answer pending yes/retry
  const [candidate, setCandidate] = useState<string | null>(null);
  const [danger, setDanger] = useState(false);
  const [speakingOptIdx, setSpeakingOptIdx] = useState<number | null>(null);

  const runId = useRef(0);
  const motherRef = useRef<MotherRecord | null>(loadDeviceMother());
  const chatEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const all = buildQuestions(lang, values);
  const visible = visibleQuestions(all, values);
  const idx = Math.max(0, visible.findIndex((q) => q.key === stepKey));
  const q = visible[idx];
  const isLast = idx === visible.length - 1;

  // Scroll chat to bottom whenever messages change
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, partial, candidate]);

  // When the step changes, add Janani's question bubble and speak it
  useEffect(() => {
    runId.current += 1;
    const id = runId.current;

    const questionText = q.hint ? `${q.label}\n${q.hint}` : q.label;
    setMessages((prev) => [...prev, { id: `j-${id}`, from: 'janani', text: questionText, kind: 'question' }]);
    setInputVal('');
    setCandidate(null);
    setIsListening(false);
    setSpeakingOptIdx(null);

    async function speakQuestion() {
      setIsSpeaking(true);
      await speak(q.ttsKey, lang);
      if (runId.current !== id) return;
      if (q.hint) await speakText(q.hint, lang);
      if (runId.current !== id) return;
      // Speak options one by one, highlighting each
      if (q.optionKeys && q.optionKeys.length > 0) {
        for (let i = 0; i < q.optionKeys.length; i++) {
          if (runId.current !== id) return;
          setSpeakingOptIdx(i);
          await speak(q.optionKeys[i], lang);
        }
        if (runId.current !== id) return;
        setSpeakingOptIdx(null);
      }
      setIsSpeaking(false);
      // Auto-start listening after speaking
      if (isSupported && q.inputType !== 'yesno') startListening(id);
    }
    void speakQuestion();

    return () => { runId.current += 1; cancelSpeech(); setIsSpeaking(false); setIsListening(false); setSpeakingOptIdx(null); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepKey]);

  function addJananiMsg(text: string, kind: MsgKind = 'info') {
    setMessages((prev) => [...prev, { id: `j-${Date.now()}-${Math.random()}`, from: 'janani', text, kind }]);
  }

  function saveMother(v: Values, update?: (m: MotherRecord) => MotherRecord): MotherRecord {
    let m = buildMother(v, motherRef.current);
    if (update) m = update(m);
    motherRef.current = m;
    saveDeviceMother(m);
    return m;
  }

  function handleSafety(text: string): boolean {
    const match = checkSafety(text, lang, q.key);
    if (!match) return false;
    const cleared = { ...values, [q.key]: '' };
    setValues(cleared);
    if (match === 'danger') {
      cancelSpeech();
      saveMother(cleared, (m) => withAlert(m, 'danger', text));
      setDanger(true);
      void speak('safety.dangerSigns', lang, { number: '102' });
      return true;
    }
    if (match === 'sos') { saveMother(cleared); nav('/sos'); return true; }
    if (match === 'selfHarm') {
      saveMother(cleared, (m) => withAlert(m, 'selfHarm', text));
      const msg = t('flow.lowMood', {}, lang);
      addJananiMsg(msg, 'info');
      void speakText(msg, lang);
      return true;
    }
    saveMother(cleared, (m) => ({ ...m, flags: { ...m.flags, askedMedical: true } }));
    const msg = t('flow.medical', {}, lang);
    addJananiMsg(msg, 'info');
    void speakText(msg, lang);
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

  function submit(text: string) {
    const v = text.trim();
    if (!v) {
      if (q.required) {
        const msg = t('onb.required', {}, lang);
        addJananiMsg(msg, 'error');
        void speak('onb.required', lang);
        return;
      }
      goTo({ ...values, [q.key]: '' }, 1);
      return;
    }
    if (handleSafety(v)) return;
    const err = validateField(q.kind, v);
    if (err) {
      const msg = t(err, {}, lang);
      addJananiMsg(msg, 'error');
      void speak(err, lang);
      setMessages((prev) => [...prev, { id: `u-${Date.now()}`, from: 'user', text: v }]);
      return;
    }
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, from: 'user', text: readback(q, v, lang) }]);
    const nextValues = { ...values, [q.key]: q.kind === 'yesno' ? parseYesNo(v) : v };
    setValues(nextValues);
    setInputVal('');
    goTo(nextValues, 1);
  }

  async function startListening(currentRunId?: number) {
    if (!isSupported) return;
    runId.current += 1;
    const id = currentRunId ?? runId.current;
    setIsListening(true);
    setPartial('');
    const { text } = await listen(lang, setPartial);
    setPartial('');
    setIsListening(false);
    if (runId.current !== id) return;
    if (!text) return;
    if (handleSafety(text)) return;
    const err = validateField(q.kind, text);
    if (err) {
      setInputVal(text);
      const msg = t(err, {}, lang);
      addJananiMsg(msg, 'error');
      void speak(err, lang);
      return;
    }
    // Show confirmation in chat
    setCandidate(text);
    const confirmMsg = t('onb.confirm.title', {}, lang) + ' "' + readback(q, text, lang) + '"?';
    addJananiMsg(confirmMsg, 'confirm');
    void speak('onb.confirm.title', lang);
  }

  function confirmCandidate() {
    if (!candidate) return;
    setCandidate(null);
    submit(candidate);
  }

  function retryListening() {
    setCandidate(null);
    void startListening();
  }

  function skip() {
    if (q.required) return;
    runId.current += 1; // cancel any active listener
    cancelSpeech();
    goTo({ ...values, [q.key]: '' }, 1);
  }

  function back() {
    runId.current += 1;
    cancelSpeech();
    goTo(values, -1);
  }

  function finish(v: Values) {
    saveMother(v);
    nav('/home');
  }

  // ─── Render ──────────────────────────────────────────────────────────────

  const isYesNo = q.inputType === 'yesno';
  const showInput = !isYesNo && candidate === null;

  return (
    <div style={{
      flex: 1, display: 'flex', flexDirection: 'column',
      background: 'linear-gradient(180deg,#FFF7EE 0%,#FCEBDA 100%)',
      position: 'relative', overflow: 'hidden',
    }}>
      {/* Header */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '10px 16px 8px', borderBottom: `1px solid ${colors.creamBorder}`,
        background: 'rgba(255,247,238,0.92)', backdropFilter: 'blur(8px)',
        position: 'relative', zIndex: 10,
      }}>
        <button onClick={back} aria-label="Back" style={{
          width: 36, height: 36, borderRadius: '50%', border: 'none',
          background: '#fff', cursor: 'pointer', fontSize: 18, color: colors.navy,
          boxShadow: '0 2px 8px rgba(12,45,85,0.08)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>‹</button>

        <div style={{ textAlign: 'center' }}>
          <div style={{ fontFamily: 'Mukta', fontSize: 14, fontWeight: 600, color: colors.navy }}>
            {t('onb.title', {}, lang)}
          </div>
          <div style={{ display: 'flex', gap: 3, justifyContent: 'center', marginTop: 3 }}>
            {visible.map((_, i) => (
              <span key={i} style={{
                width: i === idx ? 16 : 5, height: 5, borderRadius: 3,
                background: i < idx ? colors.green : i === idx ? colors.navy : colors.creamBorder,
                transition: 'all 0.3s',
              }} />
            ))}
          </div>
        </div>

        {!q.required ? (
          <button onClick={skip} style={{
            border: 'none', background: 'none', cursor: 'pointer',
            fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted,
          }}>{t('onb.skip', {}, lang)}</button>
        ) : <span style={{ width: 44 }} />}
      </div>

      {/* Avatar status bar — shows Janani's current animation state */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10,
        padding: '10px 16px 8px', background: 'rgba(255,247,238,0.6)',
      }}>
        <Avatar
          state={isListening ? 'listening' : isSpeaking ? 'speaking' : 'idle'}
          size={52}
        />
        <div>
          <div style={{ fontFamily: 'Mukta', fontSize: 13, fontWeight: 600, color: colors.navy }}>Janani</div>
          <div style={{ fontFamily: 'Mukta', fontSize: 11, color: colors.textFaint }}>
            {isListening ? t('talk.listening', {}, lang) : isSpeaking ? t('talk.speaking', {}, lang) : t('talk.tapSpeak', {}, lang)}
          </div>
          <div style={{ fontFamily: 'Mukta', fontSize: 10, color: colors.saffron, marginTop: 1 }}>
            🎵 Human voice available in full version
          </div>
        </div>
      </div>

      {/* Chat area */}
      <div style={{
        flex: 1, overflowY: 'auto', padding: '8px 14px 8px',
        display: 'flex', flexDirection: 'column', gap: 10,
      }}>
        {messages.map((msg) => (
          <div key={msg.id} style={{
            display: 'flex', flexDirection: msg.from === 'user' ? 'row-reverse' : 'row',
            alignItems: 'flex-end', gap: 8,
            animation: 'jnRise 0.25s ease both',
          }}>
            {msg.from === 'janani' && (
              <div style={{ width: 28, height: 28, borderRadius: '50%', flexShrink: 0, overflow: 'hidden', background: '#FBEADB', border: `2px solid ${colors.orange}` }}>
                <img src="/assets/avatar/speaking.png" alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              </div>
            )}
            <div style={{
              maxWidth: '78%',
              padding: msg.from === 'janani' ? '10px 14px' : '10px 14px',
              borderRadius: msg.from === 'janani'
                ? '18px 18px 18px 4px'
                : '18px 4px 18px 18px',
              background: msg.from === 'user'
                ? colors.navy
                : msg.kind === 'error'
                  ? colors.redLight
                  : msg.kind === 'confirm'
                    ? colors.orangeLight
                    : '#fff',
              boxShadow: '0 2px 10px rgba(12,45,85,0.07)',
              color: msg.from === 'user'
                ? '#fff'
                : msg.kind === 'error'
                  ? colors.redText
                  : colors.navy,
              fontFamily: 'Mukta', fontSize: 15, lineHeight: 1.45,
              whiteSpace: 'pre-line',
              border: msg.from === 'janani' && msg.kind === 'error'
                ? `1px solid ${colors.redBorder}`
                : msg.from === 'janani' && msg.kind === 'confirm'
                  ? `1px solid ${colors.orangeBorder}`
                  : 'none',
            }}>
              {msg.from === 'janani' && (msg as { kind: MsgKind }).kind === 'question' && (
                <div style={{ fontSize: 10, color: colors.textFaint, marginBottom: 2, fontWeight: 500 }}>Janani</div>
              )}
              {msg.text}
            </div>
          </div>
        ))}

        {/* Option chips for the current question */}
        {q.optionKeys && q.optionKeys.length > 0 && candidate === null && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingLeft: 36, animation: 'jnRise 0.3s ease both' }}>
            {q.optionKeys.map((optKey, i) => {
              const isActive = speakingOptIdx === i;
              const optText = t(optKey, {}, lang);
              return (
                <button
                  key={optKey}
                  onClick={() => submit(optText)}
                  style={{
                    padding: '8px 14px', borderRadius: 20,
                    border: `2px solid ${isActive ? colors.orange : colors.creamDeep}`,
                    background: isActive ? colors.orangeLight : '#fff',
                    color: isActive ? colors.saffronDeep : colors.navy,
                    fontFamily: 'Mukta', fontSize: 14, fontWeight: isActive ? 700 : 500,
                    cursor: 'pointer', transition: 'all 0.2s',
                    transform: isActive ? 'scale(1.05)' : 'scale(1)',
                    boxShadow: isActive ? `0 0 0 3px ${colors.orangeBorder}` : '0 1px 4px rgba(12,45,85,0.08)',
                  }}>
                  {optText}
                </button>
              );
            })}
          </div>
        )}

        {/* Voice confirmation buttons */}
        {candidate !== null && (
          <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
            <button onClick={retryListening} style={{
              flex: 1, height: 48, border: `1.5px solid ${colors.creamDeep}`,
              borderRadius: 24, background: '#fff', color: colors.navy,
              fontFamily: 'Mukta', fontSize: 15, fontWeight: 600, cursor: 'pointer',
            }}>{t('onb.confirm.again', {}, lang)}</button>
            <button onClick={confirmCandidate} style={{
              flex: 1, height: 48, border: 'none', borderRadius: 24,
              background: colors.green, color: '#fff',
              fontFamily: 'Mukta', fontSize: 15, fontWeight: 600, cursor: 'pointer',
              boxShadow: '0 6px 14px rgba(35,122,35,0.28)',
            }}>{t('onb.confirm.yes', {}, lang)}</button>
          </div>
        )}

        <div ref={chatEndRef} />
      </div>

      {/* Bottom input bar */}
      <div style={{
        padding: '10px 14px 20px',
        background: 'rgba(255,247,238,0.97)', backdropFilter: 'blur(8px)',
        borderTop: `1px solid ${colors.creamBorder}`,
      }}>
        {isYesNo && candidate === null ? (
          /* Yes / No buttons */
          <div style={{ display: 'flex', gap: 10 }}>
            {(['yes', 'no'] as const).map((opt) => (
              <button key={opt} onClick={() => submit(opt)} style={{
                flex: 1, height: 56, border: 'none', borderRadius: 28,
                background: opt === 'yes' ? colors.green : colors.navy,
                color: '#fff', fontFamily: 'Mukta', fontSize: 17, fontWeight: 600,
                cursor: 'pointer', boxShadow: '0 6px 14px rgba(12,45,85,0.18)',
              }}>
                {t(opt === 'yes' ? 'onb.yes' : 'onb.no', {}, lang)}
              </button>
            ))}
          </div>
        ) : showInput ? (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {/* Text input */}
            <input
              ref={inputRef}
              value={isListening ? partial : inputVal}
              onChange={(e) => { if (!isListening) setInputVal(e.target.value); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !isListening) submit(inputVal); }}
              placeholder={isListening ? '…' : q.placeholder}
              readOnly={isListening}
              type={q.inputType}
              inputMode={q.inputType === 'tel' ? 'tel' : q.kind === 'weeks' ? 'numeric' : 'text'}
              style={{
                flex: 1, height: 48, borderRadius: 24,
                border: `1.5px solid ${isListening ? colors.green : colors.creamDeep}`,
                padding: '0 16px', fontFamily: 'Mukta', fontSize: 16,
                color: isListening ? colors.green : colors.navy,
                background: isListening ? colors.greenLight : '#fff',
                outline: 'none', boxSizing: 'border-box', transition: 'all 0.2s',
                fontStyle: isListening && !partial ? 'italic' : 'normal',
              }}
            />
            {/* Mic button */}
            {isSupported && (
              <button
                onClick={() => isListening ? (runId.current += 1, cancelSpeech(), setIsListening(false)) : void startListening()}
                disabled={isSpeaking}
                aria-label={isListening ? 'Stop' : 'Speak'}
                style={{
                  width: 48, height: 48, borderRadius: '50%', border: 'none',
                  background: isListening ? colors.red : colors.navy,
                  color: '#fff', fontSize: 20, cursor: isSpeaking ? 'not-allowed' : 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  flexShrink: 0, transition: 'background 0.2s',
                  boxShadow: isListening ? '0 0 0 4px rgba(217,59,48,0.25)' : '0 4px 12px rgba(12,45,85,0.2)',
                  animation: isListening ? 'jnPulse 1s ease infinite' : 'none',
                }}>
                {isListening ? '■' : '🎙'}
              </button>
            )}
            {/* Send button */}
            <button
              onClick={() => submit(inputVal)}
              disabled={isListening}
              style={{
                width: 48, height: 48, borderRadius: '50%', border: 'none',
                background: inputVal.trim() ? colors.green : colors.creamBorder,
                color: inputVal.trim() ? '#fff' : colors.textMuted,
                fontSize: 18, cursor: inputVal.trim() ? 'pointer' : 'default',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                flexShrink: 0, transition: 'all 0.2s',
                boxShadow: inputVal.trim() ? '0 4px 12px rgba(35,122,35,0.25)' : 'none',
              }}>
              →
            </button>
          </div>
        ) : null}

        {/* Speaking indicator */}
        {isSpeaking && (
          <div style={{
            textAlign: 'center', fontFamily: 'Mukta', fontSize: 12,
            color: colors.textFaint, marginTop: 6,
          }}>
            {t('onb.hint', {}, lang)}
          </div>
        )}

        {/* Finish / skip row */}
        {candidate === null && !isYesNo && (
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: 8, gap: 16 }}>
            {!q.required && (
              <button onClick={skip} style={{
                border: 'none', background: 'none', cursor: 'pointer',
                fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted,
                textDecoration: 'underline',
              }}>{t('onb.skip', {}, lang)}</button>
            )}
            {isLast && (
              <button onClick={() => submit(inputVal)} style={{
                border: 'none', background: 'none', cursor: 'pointer',
                fontFamily: 'Mukta', fontSize: 13, color: colors.green, fontWeight: 600,
                textDecoration: 'underline',
              }}>{t('onb.finish', {}, lang)}</button>
            )}
          </div>
        )}
      </div>

      {danger && <DangerOverlay name={parseName(values.name)} onClose={() => setDanger(false)} />}
    </div>
  );
}
