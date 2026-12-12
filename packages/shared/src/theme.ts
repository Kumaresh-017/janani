/**
 * Design tokens from assets/README.md (Janani style guide), as React Native values.
 * Plain objects only, so the API (live-location page) can use the same colours.
 */
export const colors = {
  navy: '#0C2D55',
  navyDark: '#071B35',
  saffron: '#F08A1C',
  // Brand orange used for text/icons on cream/white. Darkened #C65F00 -> #A24D00
  // so it reaches WCAG AA 4.5:1 on cream (#FFF7EE) and white (~5.6-5.8:1).
  saffronDeep: '#A24D00',
  amberText: '#9A4A00',
  amberTextDeep: '#6B3A00',
  green: '#237A23',
  // Selected-state ring (distinct from active-speech highlight below).
  greenRing: '#2E8B2E',
  greenLight: '#E3F3DF',
  greenText: '#1E6B1E',
  // Clear red kept for OUTLINE/border use only (do not put white text on it).
  red: '#D93B30',
  redText: '#B3261E',
  // Solid fill for call/danger-filled buttons; white text on this passes AA (~6.5:1).
  redFilled: '#B3261E',
  redDeep: '#7A1A14',
  redLight: '#FDE4E1',
  redLighter: '#FFF1EE',
  // Active-speech highlight tokens (distinct from greenRing selected state): saffron + amberLight.
  amberLight: '#FFF0E0',
  amberBorder: '#F6C48E',
  cream: '#FFF7EE',
  ashaBg: '#F6F3EE',
  peach: '#FBEADB',
  sand: '#F0E3D3',
  sandDeep: '#EADCCB',
  text: '#3D4650',
  textMuted: '#5E6B7A',
  // Darkened from #8A929B (3.16:1) -> #525E6B so faint text passes AA 4.5:1 on white.
  textFaint: '#525E6B',
  thinkBlue: '#4C60D9',
  white: '#FFFFFF',
  // Disabled button: mid-grey text on light-grey fill (~3.8:1), legible without opacity dimming.
  disabledBg: '#E2E5E9',
  disabledText: '#6B7280',
} as const;

/**
 * Disabled control style. Use instead of opacity:0.45 (which drops text below AA).
 * Text stays legible against the fill (~3.8:1, meets the ~3:1 disabled minimum).
 */
export const disabled = { backgroundColor: colors.disabledBg, color: colors.disabledText } as const;

export const radius = { sm: 10, pill: 14, tile: 18, card: 22, xl: 28, full: 9999 } as const;

/** 4-point grid */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;

// Explicit lineHeight (~1.5x fontSize) on every token so Indic matras are not clipped.
// fontWeight capped at '700' (no '800'/'900' faux-bold).
export const typography = {
  h1: { fontSize: 26, lineHeight: 39, fontWeight: '700' },
  h2: { fontSize: 24, lineHeight: 36, fontWeight: '700' },
  caption: { fontSize: 19, lineHeight: 29, fontWeight: '600' },
  button: { fontSize: 17, lineHeight: 26, fontWeight: '700' },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
  meta: { fontSize: 14, lineHeight: 21, fontWeight: '400' },
  min: { fontSize: 11, lineHeight: 17, fontWeight: '400' },
} as const;

/** Minimum touch target 56 (design rule), mic 84, SOS 66 */
export const touch = { min: 56, mic: 84, sos: 66 } as const;

/** CSS shadows from the style guide converted to RN (iOS shadow* + Android elevation). */
export const shadow = {
  card: { shadowColor: colors.navy, shadowOpacity: 0.07, shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 3 },
  primary: { shadowColor: colors.green, shadowOpacity: 0.28, shadowRadius: 9, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  sos: { shadowColor: colors.red, shadowOpacity: 0.45, shadowRadius: 11, shadowOffset: { width: 0, height: 8 }, elevation: 8 },
} as const;

/** Bundled font family per supported script (Latin, Devanagari, Tamil, Kannada). */
export const fontFor = {
  Latn: 'Mukta',
  Deva: 'Mukta',
  Taml: 'NotoSansTamil',
  Knda: 'NotoSansKannada',
} as const;
export const headingFont = 'Baloo2';
