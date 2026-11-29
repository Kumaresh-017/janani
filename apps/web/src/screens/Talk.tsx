import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../AppContext';
import { Avatar, type AvatarState } from '../components/Avatar';
import { MicButton } from '../components/MicButton';
import { t } from '../i18n';
import { loadDeviceMother, saveDeviceMother, withAlert, type MotherRecord } from '../lib/mothers';
import { checkSafety } from '../safety/rules';
import { colors } from '../theme';
import { type FlowResult, type FlowState, type Say, confirmedCount, hear, initialStateFrom, repeat, start } from '../birthplan/flow';
import { isSupported, listen } from '../voice/recognition';
import { cancelSpeech, speak } from '../voice/tts';
import { DangerOverlay } from './DangerOverlay';

// Extend mothers.ts with fromFlow helper inline
function fromFlowState(state: FlowState, prev: MotherRecord | null): MotherRecord {
  const existing: MotherRecord = prev ?? {
    id: 'device-' + Date.now(),
    name: state.name ?? 'Mother',
    village: '',
    weeksPregnant: state.weeksPregnant,
    plan: state.plan,
    flags: { urgent: false, sos: false, needsVisit: false, rchMissing: false, noTransport: false, askedMedical: false, planNeedsReview: false },
    updatedAt: new Date().toISOString(),
    thisDevice: true,
  };
  return {
    ...existing,
    name: state.name ?? existing.name,
    weeksPregnant: state.weeksPregnant ?? existing.weeksPregnant,
    plan: state.plan,
    flags: {
      ...existing.flags,
      // A talk can raise these flags but never clears one the ASHA has not seen yet.
      urgent: existing.flags.urgent || state.flags.urgent,
      needsVisit: existing.flags.needsVisit || state.flags.needsVisit,
      askedMedical: existing.flags.askedMedical || state.flags.askedMedical,
      planNeedsReview: state.flags.planNeedsReview,
      noTransport: state.plan.transport.status !== 'confirmed',
    },
    updatedAt: new Date().toISOString(),
    thisDevice: true,
  };
}

type Mode = 'idle' | 'speaking' | 'listening' | 'thinking' | 'paused' | 'finished' | 'stopped';
type Line = { id: number; who: 'janani' | 'you'; text: string };

function sayParams(say: Say, lang: Parameters<typeof t>[2]): Record<string, string | number> {
  const params: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(say.params ?? {})) {
    params[k] = typeof v === 'object' ? t(v.key, undefined, lang) : v;
  }
  return params;
}

function renderSay(say: Say, lang: Parameters<typeof t>[2]): string {
  return t(say.key, sayParams(say, lang), lang);
}

const PLAN_LABELS: Record<string, string> = { transport: '🚗', companion: '👤', money: '💰', hospital: '🏥', bloodDonor: '🩸' };

