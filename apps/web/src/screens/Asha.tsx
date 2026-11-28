import { useEffect, useState } from 'react';
import { useApp } from '../AppContext';
import { t } from '../i18n';
import { allMothers, clearDeviceMother, planProgress, type MotherRecord } from '../lib/mothers';
import { weeksLeft } from '../birthplan/answers';
import { colors } from '../theme';

type FlagKey = keyof MotherRecord['flags'];
const FLAG_CONFIGS: { key: FlagKey; labelKey: Parameters<typeof t>[0]; bg: string; fg: string }[] = [
  { key: 'urgent', labelKey: 'asha.flag.urgent', bg: colors.redBorder, fg: colors.redText },
  { key: 'sos', labelKey: 'asha.flag.sos', bg: '#FADAD5', fg: '#7A1A14' },
  { key: 'needsVisit', labelKey: 'asha.flag.needsVisit', bg: colors.orangeLight, fg: colors.saffronDeep },
  { key: 'rchMissing', labelKey: 'asha.flag.rchMissing', bg: '#FFF0E0', fg: colors.saffron },
  { key: 'noTransport', labelKey: 'asha.flag.noTransport', bg: colors.orangeLight, fg: colors.saffronDeep },
  { key: 'askedMedical', labelKey: 'asha.flag.askedMedical', bg: '#EEF2FF', fg: '#3730A3' },
  { key: 'planNeedsReview', labelKey: 'asha.flag.planNeedsReview', bg: '#F3F4F6', fg: colors.text },
];

function MotherCard({ m, lang }: { m: MotherRecord; lang: ReturnType<typeof useApp>['lang'] }) {
  const [expanded, setExpanded] = useState(false);
  const done = planProgress(m);
  const wLeft = m.weeksPregnant != null ? weeksLeft(m.weeksPregnant) : null;
  const initials = m.name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const urgent = m.flags.urgent || m.flags.sos;
  const avBg = urgent ? colors.redBorder : colors.greenLight;
  const avFg = urgent ? colors.redText : colors.green;

  return (
    <button onClick={() => setExpanded(!expanded)} style={{ border: 'none', textAlign: 'left', cursor: 'pointer', background: '#fff', borderRadius: 18, padding: 14, display: 'flex', flexDirection: 'column', gap: 10, boxShadow: '0 4px 14px rgba(12,45,85,0.05)', width: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
        <span style={{ width: 42, height: 42, borderRadius: '50%', background: avBg, color: avFg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Baloo 2'", fontSize: 17, fontWeight: 700, flexShrink: 0 }}>{initials}</span>
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: 'Mukta', fontSize: 16, fontWeight: 600, color: colors.navy }}>{m.name}</div>
          <div style={{ fontFamily: 'Mukta', fontSize: 12, color: colors.textMuted }}>{m.village} · {wLeft != null ? t('asha.weeksLeft', { weeks: wLeft }, lang) : t('asha.weeksUnknown', {}, lang)}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontFamily: 'Mukta', fontSize: 13, fontWeight: 600, color: done === 5 ? colors.green : colors.navy }}>{t('asha.planProgress', { done }, lang)}</div>
          {m.thisDevice && <div style={{ fontFamily: 'Mukta', fontSize: 11, color: colors.saffron, fontWeight: 600 }}>{t('asha.thisDevice', {}, lang)}</div>}
        </div>
      </div>

      {/* Flags + call button row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        {FLAG_CONFIGS.filter((f) => m.flags[f.key]).map((f) => (
          <span key={f.key} style={{ padding: '3px 8px', borderRadius: 8, background: f.bg, fontFamily: 'Mukta', fontSize: 11, fontWeight: 600, color: f.fg }}>{t(f.labelKey, {}, lang)}</span>
        ))}
        {m.phone && (
          <a
            href={`tel:${m.phone}`}
            onClick={(e) => e.stopPropagation()}
            style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 5, padding: '5px 12px', borderRadius: 14, background: colors.green, color: '#fff', fontFamily: 'Mukta', fontSize: 12, fontWeight: 600, textDecoration: 'none', flexShrink: 0 }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 11a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.6 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 9.6a16 16 0 0 0 6.29 6.29l.96-.96a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" /></svg>
            Call
          </a>
        )}
      </div>

      {/* Expanded plan */}
      {expanded && (
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 6, animation: 'jnRise 0.2s ease both' }}>
          {Object.entries(m.plan).map(([k, v]) => (
            <div key={k} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, fontFamily: 'Mukta' }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, background: v.status === 'confirmed' ? colors.green : v.status === 'pending' ? colors.orange : colors.creamBorder }} />
              <span style={{ color: colors.textMuted, minWidth: 70 }}>{t(`plan.item.${k}` as Parameters<typeof t>[0], {}, lang)}</span>
              <span style={{ color: v.status === 'confirmed' ? colors.text : colors.textFaint }}>{v.status === 'confirmed' ? (v.value ?? '') : v.status === 'pending' ? t('plan.pending', {}, lang) : t('plan.missing', {}, lang)}</span>
            </div>
          ))}
          {/* RCH registration */}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, fontFamily: 'Mukta', marginTop: 2, paddingTop: 6, borderTop: `1px solid ${colors.creamBorder}` }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, background: m.rchNumber ? colors.green : colors.creamBorder }} />
            <span style={{ color: colors.textMuted, minWidth: 70 }}>{t('asha.rch', {}, lang)}</span>
            <span style={{ color: m.rchNumber ? colors.text : colors.textFaint, fontWeight: m.rchNumber ? 600 : 400 }}>{m.rchNumber ?? t('asha.rchMissing', {}, lang)}</span>
          </div>
        </div>
      )}
    </button>
  );
}

