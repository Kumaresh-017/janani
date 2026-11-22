import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fontSize, MIN_TOUCH_TARGET, spacing } from '@/theme';

type BigButtonProps = {
  label: string;
  hint: string;
  color: string;
  pressedColor: string;
  size: number;
  onPress: () => void;
};

/** A large round button with a spoken-friendly label and accessibility hint. */
export function BigButton({ label, hint, color, pressedColor, size, onPress }: BigButtonProps) {
  return (
    <View style={styles.wrapper}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={hint}
        onPress={onPress}
        style={({ pressed }) => [
          styles.button,
          {
            width: Math.max(size, MIN_TOUCH_TARGET),
            height: Math.max(size, MIN_TOUCH_TARGET),
            borderRadius: size / 2,
            backgroundColor: pressed ? pressedColor : color,
          },
        ]}>
        <Text style={styles.label}>{label}</Text>
      </Pressable>
      <Text style={styles.hint}>{hint}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  label: {
    color: colors.onAccent,
    fontSize: fontSize.button,
    fontWeight: '700',
  },
  hint: {
    color: colors.textMuted,
    fontSize: fontSize.body,
    textAlign: 'center',
  },
});
