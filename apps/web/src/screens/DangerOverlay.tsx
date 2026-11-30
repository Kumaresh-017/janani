import { useNavigate } from 'react-router-dom';
import { useApp } from '../AppContext';
import { Avatar } from '../components/Avatar';
import { t } from '../i18n';
import { colors } from '../theme';

export function DangerOverlay({ name, onClose }: { name: string | null; onClose: () => void }) {
  const nav = useNavigate();
  const { lang } = useApp();

  return (
    <div style={{ position: 'absolute', inset: 0, background: '#FFF1EE', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '24px 22px', textAlign: 'center', animation: 'jnRise 0.3s ease both', zIndex: 20 }}>
      <span style={{ padding: '5px 12px', borderRadius: 12, background: colors.redBorder, fontFamily: 'Mukta', fontSize: 11, fontWeight: 600, letterSpacing: '0.06em', color: colors.redText }}>
        {t('danger.badge', {}, lang)}
      </span>

      <div style={{ marginTop: 22 }}>
        <Avatar state="danger" size={120} />
      </div>

      <div style={{ marginTop: 20, fontFamily: "'Baloo 2'", fontSize: 23, fontWeight: 700, lineHeight: 1.3, color: colors.redDark }}>
        {name ? t('danger.title', { name }, lang) : t('danger.title.anon', {}, lang)}
      </div>
      <div style={{ fontFamily: 'Mukta', fontSize: 14, color: colors.textMuted, marginTop: 4 }}>
        {t('danger.sub', {}, lang)}
      </div>

      <div style={{ marginTop: 16, width: '100%', background: '#fff', borderRadius: 18, padding: '14px 16px', textAlign: 'left' }}>
        <div style={{ fontFamily: 'Mukta', fontSize: 12, fontWeight: 600, color: colors.textFaint, letterSpacing: '0.05em' }}>{t('danger.getHelp', {}, lang)}</div>
        <div style={{ fontFamily: 'Mukta', fontSize: 14, lineHeight: 1.6, color: colors.text, marginTop: 4 }}>{t('danger.signs', {}, lang)}</div>
      </div>

      <div style={{ marginTop: 'auto', width: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <a href="tel:102" style={{ height: 58, borderRadius: 29, background: colors.red, color: '#fff', fontFamily: 'Mukta', fontSize: 18, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' }}>
          {t('danger.call108', {}, lang)}
        </a>
        <button onClick={() => { onClose(); nav('/sos'); }} style={{ height: 50, borderRadius: 25, border: `2px solid ${colors.red}`, background: '#fff', color: colors.redText, fontFamily: 'Mukta', fontSize: 16, fontWeight: 600, cursor: 'pointer' }}>
          {t('danger.sos', {}, lang)}
        </button>
        <div style={{ fontFamily: 'Mukta', fontSize: 12, color: colors.textFaint }}>{t('danger.ashaAlerted', {}, lang)}</div>
      </div>
    </div>
  );
}
