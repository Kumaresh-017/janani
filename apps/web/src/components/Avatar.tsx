import { base } from '../lib/base';

export type AvatarState = 'idle' | 'speaking' | 'listening' | 'thinking' | 'danger' | 'welcoming' | 'happy' | 'concerned' | 'celebrating' | 'empathetic';

const STATE_IMG: Record<AvatarState, string> = {
  idle: 'idle.png', speaking: 'speaking.png', listening: 'listening.png',
  thinking: 'thinking.png', danger: 'emergency.png', welcoming: 'welcoming.png',
  happy: 'happy.png', concerned: 'concerned.png', celebrating: 'celebrating.png',
  empathetic: 'concerned.png',
};

const RING_COLOR: Record<AvatarState, string> = {
  idle: 'transparent', speaking: '#F08A1C', listening: '#237A23',
  thinking: '#0C2D55', danger: '#D93B30', welcoming: '#237A23',
  happy: '#237A23', concerned: '#F08A1C', celebrating: '#237A23',
  empathetic: '#F08A1C',
};

const ANIM: Record<AvatarState, string> = {
  idle: 'jnBreathe 4s ease-in-out infinite',
  speaking: 'jnTalk 0.6s ease-in-out infinite',
  listening: 'jnBreathe 2s ease-in-out infinite',
  thinking: 'jnBreathe 3s ease-in-out infinite',
  danger: 'none', welcoming: 'jnBreathe 4s ease-in-out infinite',
  happy: 'jnBreathe 3s ease-in-out infinite', concerned: 'jnBreathe 4s ease-in-out infinite',
  celebrating: 'jnTalk 0.8s ease-in-out infinite', empathetic: 'jnBreathe 4s ease-in-out infinite',
};

export function Avatar({ state = 'idle', size = 120 }: { state?: AvatarState; size?: number }) {
  const ring = RING_COLOR[state];
  const pulse = state === 'speaking' || state === 'listening' || state === 'danger';
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      {pulse && (
        <div style={{ position: 'absolute', inset: -10, borderRadius: '50%', border: `3px solid ${ring}`, animation: 'jnPulse 1.4s ease-out infinite', pointerEvents: 'none' }} />
      )}
      <div style={{ width: size, height: size, borderRadius: '50%', overflow: 'hidden', background: '#FBEADB', border: '3px solid #fff', boxShadow: `0 0 0 2.5px ${ring}, 0 4px 12px rgba(12,45,85,0.12)`, animation: ANIM[state] }}>
        <img src={base(`/assets/avatar/${STATE_IMG[state]}`)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      </div>
    </div>
  );
}
