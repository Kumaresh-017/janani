import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../AppContext';
import { Avatar } from '../components/Avatar';
import { t } from '../i18n';

export function PhoneCall() {
  const nav = useNavigate();
  const { lang } = useApp();
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const iv = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(iv);
  }, []);

  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');

  const delays = [0, 0.15, 0.3, 0.45, 0.3, 0.15, 0];

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '40px 30px 50px', background: 'linear-gradient(#0C2D55,#071B35)', color: '#fff', animation: 'jnIn 0.3s ease both' }}>
      <div style={{ fontFamily: 'Mukta', fontSize: 14, color: '#9FB1C8' }}>{t('call.calling', {}, lang)}</div>
      <div style={{ fontFamily: "'Baloo 2'", fontSize: 30, fontWeight: 700, marginTop: 2 }}>{t('call.name', {}, lang)}</div>
      <div style={{ fontFamily: 'Mukta', fontSize: 16, color: '#9FB1C8' }}>{mm}:{ss}</div>

      <div style={{ marginTop: 40 }}>
        <Avatar state="speaking" size={160} />
      </div>

      <div style={{ marginTop: 34, height: 40, display: 'flex', alignItems: 'center' }}>
        {delays.map((d, i) => (
          <span key={i} style={{ display: 'inline-block', width: 4, height: 24, borderRadius: 2, background: '#fff', margin: '0 3px', animation: `jnWave 0.8s ease-in-out infinite`, animationDelay: `${d}s` }} />
        ))}
      </div>

      <div style={{ marginTop: 'auto', width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        {[
          { label: t('call.mute', {}, lang), icon: '🔇' },
          { label: t('call.end', {}, lang), icon: '📵', red: true, action: () => nav('/talk') },
          { label: t('call.speaker', {}, lang), icon: '🔊' },
        ].map((btn) => (
          <button key={btn.label} onClick={btn.action} style={{ border: 'none', background: 'none', cursor: btn.action ? 'pointer' : 'default', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, color: '#C9D3E0', fontFamily: 'Mukta', fontSize: 13, fontWeight: 500 }}>
            <span style={{ width: 68, height: 68, borderRadius: '50%', background: btn.red ? '#D93B30' : 'rgba(255,255,255,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28 }}>{btn.icon}</span>
            {btn.label}
          </button>
        ))}
      </div>

      <div style={{ marginTop: 22, fontFamily: 'Mukta', fontSize: 12, lineHeight: 1.4, color: '#7F93AD', textAlign: 'center' }}>
        Same conversation on any basic phone
      </div>
    </div>
  );
}
