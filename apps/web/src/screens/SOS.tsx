import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../AppContext';
import { Avatar } from '../components/Avatar';
import { t } from '../i18n';
import { colors } from '../theme';
import { loadDeviceMother, raiseSos, saveDeviceMother, type MotherRecord } from '../lib/mothers';
import { ambulanceNumber } from '../safety/ambulance';
import { cancelSpeech, speakAll } from '../voice/tts';

export function SOS() {
  const nav = useNavigate();
  const { lang } = useApp();
  const [sent, setSent] = useState(false);
  const [mother, setMother] = useState<MotherRecord | null>(() => loadDeviceMother());
  const ambulance = ambulanceNumber();

  // Read the screen aloud: she may not be able to read it, least of all in an emergency.
  useEffect(() => {
    void speakAll(sent ? ['sos.sent.title', 'sos.sent.sub'] : ['sos.title', 'sos.sub'], lang);
    return () => cancelSpeech();
  }, [sent, lang]);

  function sendSos() {
    const m = loadDeviceMother();
    if (m) setMother(raiseSos(m));
    setSent(true);
    // Location is only claimed on screen once the browser has really given it.
    navigator.geolocation?.getCurrentPosition(
      ({ coords }) => {
        const latest = loadDeviceMother();
        if (!latest) return;
        const withLoc = { ...latest, location: { lat: coords.latitude, lon: coords.longitude } };
        saveDeviceMother(withLoc);
        setMother(withLoc);
      },
      () => {},
      { timeout: 8000 },
    );
  }

  // Only what this prototype really does. No "ambulance dispatched", no made-up names.
  const steps: { label: string; sub: string; mark: string; bg: string; href?: string }[] = [
    { label: t('sos.step1', {}, lang), sub: t('sos.step1.sub', { asha: t('asha.name', {}, lang) }, lang), mark: '📱', bg: colors.greenLight },
    mother?.companionName
      ? { label: t('sos.step2', {}, lang), sub: mother.companionPhone ? `${mother.companionName} · ${mother.companionPhone}` : mother.companionName, mark: '👨‍👩‍👦', bg: colors.greenLight, href: mother.companionPhone ? `tel:${mother.companionPhone}` : undefined }
      : { label: t('sos.step2', {}, lang), sub: t('sos.step2.none', {}, lang), mark: '👨‍👩‍👦', bg: colors.greenLight },
    ...(mother?.location ? [{ label: t('sos.step3', {}, lang), sub: t('sos.step3.sub', {}, lang), mark: '📍', bg: '#E8F4FD' }] : []),
    { label: t('sos.step4', {}, lang), sub: t('sos.step4.sub', {}, lang), mark: '🚑', bg: colors.redBorder, href: `tel:${ambulance}` },
  ];

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '8px 22px 26px', textAlign: 'center', background: 'linear-gradient(#FFF1EE,#FFF7EE)', animation: 'jnIn 0.3s ease both' }}>
      <div style={{ width: '100%', display: 'flex' }}>
        <button onClick={() => nav('/home')} style={{ width: 40, height: 40, borderRadius: '50%', border: 'none', background: '#fff', cursor: 'pointer', fontSize: 20, color: colors.navy, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>‹</button>
      </div>

      {!sent ? (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
          <div style={{ marginTop: 14 }}><Avatar state="concerned" size={120} /></div>
          <div style={{ marginTop: 22, fontFamily: "'Baloo 2'", fontSize: 26, fontWeight: 700, lineHeight: 1.25, color: colors.redDark }}>{t('sos.title', {}, lang)}</div>
          <div style={{ fontFamily: 'Mukta', fontSize: 15, color: colors.textMuted }}>{t('sos.sub', {}, lang)}</div>
          <div style={{ marginTop: 10, fontFamily: 'Mukta', fontSize: 14, lineHeight: 1.5, color: colors.text }}>{t('sos.say', {}, lang)}</div>
          <div style={{ marginTop: 'auto', width: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button onClick={sendSos} style={{ height: 64, border: 'none', borderRadius: 32, background: colors.red, color: '#fff', fontFamily: 'Mukta', fontSize: 19, fontWeight: 700, cursor: 'pointer', boxShadow: '0 10px 24px rgba(217,59,48,0.4)' }}>{t('sos.confirm', {}, lang)}</button>
            <a href={`tel:${ambulance}`} style={{ height: 56, borderRadius: 28, border: `2px solid ${colors.red}`, background: '#fff', color: colors.redText, fontFamily: 'Mukta', fontSize: 17, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' }}>📞 {t('sos.call108', {}, lang)}</a>
            <button onClick={() => nav('/home')} style={{ height: 48, border: 'none', background: 'none', color: colors.text, fontFamily: 'Mukta', fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>{t('sos.cancel', {}, lang)}</button>
          </div>
        </div>
      ) : (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%', gap: 0 }}>
          <div style={{ marginTop: 6 }}><Avatar state="empathetic" size={110} /></div>
          <div style={{ marginTop: 16, fontFamily: "'Baloo 2'", fontSize: 23, fontWeight: 700, lineHeight: 1.25, color: colors.navy }}>{t('sos.sent.title', {}, lang)}</div>
          <div style={{ fontFamily: 'Mukta', fontSize: 14, color: colors.textMuted }}>{t('sos.sent.sub', {}, lang)}</div>
          <a href={`tel:${ambulance}`} style={{ marginTop: 14, width: '100%', height: 64, borderRadius: 32, background: colors.red, color: '#fff', fontFamily: 'Mukta', fontSize: 19, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', boxShadow: '0 10px 24px rgba(217,59,48,0.4)', flexShrink: 0 }}>📞 {t('sos.call108', {}, lang)}</a>
          <div style={{ marginTop: 12, width: '100%', display: 'flex', flexDirection: 'column', gap: 8, textAlign: 'left', overflowY: 'auto' }}>
            {steps.map((s, i) => (
              <a key={i} href={s.href} style={{ textDecoration: 'none', color: 'inherit', display: 'flex', gap: 12, alignItems: 'center', background: '#fff', borderRadius: 16, padding: '11px 14px', animation: `jnRise 0.35s ease both`, animationDelay: `${i * 0.1}s` }}>
                <span style={{ width: 32, height: 32, borderRadius: '50%', background: s.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, flexShrink: 0 }}>{s.mark}</span>
                <div>
                  <div style={{ fontFamily: 'Mukta', fontSize: 14, fontWeight: 600, color: colors.navy }}>{s.label}</div>
                  <div style={{ fontFamily: 'Mukta', fontSize: 12, color: colors.textMuted }}>{s.sub}</div>
                </div>
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
