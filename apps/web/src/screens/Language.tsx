import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../AppContext';
import { Avatar } from '../components/Avatar';
import { type Language, LANG_META, t } from '../i18n';
import { detectLanguage } from '../lib/location';
import { colors } from '../theme';

const LANG_OPTIONS: Language[] = ['hi', 'mr', 'gu', 'ta'];

export function Language() {
  const nav = useNavigate();
  const { setLang } = useApp();
  const [selected, setSelected] = useState<Language | null>(null);
  const [detecting, setDetecting] = useState(true);
  const manuallyPicked = useRef(false);

  useEffect(() => {
    detectLanguage().then((l) => {
      // Only apply GPS result if the user hasn't manually chosen a language yet
      if (!manuallyPicked.current && l !== 'en') { setSelected(l); setLang(l); }
      setDetecting(false);
    });
  }, [setLang]);

  function pick(l: Language) {
    manuallyPicked.current = true;
    setSelected(l);
    setLang(l);
  }

  function proceed() {
    nav('/meet');
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: '16px 22px 26px', gap: 18, overflowY: 'auto', background: colors.bg }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, marginBottom: 4 }}>
        <img src="/assets/logo-mark.png" alt="" style={{ height: 48, width: 'auto' }} />
        <img src="/assets/logo-word.png" alt="Janani" style={{ height: 34, width: 'auto' }} />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <Avatar state="welcoming" size={56} />
        <div style={{ flex: 1, background: '#fff', borderRadius: '18px 18px 18px 4px', padding: '12px 14px', boxShadow: '0 4px 14px rgba(12,45,85,0.06)' }}>
          <div style={{ fontFamily: 'Mukta', fontSize: 17, fontWeight: 600, color: colors.navy, lineHeight: 1.3 }}>
            {detecting ? 'Detecting your location…' : t('lang.question', {}, 'en')}
          </div>
          <div style={{ fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted, marginTop: 2 }}>
            Which language would you like to speak in?
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        {LANG_OPTIONS.map((l) => {
          const meta = LANG_META[l];
          const active = selected === l;
          return (
            <button key={l} onClick={() => pick(l)} style={{ border: `2px solid ${active ? colors.orange : colors.creamBorder}`, background: active ? '#FFF0E0' : '#fff', borderRadius: 22, padding: '18px 14px', textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 6, minHeight: 118, transition: 'all 0.2s' }}>
              <span style={{ fontFamily: meta.font, fontSize: 26, lineHeight: 1.1, color: colors.navy }}>{meta.native}</span>
              <span style={{ fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted }}>{meta.en}</span>
              {active && <span style={{ marginTop: 'auto', fontFamily: 'Mukta', fontSize: 12, fontWeight: 600, color: colors.saffron }}>✓ Selected</span>}
            </button>
          );
        })}
      </div>

      <button onClick={() => { manuallyPicked.current = true; setLang('en'); nav('/meet'); }} style={{ border: `1.5px solid ${colors.creamDeep}`, background: 'transparent', borderRadius: 16, padding: 12, fontFamily: 'Mukta', fontSize: 15, fontWeight: 600, color: colors.text, cursor: 'pointer' }}>
        English
      </button>

      <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
        <div style={{ fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted }}>{t('lang.orSay', {}, 'en')}</div>
        <button onClick={proceed} style={{ width: '100%', height: 58, border: 'none', borderRadius: 29, background: colors.green, color: '#fff', fontFamily: 'Mukta', fontSize: 18, fontWeight: 600, cursor: 'pointer', boxShadow: '0 8px 20px rgba(35,122,35,0.3)' }}>
          Continue
        </button>
      </div>
    </div>
  );
}
