import { Text, type StyleProp, type TextStyle } from 'react-native';

/**
 * Flaticon UIcons Regular Rounded (fi-rr-*) glyph map, matching assets/README.md
 * and assets/Janani Style Guide.dc.html. Rendered offline via bundled uicons-regular-rounded.ttf.
 */
export const FLATICON_GLYPHS = {
  home: '\uf7b8',
  users: '\ufea6',
  user: '\ufea0',
  bell: '\uf239',
  'phone-call': '\ufa61',
  ambulance: '\uf13f',
  'angle-left': '\uf151',
  plus: '\ufaac',
  check: '\uf3c8',
  'check-circle': '\uf3c4',
  search: '\ufbba',
  comment: '\uf4b8',
  comments: '\uf4bc',
  play: '\ufa9e',
  pause: '\ufa0c',
  'sign-out-alt': '\ufc0c',
  globe: '\uf705',
  exclamation: '\uf5eb',
  flag: '\uf695',
  wallet: '\ufedc',
  hospital: '\uf7c5',
  heart: '\uf7a0',
  'clipboard-list': '\uf43b',
  'time-quarter-past': '\ufdab',
  'cross-small': '\uf4f6',
  microphone: '\uf944',
  volume: '\ufed0',
  calendar: '\uf339',
  stethoscope: '\ufcf4',
  'shield-check': '\ufbdb',
  marker: '\uf8fd',
} as const;

export type FlaticonName = keyof typeof FLATICON_GLYPHS;

export function FlaticonIcon({
  name,
  size = 18,
  color,
  style,
}: {
  name: FlaticonName;
  size?: number;
  color: string;
  style?: StyleProp<TextStyle>;
}) {
  return (
    <Text
      accessible={false}
      style={[
        {
          fontFamily: 'FlaticonRR',
          fontSize: size,
          lineHeight: Math.round(size * 1.15),
          color,
        },
        style,
      ]}
    >
      {FLATICON_GLYPHS[name]}
    </Text>
  );
}