export function Asha() {
  const { lang } = useApp();
  const [mothers, setMothers] = useState(() => allMothers());

  useEffect(() => { setMothers(allMothers()); }, []);

  const urgent = mothers.filter((m) => m.flags.urgent || m.flags.sos).length;
  const plansDone = mothers.filter((m) => planProgress(m) === 5).length;

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, position: 'relative', background: '#F6F3EE' }}>
      <div style={{ flex: 1, overflowY: 'auto', padding: '8px 18px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontFamily: 'Mukta', fontSize: 13, color: colors.textMuted }}>{t('asha.village', {}, lang)}</div>
            <div style={{ fontFamily: "'Baloo 2'", fontSize: 24, fontWeight: 700, lineHeight: 1.1, color: colors.navy }}>{t('asha.name', {}, lang)}</div>
          </div>
          <img src="/assets/logo.png" alt="Janani" style={{ height: 42, width: 'auto' }} />
        </div>

        {/* Stats */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8 }}>
          {[
            { n: mothers.length, label: t('asha.stat.total', {}, lang), bg: colors.navy, fg: '#fff' },
            { n: urgent, label: t('asha.stat.urgent', {}, lang), bg: colors.redBorder, fg: colors.redText },
            { n: plansDone, label: t('asha.stat.plans', {}, lang), bg: colors.greenLight, fg: colors.green },
          ].map((s, i) => (
            <div key={i} style={{ background: s.bg, borderRadius: 16, padding: 12, color: s.fg }}>
              <div style={{ fontFamily: "'Baloo 2'", fontSize: 26, lineHeight: 1, fontWeight: 700 }}>{s.n}</div>
              <div style={{ fontFamily: 'Mukta', fontSize: 13, lineHeight: 1.3, marginTop: 4 }}>{s.label}</div>
            </div>
          ))}
        </div>

        <div style={{ fontFamily: 'Mukta', fontSize: 13, fontWeight: 600, color: colors.textMuted, letterSpacing: '0.04em' }}>{t('asha.section', {}, lang)}</div>

        {mothers.map((m) => <MotherCard key={m.id} m={m} lang={lang} />)}

        <button onClick={() => { clearDeviceMother(); setMothers(allMothers()); }} style={{ height: 44, border: `1.5px solid ${colors.creamDeep}`, borderRadius: 22, background: 'transparent', fontFamily: 'Mukta', fontSize: 14, fontWeight: 600, color: colors.text, cursor: 'pointer' }}>
          {t('asha.reset', {}, lang)}
        </button>
      </div>
    </div>
  );
}
