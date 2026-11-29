import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../AppContext';
import { Avatar } from '../components/Avatar';
import { MicButton } from '../components/MicButton';
import { t } from '../i18n';
import { isSupported, listen } from '../voice/recognition';
import { cancelSpeech, speak, speakText } from '../voice/tts';
import { saveDeviceMother, type MotherRecord } from '../lib/mothers';
import { emptyPlan } from '../birthplan/flow';
import { colors } from '../theme';

type Mode = 'intro' | 'asking' | 'listening' | 'speaking' | 'done';

type QuestionKey =
  | 'name' | 'phone' | 'pregnancy'
  | 'transport' | 'companionName' | 'companionRelation' | 'companionPhone'
  | 'money' | 'hospital' | 'bloodDonor'
  | 'rchHave' | 'rchNumber';

interface Question {
  key: QuestionKey;
  ttsKey: Parameters<typeof speak>[0] | null; // null = use speakText with label directly
  label: string;
  placeholder: string;
  inputType: 'text' | 'tel' | 'yesno';
  required: boolean;
}

function isYes(val: string, lang: ReturnType<typeof useApp>['lang']): boolean {
  const v = val.trim().toLowerCase();
  return v === 'yes' || v === t('onb.yes', {}, lang).toLowerCase() || /^(हाँ|हां|हो|ஆம்|હા)$/i.test(val.trim());
}

function buildQuestions(lang: ReturnType<typeof useApp>['lang'], values: Record<QuestionKey, string>): Question[] {
  const ph = (en: string, hi: string, mr: string, gu: string, ta: string) =>
    lang === 'hi' ? hi : lang === 'mr' ? mr : lang === 'gu' ? gu : lang === 'ta' ? ta : en;
  const cName = values.companionName.trim();
  return [
    { key: 'name', ttsKey: 'flow.ask.name', label: t('flow.ask.name', {}, lang), placeholder: ph('e.g. Sunita Devi', 'जैसे: सुनीता देवी', 'उदा: सुनीता देवी', 'દા.ત. સુનીતા દેવી', 'எ.கா. சுனிதா தேவி'), inputType: 'text', required: true },
    { key: 'phone', ttsKey: 'onb.ask.phone', label: t('onb.ask.phone', {}, lang), placeholder: ph('10-digit number', '10 अंकों का नंबर', '10 अंकी नंबर', '10 અંકનો નંબર', '10 இலக்க எண்'), inputType: 'tel', required: true },
    { key: 'pregnancy', ttsKey: 'onb.ask.pregnancy', label: t('onb.ask.pregnancy', {}, lang), placeholder: ph('e.g. 28 weeks', 'जैसे: 28 सप्ताह', 'उदा: 28 आठवडे', 'ઉ.દ.: 28 અઠવાડિયા', 'எ.கா.: 28 வாரங்கள்'), inputType: 'text', required: false },
    { key: 'transport', ttsKey: 'flow.ask.transport', label: t('flow.ask.transport', {}, lang), placeholder: ph('e.g. auto, husband\'s bike, ambulance', 'जैसे: ऑटो, पति की गाड़ी', 'उदा: रिक्षा, नवऱ्याची गाडी', 'ઉ.દ.: ઓટો, ખાનગી ગાડી', 'எ.கா.: ஆட்டோ, கணவர் வாகனம்'), inputType: 'text', required: false },
    { key: 'companionName', ttsKey: 'onb.ask.companionName', label: t('onb.ask.companionName', {}, lang), placeholder: ph('e.g. Ramesh', 'जैसे: रमेश', 'उदा: रमेश', 'ઉ.દ.: રમેશ', 'எ.கா.: ரமேஷ்'), inputType: 'text', required: false },
    { key: 'companionRelation', ttsKey: null, label: cName ? t('onb.ask.companionRelationNamed', { name: cName }, lang) : t('onb.ask.companionRelation', {}, lang), placeholder: ph('e.g. husband, mother-in-law', 'जैसे: पति, सास', 'उदा: नवरा, सासू', 'ઉ.દ.: પતિ, સાસુ', 'எ.கா.: கணவர், மாமியார்'), inputType: 'text', required: false },
    { key: 'companionPhone', ttsKey: null, label: cName ? t('onb.ask.companionPhone', { name: cName }, lang) : ph('What is their phone number?', 'उनका फ़ोन नंबर क्या है?', 'त्यांचा फोन नंबर काय आहे?', 'તેઓનો ફોન નંબર શો છે?', 'அவர்களின் தொலைபேசி எண் என்ன?'), placeholder: ph('10-digit number', '10 अंकों का नंबर', '10 अंकी नंबर', '10 અંકનો નંબર', '10 இலக்க எண்'), inputType: 'tel', required: false },
    { key: 'money', ttsKey: 'flow.ask.money', label: t('flow.ask.money', {}, lang), placeholder: ph('e.g. savings, JSY scheme', 'जैसे: बचत, JSY योजना', 'उदा: बचत, JSY योजना', 'ઉ.દ.: બચત, JSY', 'எ.கா.: சேமிப்பு, JSY'), inputType: 'text', required: false },
    { key: 'hospital', ttsKey: 'flow.ask.hospital', label: t('flow.ask.hospital', {}, lang), placeholder: ph('e.g. District Hospital, PHC', 'जैसे: जिला अस्पताल', 'उदा: जिल्हा रुग्णालय', 'ઉ.દ.: જિલ્લા હોસ્પિટલ', 'எ.கா.: மாவட்ட மருத்துவமனை'), inputType: 'text', required: false },
    { key: 'bloodDonor', ttsKey: 'flow.ask.bloodDonor', label: t('flow.ask.bloodDonor', {}, lang), placeholder: ph('Name of donor', 'रक्तदाता का नाम', 'रक्तदात्याचे नाव', 'રક્તદાતાનું નામ', 'இரத்ததானி பெயர்'), inputType: 'text', required: false },
    { key: 'rchHave', ttsKey: 'onb.ask.rchHave', label: t('onb.ask.rchHave', {}, lang), placeholder: '', inputType: 'yesno', required: false },
    { key: 'rchNumber', ttsKey: 'onb.ask.rchNumber', label: t('onb.ask.rchNumber', {}, lang), placeholder: ph('e.g. MH123456789', 'जैसे: MH123456789', 'उदा: MH123456789', 'ઉ.દ.: MH123456789', 'எ.கா.: MH123456789'), inputType: 'text', required: false },
  ];
}

