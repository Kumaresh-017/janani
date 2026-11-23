export const colors = {
  background: '#FFF6EC',
  surface: '#FFE8D1',
  text: '#3B2416',
  textMuted: '#7A5A45',
  talk: '#E07A2E',
  talkPressed: '#C4641C',
  sos: '#C62828',
  sosPressed: '#A11F1F',
  onAccent: '#FFFFFF',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

/** Smallest allowed touch target (dp). */
export const MIN_TOUCH_TARGET = 64;

export const fontSize = {
  body: 18,
  label: 22,
  title: 28,
  button: 32,
} as const;
