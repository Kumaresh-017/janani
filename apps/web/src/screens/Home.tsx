import { useNavigate } from 'react-router-dom';
import { useApp } from '../AppContext';
import { Avatar } from '../components/Avatar';
import { t } from '../i18n';
import { getItem } from '../lib/storage';
import { colors } from '../theme';
import { weeksLeft } from '../birthplan/answers';
import { loadDeviceMother } from '../lib/mothers';

function DueRing({ weeks, weeksLeftCount }: { weeks: number; weeksLeftCount: number }) {
  const r = 42, circ = 2 * Math.PI * r;
  const frac = Math.min(1, weeks / 40);
  const dash = frac * circ;
  return (
    <svg width="96" height="96" viewBox="0 0 100 100">
      <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="9" />
      <circle cx="50" cy="50" r={r} fill="none" stroke={colors.orange} strokeWidth="9" strokeLinecap="round" strokeDasharray={`${dash} ${circ - dash}`} transform="rotate(-90 50 50)" />
      <text x="50" y="50" textAnchor="middle" fill="#fff" fontFamily="'Baloo 2'" fontWeight="700" fontSize="28" dominantBaseline="central">{weeksLeftCount}</text>
      <text x="50" y="68" textAnchor="middle" fill="#C9D3E0" fontFamily="Mukta" fontSize="11">weeks left</text>
    </svg>
  );
}

export function Home() {
  const nav = useNavigate();
  const { lang } = useApp();
  const onb = getItem<{ name: string; phone: string; pregnancy: string }>('janani_onboarding');
  const mother = loadDeviceMother();
  const name = mother?.name ?? onb?.name ?? 'Friend';
  const weeks = mother?.weeksPregnant ?? 31;
  const wLeft = weeksLeft(weeks);
  const planDone = mother ? Object.values(mother.plan).filter((p) => p.status === 'confirmed').length : 0;

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, position: 'relative' }}>
      <div style={{ flex: 1, overflowY: 'auto', padding: '8px 20px 120px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontFamily: "'Baloo 2'", fontSize: 24, fontWeight: 700, lineHeight: 1.1, color: colors.navy }}>{t('home.greeting', { name }, lang)}</div>
            <div style={{ fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted }}>Week {weeks} · Month {Math.floor(weeks / 4)}</div>
          </div>
          <img src="/assets/logo.png" alt="Janani" style={{ height: 46, width: 'auto' }} />
        </div>

        {/* Weekly talk card */}
        <div style={{ background: '#fff', borderRadius: 24, padding: 16, display: 'flex', flexDirection: 'column', gap: 14, boxShadow: '0 6px 20px rgba(12,45,85,0.07)' }}>
          <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
            <Avatar state="happy" size={56} />
            <div style={{ flex: 1 }}>
              <div style={{ fontFamily: 'Mukta', fontSize: 17, fontWeight: 600, lineHeight: 1.35, color: colors.navy }}>{t('home.weeklyCard', {}, lang)}</div>
              <div style={{ fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted }}>{t('home.weeklyCard.sub', {}, lang)}</div>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
            <button disabled style={{ height: 54, border: 'none', borderRadius: 27, background: colors.creamBorder, color: colors.textMuted, fontFamily: 'Mukta', fontSize: 17, fontWeight: 600, cursor: 'not-allowed', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, opacity: 0.65 }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={colors.textMuted} strokeWidth="2.2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
              {t('home.startTalk', {}, lang)}
            </button>
            <div style={{ textAlign: 'center', fontFamily: 'Mukta', fontSize: 11, color: colors.saffron, fontWeight: 600, letterSpacing: '0.03em' }}>⚙️ Key not set · Coming soon</div>
          </div>
        </div>

        {/* Stats grid */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div style={{ background: colors.navy, borderRadius: 22, padding: 16, color: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <DueRing weeks={weeks} weeksLeftCount={wLeft} />
            <div style={{ fontFamily: 'Mukta', fontSize: 12, lineHeight: 1.35, textAlign: 'center', color: '#DCE3EC' }}>{t('home.babyNote', {}, lang)}</div>
          </div>
          <button onClick={() => nav('/plan')} style={{ background: '#fff', borderRadius: 22, padding: 16, display: 'flex', flexDirection: 'column', gap: 8, cursor: 'pointer', border: 'none', textAlign: 'left', boxShadow: '0 6px 20px rgba(12,45,85,0.07)' }}>
            <div style={{ fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted }}>{t('home.plan', {}, lang)}</div>
            <div style={{ fontFamily: "'Baloo 2'", fontSize: 34, lineHeight: 1, color: colors.navy, fontWeight: 700 }}>
              {planDone}<span style={{ fontSize: 18, color: colors.textFaint }}>/5</span>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              {[...Array(5)].map((_, i) => (
                <span key={i} style={{ flex: 1, height: 8, borderRadius: 4, background: i < planDone ? colors.green : colors.creamBorder }} />
              ))}
            </div>
            {planDone < 5 && <div style={{ fontFamily: 'Mukta', fontSize: 12, lineHeight: 1.35, color: colors.redText, marginTop: 'auto' }}>{5 - planDone} items missing</div>}
          </button>
        </div>

        {/* Next checkup */}
        <div style={{ background: '#fff', borderRadius: 20, padding: '14px 16px', display: 'flex', gap: 12, alignItems: 'center', boxShadow: '0 6px 20px rgba(12,45,85,0.07)' }}>
          <div style={{ width: 48, height: 52, borderRadius: 14, background: colors.orangeLight, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: colors.saffron }}>
            <span style={{ fontFamily: "'Baloo 2'", fontSize: 20, lineHeight: 1, fontWeight: 700 }}>4</span>
            <span style={{ fontFamily: 'Mukta', fontSize: 11, fontWeight: 600 }}>Dec</span>
          </div>
          <div>
            <div style={{ fontFamily: 'Mukta', fontSize: 15, fontWeight: 600, color: colors.navy }}>{t('home.nextCheckup', {}, lang)}: Blood test</div>
            <div style={{ fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted }}>CHC Barabanki</div>
          </div>
        </div>

        {/* RCH warning */}
        <div style={{ background: colors.orangeLight, borderRadius: 20, padding: '14px 16px', display: 'flex', gap: 12, alignItems: 'center' }}>
          <span style={{ width: 10, height: 10, borderRadius: '50%', background: colors.orange, flexShrink: 0 }} />
          <div style={{ fontFamily: 'Mukta', fontSize: 13, lineHeight: 1.4, color: '#6B3A00' }}>{t('home.rchMissing', {}, lang)}</div>
        </div>
      </div>

      {/* SOS button */}
      <button onClick={() => nav('/sos')} aria-label="SOS" style={{ position: 'absolute', right: 18, bottom: 24, width: 66, height: 66, borderRadius: '50%', border: '4px solid #fff', background: colors.red, color: '#fff', fontFamily: "'Baloo 2'", fontSize: 17, fontWeight: 700, cursor: 'pointer', boxShadow: '0 8px 22px rgba(217,59,48,0.45)', zIndex: 11 }}>SOS</button>
    </div>
  );
}
