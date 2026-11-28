type MicState = 'idle' | 'listening' | 'speaking' | 'thinking';

export function MicButton({ state, onPress, size = 80 }: { state: MicState; onPress: () => void; size?: number }) {
  const bg = state === 'listening' ? '#1A6B1A' : '#237A23';
  const pulsing = state === 'listening';
  return (
    <button onClick={onPress} aria-label="Speak" style={{ position: 'relative', width: size, height: size, borderRadius: '50%', border: 'none', background: bg, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 10px 24px rgba(35,122,35,0.3)', transition: 'background 0.2s', flexShrink: 0 }}>
      {pulsing && <>
        <span style={{ position: 'absolute', inset: -8, borderRadius: '50%', border: '3px solid #237A23', animation: 'jnPulse 1.4s ease-out infinite' }} />
        <span style={{ position: 'absolute', inset: -16, borderRadius: '50%', border: '2px solid #237A23', animation: 'jnPulse 1.4s ease-out infinite 0.5s' }} />
      </>}
      {state === 'speaking' ? (
        <WaveBars />
      ) : (
        <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" style={{ position: 'relative' }}>
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
        </svg>
      )}
    </button>
  );
}

function WaveBars() {
  const delays = [0, 0.15, 0.3, 0.15, 0];
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 3, height: 24 }}>
      {delays.map((d, i) => (
        <span key={i} style={{ width: 4, height: 20, borderRadius: 2, background: '#fff', animation: `jnWave 0.8s ease-in-out infinite`, animationDelay: `${d}s` }} />
      ))}
    </div>
  );
}
