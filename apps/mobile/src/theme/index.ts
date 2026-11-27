/**
 * Matrivani design tokens — inspired by Indian maternal & infant care:
 * saffron warmth, sindoor red for SOS, marigold gold, lotus pink accents,
 * and a fresh mint for positive states.
 */

export const colors = {
  // Backgrounds
  background: '#FFF8F0', // warm ivory — like fresh cream
  surface: '#FFE8C8', // soft marigold tint
  surfaceAlt: '#FFF0E0', // lighter marigold for cards

  // Text
  text: '#3B1A08', // deep brown — like sandalwood
  textMuted: '#8B5E3C', // warm mid-brown

  // Talk / primary — saffron orange
  talk: '#E8700A',
  talkPressed: '#C45A00',
  talkLight: '#FFF3E0', // light saffron background

  // SOS — sindoor red
  sos: '#C62828',
  sosPressed: '#8B0000',
  sosLight: '#FFEBEE',

  // Greeting / agent — lotus pink
  agent: '#AD1457',
  agentLight: '#FCE4EC',

  // Success — fresh marigold green
  success: '#2E7D32',
  successLight: '#E8F5E9',

  // Accent — turmeric gold
  gold: '#F9A825',
  goldLight: '#FFFDE7',

  // On accent (white text on coloured backgrounds)
  onAccent: '#FFFFFF',

  // Borders
  border: '#D4956A', // warm terracotta border
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

/** Smallest allowed touch target (dp). Rural low-end Android, big fingers. */
export const MIN_TOUCH_TARGET = 64;

export const fontSize = {
  small: 14,
  body: 18,
  label: 22,
  title: 28,
  headline: 34,
  button: 32,
} as const;

export const radius = {
  sm: 8,
  md: 16,
  lg: 24,
  full: 9999,
} as const;