export function Onboarding() {
  const nav = useNavigate();
  const { lang } = useApp();
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState<Mode>('intro');
  const [values, setValues] = useState<Record<QuestionKey, string>>({
    name: '', phone: '', pregnancy: '',
    transport: '', companionName: '', companionRelation: '', companionPhone: '',
    money: '', hospital: '', bloodDonor: '',
    rchHave: '', rchNumber: '',
  });
  const [showText, setShowText] = useState(!isSupported);
  const [partial, setPartial] = useState('');
  const [touched, setTouched] = useState(false);
  const runId = useRef(0);

  const questions = buildQuestions(lang, values);
  const q = questions[step];
  const val = values[q.key];
  const isLast = step === questions.length - 1;
  const missingRequired = q.required && !val.trim();

  useEffect(() => {
    setTouched(false);
    if (q.inputType === 'yesno') setShowText(true);
    runId.current += 1;
    const id = runId.current;
    async function intro() {
      setMode('speaking');
      if (q.ttsKey) {
        await speak(q.ttsKey, lang);
      } else {
        await speakText(q.label, lang);
      }
      if (runId.current !== id) return;
      setMode('asking');
    }
    void intro();
    return () => { runId.current += 1; cancelSpeech(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  function isValidAnswer(key: QuestionKey, text: string): boolean {
    const t = text.trim();
    if (!t) return false;
    if (key === 'name') return t.length >= 2 && /\p{L}/u.test(t);
    if (key === 'phone') return /\d{6,}/.test(t.replace(/\D/g, ''));
    if (key === 'pregnancy') return /\d/.test(t);
    if (key === 'rchHave') return /yes|no|हाँ|नहीं|हो|नाही|હા|ના|ஆம்|இல்லை/i.test(t);
    if (key === 'rchNumber') return t.length >= 3;
    return t.length >= 2; // transport, companion, money, hospital, bloodDonor
  }

  async function startListening() {
    if (!isSupported) { setShowText(true); return; }
    runId.current += 1;
    const id = runId.current;
    setMode('listening');
    setPartial('');
    const { text } = await listen(lang, setPartial);
    if (runId.current !== id) return;
    setPartial('');
    if (!text) { setMode('asking'); return; }
    setValues((v) => ({ ...v, [q.key]: text }));
    if (isValidAnswer(q.key, text)) {
      // Brief pause so the user sees their answer, then auto-advance
      setMode('asking');
      setTimeout(() => {
        if (runId.current === id) advanceWithValue(q.key, text);
      }, 800);
    } else {
      // Answer didn't look valid — show text input for correction
      setMode('asking');
      setShowText(true);
    }
  }

  function setValue(v: string) {
    setValues((prev) => ({ ...prev, [q.key]: v }));
  }

  function advanceWithValue(key: QuestionKey, val: string) {
    // Used after voice input to advance with the freshly captured value
    const updated = { ...values, [key]: val };
    if (q.required && !updated[key].trim()) { setTouched(true); return; }
    doAdvance(updated);
  }

  function advance() {
    setTouched(true);
    if (q.required && !values[q.key].trim()) return;
    doAdvance(values);
  }

  function doAdvance(vals: Record<QuestionKey, string>) {
    if (!isLast) {
      // Skip rchNumber if user said they don't have an RCH card
      const nextStep = step + 1;
      const nextKey = questions[nextStep]?.key;
      if (nextKey === 'rchNumber' && !isYes(vals.rchHave, lang)) {
        setStep(nextStep + 1 < questions.length ? nextStep + 1 : nextStep);
      } else {
        setStep(nextStep);
      }
      const nq = questions[step + 1];
      setShowText(!isSupported || nq?.inputType === 'yesno');
    } else {
      finish();
    }
  }

  function skip() {
    if (q.required) return; // can't skip mandatory fields
    if (!isLast) {
      const nextStep = step + 1;
      const nq = questions[nextStep];
      setStep(nextStep);
      setShowText(!isSupported || nq?.inputType === 'yesno');
    } else finish();
  }

  function finish() {
    const v = values;
    const companion = [v.companionName, v.companionRelation, v.companionPhone].filter(Boolean).join(' · ');
    const p = emptyPlan();
    if (v.transport) p.transport = { status: 'confirmed', value: v.transport };
    if (companion) p.companion = { status: 'confirmed', value: companion };
    if (v.money) p.money = { status: 'confirmed', value: v.money };
    if (v.hospital) p.hospital = { status: 'confirmed', value: v.hospital };
    if (v.bloodDonor) p.bloodDonor = { status: 'confirmed', value: v.bloodDonor };

    const mother: MotherRecord = {
      id: 'device-' + Date.now(),
      name: v.name || 'Mother',
      village: 'Unknown',
      phone: v.phone || undefined,
      rchNumber: v.rchNumber || undefined,
      weeksPregnant: parsePregnancyWeeks(v.pregnancy),
      plan: p,
      flags: {
        urgent: false, sos: false,
        needsVisit: false, rchMissing: !v.name,
        noTransport: !v.transport, askedMedical: false, planNeedsReview: false,
      },
      updatedAt: new Date().toISOString(),
      thisDevice: true,
    };
    saveDeviceMother(mother);
    nav('/home');
  }

  const avatarState = mode === 'speaking' ? 'speaking' : mode === 'listening' ? 'listening' : 'welcoming';
  const showError = touched && missingRequired;

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: '4px 20px 22px', background: 'linear-gradient(#FFF7EE,#FCEBDA)', position: 'relative', animation: 'jnIn 0.3s ease both' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 44 }}>
        <button onClick={() => step > 0 ? (setStep(step - 1), setShowText(!isSupported)) : nav('/meet')} style={{ width: 40, height: 40, borderRadius: '50%', border: 'none', background: '#fff', cursor: 'pointer', fontSize: 20, color: colors.navy, boxShadow: '0 2px 8px rgba(12,45,85,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>‹</button>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontFamily: 'Mukta', fontSize: 16, fontWeight: 600, color: colors.navy }}>{t('onb.title', {}, lang)}</div>
          <div style={{ display: 'flex', gap: 4, alignItems: 'center', justifyContent: 'center', marginTop: 4 }}>
            {questions.map((_, i) => (
              <span key={i} style={{ width: i === step ? 18 : 6, height: 6, borderRadius: 3, background: i <= step ? colors.navy : colors.creamBorder, transition: 'all 0.3s' }} />
            ))}
          </div>
        </div>
        {!q.required ? (
          <button onClick={skip} style={{ border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted }}>{t('onb.skip', {}, lang)}</button>
        ) : (
          <span style={{ width: 48 }} />
        )}
      </div>

      {/* Avatar + question */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, marginTop: 18 }}>
        <Avatar state={avatarState} size={100} />
        <div style={{ background: '#fff', borderRadius: '18px 18px 18px 4px', padding: '12px 16px', boxShadow: '0 4px 14px rgba(12,45,85,0.06)', textAlign: 'center', animation: 'jnRise 0.3s ease both' }}>
          <div style={{ fontFamily: 'Mukta', fontSize: 17, fontWeight: 600, color: colors.navy, lineHeight: 1.4 }}>{q.label}</div>
          {q.required && <div style={{ fontFamily: 'Mukta', fontSize: 11, color: colors.saffron, marginTop: 2 }}>★ Required</div>}
        </div>
      </div>

      {/* Partial transcript */}
      {partial && <div style={{ marginTop: 10, textAlign: 'center', fontFamily: 'Mukta', fontSize: 14, color: colors.text, opacity: 0.7 }}>{partial}</div>}

      {/* Answer value */}
      {val && !showText && <div style={{ marginTop: 10, textAlign: 'center', fontFamily: 'Mukta', fontSize: 16, fontWeight: 600, color: colors.navy }}>{val}</div>}

      {/* Controls */}
      <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
        {!showText && (
          <>
            <div style={{ fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted }}>{mode === 'listening' ? t('talk.listening', {}, lang) : t('onb.hint', {}, lang)}</div>
            <MicButton state={mode === 'listening' ? 'listening' : mode === 'speaking' ? 'speaking' : 'idle'} onPress={startListening} />
            <button onClick={() => setShowText(true)} style={{ border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'Mukta', fontSize: 13, color: colors.saffron, textDecoration: 'underline' }}>{t('onb.typeInstead', {}, lang)}</button>
          </>
        )}

        {showText && q.inputType === 'yesno' && (
          <div style={{ display: 'flex', gap: 12, width: '100%' }}>
            {(['yes', 'no'] as const).map((opt) => {
              const label = opt === 'yes' ? t('onb.yes', {}, lang) : t('onb.no', {}, lang);
              const active = val.toLowerCase() === opt || val === label;
              return (
                <button key={opt} onClick={() => { setValue(opt); }} style={{ flex: 1, height: 54, border: `2px solid ${active ? colors.green : colors.creamDeep}`, borderRadius: 27, background: active ? colors.greenLight : '#fff', color: active ? colors.green : colors.navy, fontFamily: 'Mukta', fontSize: 17, fontWeight: 600, cursor: 'pointer', transition: 'all 0.2s' }}>
                  {label}
                </button>
              );
            })}
          </div>
        )}

        {showText && q.inputType !== 'yesno' && (
          <div style={{ width: '100%' }}>
            <input
              autoFocus
              value={val}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && advance()}
              placeholder={q.placeholder}
              type={q.inputType}
              style={{ width: '100%', height: 50, borderRadius: 16, border: `1.5px solid ${showError ? colors.red : colors.creamDeep}`, padding: '0 16px', fontFamily: 'Mukta', fontSize: 16, color: colors.navy, background: '#fff', outline: 'none', boxSizing: 'border-box' }}
            />
            {showError && (
              <div style={{ fontFamily: 'Mukta', fontSize: 12, color: colors.red, marginTop: 4, paddingLeft: 4 }}>{t('onb.required', {}, lang)}</div>
            )}
          </div>
        )}

        <button
          onClick={advance}
          disabled={showError}
          style={{ width: '100%', height: 54, border: 'none', borderRadius: 27, background: (touched && missingRequired) ? colors.creamBorder : colors.green, color: (touched && missingRequired) ? colors.textMuted : '#fff', fontFamily: 'Mukta', fontSize: 17, fontWeight: 600, cursor: (touched && missingRequired) ? 'not-allowed' : 'pointer', boxShadow: (touched && missingRequired) ? 'none' : '0 8px 18px rgba(35,122,35,0.28)', transition: 'all 0.2s' }}>
          {isLast ? t('onb.finish', {}, lang) : t('onb.next', {}, lang)}
        </button>
      </div>
    </div>
  );
}

function parsePregnancyWeeks(text: string): number | null {
  if (!text) return null;
  // Explicit "week" keyword in any language
  const weekMatch = /(\d+)\s*week/i.exec(text) ?? /(\d+)\s*सप्ताह/i.exec(text) ?? /(\d+)\s*आठवड/i.exec(text) ?? /(\d+)\s*અઠવ/i.exec(text) ?? /(\d+)\s*வாரம்/i.exec(text);
  if (weekMatch) return parseInt(weekMatch[1]);
  // Bare number → treat as weeks directly
  const numMatch = /\b(\d{1,2})\b/.exec(text);
  if (numMatch) return parseInt(numMatch[1]);
  return null;
}
