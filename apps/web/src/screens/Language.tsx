import { useState } from 'react';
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
  const [detecting, setDetecting] = useState(false);

  // Location is only used when she asks for it: it is sent to OpenStreetMap to look up the state.
  async function suggestFromLocation() {
    setDetecting(true);
    const l = await detectLanguage();
    setDetecting(false);
    pick(l);
  }

  function pick(l: Language) {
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
            {t('lang.question', {}, 'en')}
          </div>
          <div style={{ fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted, marginTop: 2 }}>{t('lang.question.sub', {}, 'en')}</div>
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
              {active && <span style={{ marginTop: 'auto', fontFamily: 'Mukta', fontSize: 12, fontWeight: 600, color: colors.saffron }}>{t('lang.selected', {}, 'en')}</span>}
            </button>
          );
        })}
      </div>

      <button onClick={() => pick('en')} style={{ border: `2px solid ${selected === 'en' ? colors.orange : colors.creamDeep}`, background: selected === 'en' ? '#FFF0E0' : 'transparent', borderRadius: 16, padding: 12, fontFamily: 'Mukta', fontSize: 15, fontWeight: 600, color: colors.text, cursor: 'pointer' }}>
        English{selected === 'en' ? ` · ${t('lang.selected', {}, 'en')}` : ''}
      </button>

      <div style={{ textAlign: 'center', fontFamily: 'Mukta', fontSize: 11, color: colors.saffron, fontWeight: 500 }}>
        🗣️ All 22 official Indian languages will be supported in the full version
      </div>

      <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
        <button onClick={() => void suggestFromLocation()} disabled={detecting} style={{ border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'Mukta', fontSize: 13, color: colors.saffron, textDecoration: 'underline' }}>
          {detecting ? t('lang.detecting', {}, 'en') : t('lang.useLocation', {}, 'en')}
        </button>
        <button onClick={proceed} disabled={!selected} style={{ width: '100%', height: 58, border: 'none', borderRadius: 29, background: selected ? colors.green : colors.creamBorder, color: selected ? '#fff' : colors.textMuted, fontFamily: 'Mukta', fontSize: 18, fontWeight: 600, cursor: selected ? 'pointer' : 'not-allowed', boxShadow: selected ? '0 8px 20px rgba(35,122,35,0.3)' : 'none' }}>
          {t('lang.continue', {}, selected ?? 'en')}
        </button>
      </div>
    </div>
  );
}
