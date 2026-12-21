import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { colors, fontSizes, spacing, touchTarget } from '@/theme';

type ButtonProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Shows a spinner and blocks presses while a request runs. */
  busy?: boolean;
};

export function PrimaryButton({ label, onPress, disabled = false, busy = false }: ButtonProps) {
  const blocked = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: blocked, busy }}
      disabled={blocked}
      onPress={onPress}
      style={({ pressed }) => [
        styles.primary,
        blocked && styles.primaryDisabled,
        pressed && styles.pressed,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={colors.primaryText} />
      ) : (
        <Text style={styles.primaryLabel}>{label}</Text>
      )}
    </Pressable>
  );
}

export function TextButton({ label, onPress, disabled = false }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.text, pressed && styles.pressed]}
    >
      <Text style={[styles.textLabel, disabled && styles.textLabelDisabled]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  primary: {
    minHeight: touchTarget,
    borderRadius: 8,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.large,
  },
  primaryDisabled: { backgroundColor: colors.disabled },
  primaryLabel: { color: colors.primaryText, fontSize: fontSizes.large, fontWeight: 'bold' },
  text: { minHeight: touchTarget, alignItems: 'center', justifyContent: 'center' },
  textLabel: { color: colors.primary, fontSize: fontSizes.body, fontWeight: 'bold' },
  textLabelDisabled: { color: colors.mutedText, fontWeight: 'normal' },
  pressed: { opacity: 0.7 },
});
