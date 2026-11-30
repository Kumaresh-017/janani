import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../AppContext';
import { t } from '../i18n';
import { base } from '../lib/base';
import { colors } from '../theme';

function WaveBar({ delay }: { delay: number }) {
  return <span style={{ display: 'inline-block', width: 4, height: 20, borderRadius: 2, background: colors.green, margin: '0 2px', animation: `jnWave 1s ease-in-out infinite`, animationDelay: `${delay}s` }} />;
}

export function Splash() {
  const nav = useNavigate();
  const { lang } = useApp();

  useEffect(() => {
    const t = setTimeout(() => nav('/language'), 3000);
    return () => clearTimeout(t);
  }, [nav]);

  return (
    <div onClick={() => nav('/language')} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '20px 32px 40px', cursor: 'pointer', background: 'radial-gradient(circle at 15% 10%,#FFE6D2 0,transparent 45%),radial-gradient(circle at 90% 70%,#E3F3DF 0,transparent 45%),#FFF7EE', animation: 'jnIn 0.4s ease both' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 16px', borderRadius: 20, background: '#F6ECE0', fontFamily: 'Mukta', fontSize: 12, fontWeight: 600, letterSpacing: '0.08em', color: colors.text }}>
        <span style={{ width: 7, height: 7, borderRadius: '50%', background: colors.green }} />
        {t('app.sub', {}, lang)}
      </div>

      <div style={{ marginTop: 70, width: 250, height: 250, borderRadius: '50%', background: '#fff', boxShadow: '0 20px 50px rgba(12,45,85,0.12),inset 0 0 0 14px #F7F1EA', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <img src={base('/assets/logo.png')} alt="Janani" style={{ width: 128, height: 'auto' }} />
      </div>

      <div style={{ marginTop: 36, display: 'flex', alignItems: 'center' }}>
        {[0, 0.1, 0.2, 0.3, 0.4, 0.3, 0.2, 0.1, 0].map((d, i) => <WaveBar key={i} delay={d} />)}
      </div>

      <div style={{ marginTop: 28, textAlign: 'center', fontFamily: "'Baloo 2'", fontSize: 22, fontWeight: 600, lineHeight: 1.35, color: colors.navy, maxWidth: 280 }}>
        {t('app.tagline', {}, lang)}
      </div>

      <div style={{ marginTop: 'auto', fontFamily: 'Mukta', fontSize: 13, fontWeight: 500, color: colors.textFaint }}>
        {t('splash.tap', {}, lang)}
      </div>
    </div>
  );
}
