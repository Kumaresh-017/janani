import { useNavigate, useLocation } from 'react-router-dom';
import { useApp } from '../AppContext';
import { t } from '../i18n';
import { colors } from '../theme';

export function NavBar() {
  const nav = useNavigate();
  const loc = useLocation();
  const { lang } = useApp();
  const items = [
    { key: 'home', label: t('home.nav.home', {}, lang), path: '/home', icon: '⌂' },
    { key: 'plan', label: t('home.nav.plan', {}, lang), path: '/plan', icon: '📋' },
    { key: 'asha', label: t('home.nav.asha', {}, lang), path: '/asha', icon: '👩‍⚕️' },
  ];
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 72, background: '#fff', borderTop: `1px solid ${colors.creamBorder}`, display: 'flex', justifyContent: 'space-around', alignItems: 'flex-start', paddingTop: 10, zIndex: 10 }}>
      {items.map((item) => {
        const active = loc.pathname === item.path;
        return (
          <button key={item.key} onClick={() => nav(item.path)} style={{ border: 'none', background: 'none', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
            <span style={{ width: 28, height: 5, borderRadius: 3, background: active ? colors.navy : 'transparent', transition: 'background 0.2s' }} />
            <span style={{ fontSize: 18 }}>{item.icon}</span>
            <span style={{ fontSize: 11, fontWeight: active ? 700 : 500, color: active ? colors.navy : colors.textMuted, fontFamily: 'Mukta' }}>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
