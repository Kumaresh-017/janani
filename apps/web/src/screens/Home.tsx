import { Navigate, useNavigate } from 'react-router-dom';
import { useApp } from '../AppContext';
import { Avatar } from '../components/Avatar';
import { LANG_META, type TranslationKey, t } from '../i18n';
import { base } from '../lib/base';
import { colors } from '../theme';
import { monthFromWeeks, weeksLeft } from '../birthplan/answers';
import { loadDeviceMother } from '../lib/mothers';

function babyNoteKey(weeks: number | null): TranslationKey {
  if (weeks == null) return 'home.monthUnknown';
  if (weeks < 13) return 'home.baby.early';
  if (weeks < 20) return 'home.baby.mid';
  if (weeks < 28) return 'home.baby.kick';
  if (weeks < 36) return 'home.babyNote';
  return 'home.baby.ready';
}

function DueRing({ weeks, weeksLeftCount, label }: { weeks: number | null; weeksLeftCount: number | null; label: string }) {
  const r = 42, circ = 2 * Math.PI * r;
  const frac = weeks == null ? 0 : Math.min(1, weeks / 40);
  const dash = frac * circ;
  return (
    <svg width="96" height="96" viewBox="0 0 100 100">
      <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth="9" />
      <circle cx="50" cy="50" r={r} fill="none" stroke={colors.orange} strokeWidth="9" strokeLinecap="round" strokeDasharray={`${dash} ${circ - dash}`} transform="rotate(-90 50 50)" />
      <text x="50" y="50" textAnchor="middle" fill="#fff" fontFamily="'Baloo 2'" fontWeight="700" fontSize="28" dominantBaseline="central">{weeksLeftCount ?? '?'}</text>
      <text x="50" y="68" textAnchor="middle" fill="#C9D3E0" fontFamily="Mukta" fontSize="11">{label}</text>
    </svg>
  );
}

export function Home() {
  const nav = useNavigate();
  const { lang } = useApp();
  const mother = loadDeviceMother();
  if (!mother) return <Navigate to="/meet" replace />;
  const weeks = mother.weeksPregnant;
  const wLeft = weeks == null ? null : weeksLeft(weeks);
  const planDone = Object.values(mother.plan).filter((p) => p.status === 'confirmed').length;
  // Placeholder check-up a week from today, clearly labelled as an example.
  const checkup = new Date(Date.now() + 7 * 86400000);
  const checkupMonth = checkup.toLocaleDateString(LANG_META[lang].bcp47, { month: 'short' });

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, position: 'relative' }}>
      <div style={{ flex: 1, overflowY: 'auto', padding: '8px 20px 120px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontFamily: "'Baloo 2'", fontSize: 24, fontWeight: 700, lineHeight: 1.1, color: colors.navy }}>{t('home.greeting', { name: mother.name }, lang)}</div>
            <div style={{ fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted }}>{weeks == null ? t('home.monthUnknown', {}, lang) : t('home.weekMonth', { week: weeks, month: monthFromWeeks(weeks) }, lang)}</div>
          </div>
          <img src={base('/assets/logo.png')} alt="Janani" style={{ height: 46, width: 'auto' }} />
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
            <button onClick={() => nav('/talk')} style={{ height: 64, border: 'none', borderRadius: 32, background: colors.green, color: '#fff', fontFamily: 'Mukta', fontSize: 17, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, boxShadow: '0 8px 18px rgba(35,122,35,0.28)' }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
              {t('home.startTalk', {}, lang)}
            </button>
            <div style={{ textAlign: 'center', fontFamily: 'Mukta', fontSize: 11, color: colors.saffron, fontWeight: 600, letterSpacing: '0.03em' }}>{t('home.talkNote', {}, lang)}</div>
          </div>
        </div>

        {/* Stats grid */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div style={{ background: colors.navy, borderRadius: 22, padding: 16, color: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <DueRing weeks={weeks} weeksLeftCount={wLeft} label={t('home.weeksLeftLabel', {}, lang)} />
            <div style={{ fontFamily: 'Mukta', fontSize: 12, lineHeight: 1.35, textAlign: 'center', color: '#DCE3EC' }}>{t(babyNoteKey(weeks), {}, lang)}</div>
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
            {planDone < 5 && <div style={{ fontFamily: 'Mukta', fontSize: 12, lineHeight: 1.35, color: colors.redText, marginTop: 'auto' }}>{t('home.planMissing', { count: 5 - planDone }, lang)}</div>}
          </button>
        </div>

        {/* Next checkup */}
        <div style={{ background: '#fff', borderRadius: 20, padding: '14px 16px', display: 'flex', gap: 12, alignItems: 'center', boxShadow: '0 6px 20px rgba(12,45,85,0.07)' }}>
          <div style={{ width: 48, height: 52, borderRadius: 14, background: colors.orangeLight, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: colors.saffron }}>
            <span style={{ fontFamily: "'Baloo 2'", fontSize: 20, lineHeight: 1, fontWeight: 700 }}>{checkup.getDate()}</span>
            <span style={{ fontFamily: 'Mukta', fontSize: 11, fontWeight: 600 }}>{checkupMonth}</span>
          </div>
          <div>
            <div style={{ fontFamily: 'Mukta', fontSize: 15, fontWeight: 600, color: colors.navy }}>{t('home.nextCheckup', {}, lang)}: {t('home.checkupTest', {}, lang)}</div>
            <div style={{ fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted }}>{t('home.checkupSample', {}, lang)}</div>
          </div>
        </div>

        {/* RCH warning, only when she has no RCH number */}
        {mother.flags.rchMissing && <div style={{ background: colors.orangeLight, borderRadius: 20, padding: '14px 16px', display: 'flex', gap: 12, alignItems: 'center' }}>
          <span style={{ width: 10, height: 10, borderRadius: '50%', background: colors.orange, flexShrink: 0 }} />
          <div style={{ fontFamily: 'Mukta', fontSize: 13, lineHeight: 1.4, color: '#6B3A00' }}>{t('home.rchMissing', {}, lang)}</div>
        </div>}
      </div>

      {/* SOS button */}
      <button onClick={() => nav('/sos')} aria-label="SOS" style={{ position: 'absolute', right: 18, bottom: 24, width: 66, height: 66, borderRadius: '50%', border: '4px solid #fff', background: colors.red, color: '#fff', fontFamily: "'Baloo 2'", fontSize: 17, fontWeight: 700, cursor: 'pointer', boxShadow: '0 8px 22px rgba(217,59,48,0.45)', zIndex: 11 }}>SOS</button>
    </div>
  );
}
