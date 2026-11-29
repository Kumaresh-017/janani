import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../AppContext';
import { Avatar } from '../components/Avatar';
import { LANG_META, t } from '../i18n';
import { colors } from '../theme';
import { cancelSpeech, speak } from '../voice/tts';

export function MeetJanani() {
  const nav = useNavigate();
  const { lang } = useApp();
  const [playing, setPlaying] = useState(false);
  useEffect(() => () => cancelSpeech(), []);

  async function listenIntro() {
    setPlaying(true);
    await speak('meet.intro', lang);
    setPlaying(false);
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '10px 26px 28px', textAlign: 'center', background: 'linear-gradient(#FFF7EE 0,#FFF7EE 70%,#F8E9D8 100%)', animation: 'jnIn 0.4s ease both' }}>
      <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 16, background: '#F3E8DB', fontFamily: 'Mukta', fontSize: 12, fontWeight: 600, color: colors.text }}>
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: colors.green }} />
          {t('meet.badge', {}, lang)}
        </span>
        <button onClick={() => { nav('/language'); }} style={{ border: `1px solid ${colors.creamDeep}`, background: '#fff', borderRadius: 16, padding: '6px 12px', fontFamily: 'Mukta', fontSize: 12, fontWeight: 600, color: colors.saffron, cursor: 'pointer' }}>
          {LANG_META[lang].native} / EN
        </button>
      </div>

      <div style={{ marginTop: 26, position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <Avatar state="welcoming" size={140} />
        <span style={{ marginTop: -18, position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 18, background: '#fff', boxShadow: '0 4px 14px rgba(12,45,85,0.1)', fontFamily: 'Mukta', fontSize: 13, fontWeight: 600, color: colors.green }}>
          {t('meet.careSister', {}, lang)}
        </span>
      </div>

      <div style={{ marginTop: 22, fontFamily: "'Baloo 2'", fontSize: 26, fontWeight: 700, lineHeight: 1.2, color: colors.navy }}>
        {t('meet.greeting', {}, lang)}
      </div>
      <div style={{ fontFamily: 'Mukta', fontSize: 16, color: colors.green, marginTop: 2 }}>
        {t('meet.greeting.sub', {}, lang)}
      </div>
      <div style={{ marginTop: 12, fontFamily: 'Mukta', fontSize: 15, lineHeight: 1.55, color: colors.text, maxWidth: 300 }}>
        {t('meet.intro', {}, lang)}
      </div>

      <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, width: '100%' }}>
        <button onClick={() => { cancelSpeech(); nav('/onboarding'); }} aria-label={t('meet.startSpeak', {}, lang)} style={{ position: 'relative', width: 84, height: 84, borderRadius: '50%', border: 'none', background: colors.green, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 0 12px rgba(35,122,35,0.12),0 10px 24px rgba(35,122,35,0.35)' }}>
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round">
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
        </button>
        <div style={{ fontFamily: 'Mukta', fontSize: 17, fontWeight: 600, color: colors.navy }}>{t('meet.startSpeak', {}, lang)}</div>
        <button onClick={() => void listenIntro()} disabled={playing} style={{ border: 'none', background: '#F3E8DB', borderRadius: 18, padding: '8px 16px', fontFamily: 'Mukta', fontSize: 13, fontWeight: 600, color: colors.saffron, cursor: 'pointer' }}>
          ◀︎) {t('meet.listen', {}, lang)}
        </button>
      </div>
    </div>
  );
}
