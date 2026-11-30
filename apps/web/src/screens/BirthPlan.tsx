import { useNavigate } from 'react-router-dom';
import { useApp } from '../AppContext';
import { Avatar } from '../components/Avatar';
import { t } from '../i18n';
import { loadDeviceMother } from '../lib/mothers';
import { emptyPlan, PLAN_ITEMS } from '../birthplan/flow';
import { colors } from '../theme';

const PLAN_ICONS: Record<string, string> = { transport: '🚗', companion: '👤', money: '💰', hospital: '🏥', bloodDonor: '🩸' };

export function BirthPlan() {
  const nav = useNavigate();
  const { lang } = useApp();
  const mother = loadDeviceMother();
  const plan = mother?.plan ?? emptyPlan();
  const done = PLAN_ITEMS.filter((i) => plan[i].status === 'confirmed').length;

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, position: 'relative' }}>
      <div style={{ flex: 1, overflowY: 'auto', padding: '8px 20px 120px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <button onClick={() => nav('/home')} aria-label="Back" style={{ width: 38, height: 38, borderRadius: '50%', border: 'none', background: '#fff', cursor: 'pointer', fontSize: 20, color: colors.navy, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 8px rgba(12,45,85,0.08)', flexShrink: 0 }}>‹</button>
          <Avatar state={done === 5 ? 'celebrating' : 'happy'} size={56} />
          <div>
            <div style={{ fontFamily: "'Baloo 2'", fontSize: 24, fontWeight: 700, lineHeight: 1.1, color: colors.navy }}>{t('plan.title', {}, lang)}</div>
            <div style={{ fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted }}>{t('plan.sub', { done }, lang)}</div>
          </div>
        </div>

        {PLAN_ITEMS.map((item) => {
          const entry = plan[item];
          const confirmed = entry.status === 'confirmed';
          const pending = entry.status === 'pending';
          return (
            <div key={item} style={{ background: '#fff', borderRadius: 18, padding: 14, display: 'flex', gap: 12, alignItems: 'center', border: `2px solid ${confirmed ? colors.greenLight : pending ? colors.orangeLight : colors.creamBorder}`, boxShadow: '0 4px 14px rgba(12,45,85,0.05)' }}>
              <div style={{ width: 44, height: 44, borderRadius: 14, background: confirmed ? colors.greenLight : pending ? colors.orangeLight : '#F5EFE8', color: confirmed ? colors.green : pending ? colors.saffron : colors.textFaint, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, flexShrink: 0 }}>
                {PLAN_ICONS[item]}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: 'Mukta', fontSize: 15, fontWeight: 600, color: colors.navy }}>
                  {t(`plan.item.${item}` as Parameters<typeof t>[0], {}, lang)}
                </div>
                <div style={{ fontFamily: 'Mukta', fontSize: 14, color: confirmed ? colors.text : colors.textMuted, marginTop: 1 }}>
                  {confirmed ? (entry.value ?? '') : pending ? t('plan.pending', {}, lang) : t('plan.missing', {}, lang)}
                </div>
              </div>
              {confirmed && <span style={{ fontSize: 18, color: colors.green }}>✓</span>}
            </div>
          );
        })}

        <button disabled style={{ marginTop: 4, height: 52, border: 'none', borderRadius: 26, background: colors.creamBorder, color: colors.textMuted, fontFamily: 'Mukta', fontSize: 16, fontWeight: 600, cursor: 'not-allowed', opacity: 0.65 }}>
          ◀︎) {t('plan.listen', {}, lang)}
        </button>
        <div style={{ textAlign: 'center', fontFamily: 'Mukta', fontSize: 11, color: colors.saffron, fontWeight: 600 }}>{t('home.keyNotSet', {}, lang)}</div>
        <div style={{ fontFamily: 'Mukta', fontSize: 12, lineHeight: 1.4, color: colors.textMuted, textAlign: 'center' }}>
          {t('plan.voiceNote', {}, lang)}
        </div>
      </div>

      <button onClick={() => nav('/sos')} aria-label="SOS" style={{ position: 'absolute', right: 18, bottom: 24, width: 66, height: 66, borderRadius: '50%', border: '4px solid #fff', background: colors.red, color: '#fff', fontFamily: "'Baloo 2'", fontSize: 17, fontWeight: 700, cursor: 'pointer', boxShadow: '0 8px 22px rgba(217,59,48,0.45)', zIndex: 11 }}>SOS</button>
    </div>
  );
}
