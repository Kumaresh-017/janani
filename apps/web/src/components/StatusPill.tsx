export function StatusPill({ label, color, bg, dot }: { label: string; color: string; bg: string; dot: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 12, background: bg, fontFamily: 'Mukta', fontSize: 12, fontWeight: 600, color }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: dot, flexShrink: 0 }} />
      {label}
    </span>
  );
}
