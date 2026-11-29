import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useApp } from './AppContext';
import { t } from './i18n';
import { colors } from './theme';

const HIDE_ROLE_PILL = new Set(['/', '/language', '/meet', '/onboarding', '/call']);

const pillWrap: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 2,
  background: 'rgba(0,0,0,0.55)', borderRadius: 20, padding: '4px 6px',
  backdropFilter: 'blur(8px)',
};

const pillBtn = (active: boolean): React.CSSProperties => ({
  border: 'none', borderRadius: 16, padding: '5px 12px',
  background: active ? '#fff' : 'transparent',
  color: active ? colors.navy : 'rgba(255,255,255,0.75)',
  fontFamily: 'Mukta', fontSize: 12, fontWeight: 600,
  cursor: 'pointer', transition: 'all 0.2s',
  display: 'flex', alignItems: 'center', gap: 4,
});

function FloatingPills() {
  const { viewMode, setViewMode, lang } = useApp();
  const loc = useLocation();
  const nav = useNavigate();
  const isAsha = loc.pathname === '/asha';
  const showRole = !HIDE_ROLE_PILL.has(loc.pathname);

  return (
    <>
      {/* Mother / ASHA toggle — top left, only after onboarding */}
      {showRole && (
        <div style={{ position: 'fixed', top: 16, left: 16, zIndex: 100 }}>
          <div style={pillWrap}>
            {(['mother', 'asha'] as const).map((role) => {
              const active = role === 'asha' ? isAsha : !isAsha;
              return (
                <button key={role} onClick={() => nav(role === 'asha' ? '/asha' : '/home')} style={pillBtn(active)}>
                  {t(role === 'mother' ? 'role.mother' : 'role.asha', {}, lang)}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Mobile / Desktop toggle — top right */}
      <div style={{ position: 'fixed', top: 16, right: 16, zIndex: 100 }}>
        <div style={pillWrap}>
          {(['mobile', 'desktop'] as const).map((m) => (
            <button key={m} onClick={() => setViewMode(m)} style={pillBtn(viewMode === m)}>
              {t(m === 'mobile' ? 'view.mobile' : 'view.desktop', {}, lang)}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

export function App() {
  const { viewMode } = useApp();
  const mobile = viewMode === 'mobile';

  return (
    <div style={{ minHeight: '100vh', background: '#1C1F22', backgroundImage: 'radial-gradient(rgba(255,255,255,0.07) 1px,transparent 1px)', backgroundSize: '18px 18px', display: 'flex', alignItems: mobile ? 'center' : 'stretch', justifyContent: mobile ? 'center' : 'stretch', padding: mobile ? '40px 24px' : 0, position: 'relative' }}>

      <FloatingPills />

      {mobile ? (
        <div style={{ width: 390, height: 844, borderRadius: 52, border: '11px solid #0B0D0F', background: colors.bg, overflow: 'hidden', position: 'relative', display: 'flex', flexDirection: 'column', boxShadow: '0 30px 80px rgba(0,0,0,0.5)', flexShrink: 0 }}>
          {/* Status bar */}
          <div style={{ height: 46, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 28px', fontFamily: 'Mukta', fontSize: 15, fontWeight: 600, color: colors.navy, background: colors.bg, position: 'relative', zIndex: 5 }}>
            <span>9:41</span>
            <span style={{ width: 110, height: 30, borderRadius: 20, background: '#0B0D0F', position: 'absolute', left: '50%', top: 8, transform: 'translateX(-50%)' }} />
            <span style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
              <span style={{ width: 16, height: 9, borderRadius: 2, border: '1.5px solid currentColor', opacity: 0.8 }} />
            </span>
          </div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
            <Outlet />
          </div>
        </div>
      ) : (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: '100vh', background: colors.bg }}>
          <Outlet />
        </div>
      )}
    </div>
  );
}