export function Talk() {
  const nav = useNavigate();
  const { lang } = useApp();
  const [flow, setFlow] = useState<FlowState>(() => {
    const saved = loadDeviceMother();
    return initialStateFrom(saved ? { name: saved.name, weeksPregnant: saved.weeksPregnant, plan: saved.plan } : null);
  });
  const [lines, setLines] = useState<Line[]>([]);
  const [partial, setPartial] = useState('');
  const [mode, setMode] = useState<Mode>('idle');
  const [danger, setDanger] = useState(false);
  const [showText, setShowText] = useState(!isSupported);
  const [textInput, setTextInput] = useState('');

  const flowRef = useRef<FlowState>(flow);
  const prevMotherRef = useRef<MotherRecord | null>(null);
  const runId = useRef(0);
  const lineId = useRef(0);

  useEffect(() => {
    prevMotherRef.current = loadDeviceMother();
    return () => { runId.current += 1; cancelSpeech(); };
  }, []);

  function addLine(who: Line['who'], text: string) {
    lineId.current += 1;
    setLines((prev) => [...prev, { id: lineId.current, who, text }]);
  }

  async function commit(state: FlowState, heard?: string) {
    flowRef.current = state;
    setFlow(state);
    let rec = fromFlowState(state, prevMotherRef.current);
    // Keep the mother's own words that triggered a safety rule, so the ASHA knows why she is urgent.
    if (heard) {
      const match = checkSafety(heard, lang, state.step);
      if (match === 'danger' || match === 'selfHarm') rec = withAlert(rec, match, heard);
    }
    prevMotherRef.current = rec;
    await saveDeviceMother(rec);
  }

  async function converse(first: FlowResult, id: number, firstHeard?: string) {
    let result = first;
    let heard = firstHeard;
    while (runId.current === id) {
      await commit(result.state, heard);
      heard = undefined;
      setMode('speaking');
      for (const say of result.say) {
        const text = renderSay(say, lang);
        addLine('janani', text);
        // Recorded voice when this exact text was recorded, browser voice otherwise.
        await speak(say.key, lang, sayParams(say, lang));
        if (runId.current !== id) return;
      }
      if (result.event === 'danger') { setMode('stopped'); setDanger(true); return; }
      if (result.event === 'sosRequest') { setMode('paused'); nav('/sos'); return; }
      if (result.event === 'noResponse' && result.state.step !== 'done') { setMode('paused'); return; }
      if (result.state.step === 'done') { setMode('finished'); return; }

      setMode('listening');
      setPartial('');
      let text = '';
      if (isSupported) {
        try { text = (await listen(lang, setPartial)).text; }
        catch { setMode('paused'); return; }
      } else {
        setMode('paused'); return;
      }
      if (runId.current !== id) return;
      setPartial('');
      if (text) addLine('you', text);
      heard = text;
      result = hear(result.state, text, lang);
    }
  }

  function begin(result: FlowResult, heard?: string) {
    runId.current += 1;
    void converse(result, runId.current, heard);
  }

  function pause() {
    runId.current += 1;
    cancelSpeech();
    setPartial('');
    setMode('paused');
  }

  function handleTextSubmit() {
    if (!textInput.trim()) return;
    addLine('you', textInput);
    const result = hear(flowRef.current, textInput, lang);
    setTextInput('');
    begin(result, textInput);
  }

  const planDone = confirmedCount(flow.plan);
  const avatarState: AvatarState = mode === 'speaking' ? 'speaking' : mode === 'listening' ? 'listening' : mode === 'stopped' ? 'danger' : 'welcoming';

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: '4px 20px 22px', position: 'relative', background: 'linear-gradient(#FFF7EE,#FCEBDA)' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 44 }}>
        <button onClick={() => { pause(); nav('/home'); }} style={{ width: 40, height: 40, borderRadius: '50%', border: 'none', background: '#fff', cursor: 'pointer', fontSize: 20, color: colors.navy, boxShadow: '0 2px 8px rgba(12,45,85,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>‹</button>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontFamily: 'Mukta', fontSize: 16, fontWeight: 600, color: colors.navy }}>{t('talk.title', {}, lang)}</div>
          <div style={{ fontFamily: 'Mukta', fontSize: 12, color: colors.textMuted }}>{planDone}/5 {t('home.plan', {}, lang)}</div>
        </div>
        <button onClick={() => nav('/call')} style={{ height: 36, padding: '0 12px', borderRadius: 17, border: `1px solid ${colors.orangeBorder}`, background: colors.orangeLight, cursor: 'pointer', fontFamily: 'Mukta', fontSize: 11, fontWeight: 600, color: colors.saffronDeep }}>
          {t('talk.phoneMode', {}, lang)}
        </button>
      </div>

      {/* Avatar */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, marginTop: 18 }}>
        <Avatar state={avatarState} size={110} />
        <span style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '5px 12px', borderRadius: 14, background: '#fff', fontFamily: 'Mukta', fontSize: 12, fontWeight: 600, color: colors.text, boxShadow: '0 2px 8px rgba(12,45,85,0.06)' }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: mode === 'listening' ? colors.green : mode === 'speaking' ? colors.orange : colors.navy }} />
          {mode === 'listening' ? t('talk.listening', {}, lang) : mode === 'speaking' ? t('talk.speaking', {}, lang) : mode === 'thinking' ? t('talk.thinking', {}, lang) : t('app.name', {}, lang)}
        </span>
      </div>

      {/* Plan strip */}
      <div style={{ display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap', margin: '10px 0' }}>
        {Object.entries(flow.plan).map(([key, entry]) => (
          <span key={key} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 12, background: entry.status === 'confirmed' ? colors.greenLight : entry.status === 'pending' ? colors.orangeLight : '#F0ECEB', fontFamily: 'Mukta', fontSize: 12, fontWeight: 600, color: entry.status === 'confirmed' ? colors.greenDark : entry.status === 'pending' ? colors.saffronDeep : colors.textMuted, transition: 'all 0.3s' }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: entry.status === 'confirmed' ? colors.green : entry.status === 'pending' ? colors.orange : colors.creamBorder }} />
            {PLAN_LABELS[key]}
          </span>
        ))}
      </div>

      {/* Chat log */}
      <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: 10, padding: '4px 2px' }}>
        {lines.slice(-6).map((line) => (
          <div key={line.id} style={{ textAlign: 'center', animation: 'jnRise 0.35s ease both' }}>
            <div style={{ fontFamily: 'Mukta', fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', color: line.who === 'janani' ? colors.saffron : colors.navy, textTransform: 'uppercase' }}>{line.who === 'janani' ? t('talk.title', {}, lang) : t('talk.you', {}, lang)}</div>
            <div style={{ fontFamily: 'Mukta', fontSize: 19, fontWeight: 600, lineHeight: 1.4, color: colors.navy, marginTop: 2 }}>{line.text}</div>
          </div>
        ))}
        {partial && <div style={{ textAlign: 'center', fontFamily: 'Mukta', fontSize: 15, color: colors.text, opacity: 0.6 }}>{partial}</div>}
      </div>

      {/* Controls */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, minHeight: 110 }}>
        {mode === 'idle' && (
          <MicButton state="idle" onPress={() => begin(start(flowRef.current))} />
        )}
        {mode === 'paused' && !showText && (
          <>
            <MicButton state="idle" onPress={() => begin(repeat(flowRef.current))} />
            <div style={{ fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted }}>{t('talk.resume', {}, lang)}</div>
            {!showText && <button onClick={() => setShowText(true)} style={{ border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'Mukta', fontSize: 13, color: colors.saffron, textDecoration: 'underline' }}>{t('onb.typeInstead', {}, lang)}</button>}
          </>
        )}
        {(mode === 'speaking' || mode === 'listening') && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <MicButton state={mode} onPress={pause} size={70} />
            <span style={{ fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted }}>{mode === 'listening' ? t('talk.listening', {}, lang) : t('talk.speaking', {}, lang)}</span>
          </div>
        )}
        {(mode === 'finished' || mode === 'stopped') && (
          <>
            <div style={{ fontFamily: 'Mukta', fontSize: 15, fontWeight: 700, color: mode === 'finished' ? colors.green : colors.redText, textAlign: 'center' }}>
              {mode === 'finished' ? t('talk.saved', {}, lang) : t('danger.badge', {}, lang)}
            </div>
            <button onClick={() => nav('/asha')} style={{ height: 54, border: 'none', borderRadius: 27, background: colors.navy, color: '#fff', fontFamily: 'Mukta', fontSize: 16, fontWeight: 600, cursor: 'pointer', width: '100%' }}>
              {t('talk.openAsha', {}, lang)}
            </button>
          </>
        )}

        {/* Text input fallback */}
        {showText && mode === 'paused' && (
          <div style={{ width: '100%', display: 'flex', gap: 8 }}>
            <input value={textInput} onChange={(e) => setTextInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleTextSubmit()} placeholder={t('onb.typeHint', {}, lang)} style={{ flex: 1, height: 44, borderRadius: 22, border: `1.5px solid ${colors.creamDeep}`, padding: '0 14px', fontFamily: 'Mukta', fontSize: 15, outline: 'none' }} />
            <button onClick={handleTextSubmit} style={{ height: 44, padding: '0 18px', borderRadius: 22, border: 'none', background: colors.green, color: '#fff', fontFamily: 'Mukta', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>→</button>
          </div>
        )}

        {/* Demo danger trigger */}
        {(mode === 'idle' || mode === 'paused') && (
          <button onClick={() => { const r = hear(flowRef.current, 'there is bleeding', lang); begin(r, 'there is bleeding'); }} style={{ border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'Mukta', fontSize: 12, color: colors.redText, textDecoration: 'underline' }}>
            {t('talk.demo', {}, lang)}
          </button>
        )}
      </div>

      {/* SOS button */}
      <button onClick={() => { pause(); nav('/sos'); }} aria-label="SOS" style={{ position: 'absolute', right: 14, top: 50, width: 56, height: 56, borderRadius: '50%', border: '3px solid #fff', background: colors.red, color: '#fff', fontFamily: "'Baloo 2'", fontSize: 14, fontWeight: 700, cursor: 'pointer', boxShadow: '0 6px 18px rgba(217,59,48,0.45)', zIndex: 11 }}>SOS</button>

      {danger && <DangerOverlay name={flow.name} onClose={() => setDanger(false)} />}
    </div>
  );
}
