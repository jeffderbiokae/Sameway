import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fontSizes, spacing, touchTarget } from '@/theme';

// A row of buttons where one (or several) can be picked, such as the days
// of the week or the number of seats.

export type ChipOption<T> = { value: T; label: string; accessibilityLabel?: string };

type ChipsProps<T> = {
  label: string;
  options: readonly ChipOption<T>[];
  selected: readonly T[];
  onToggle: (value: T) => void;
  /** Radio buttons (pick one) or checkboxes (pick several). */
  multiple?: boolean;
};

export function Chips<T extends string | number>({
  label,
  options,
  selected,
  onToggle,
  multiple = false,
}: ChipsProps<T>) {
  return (
    <View
      style={styles.group}
      accessibilityLabel={label}
      accessibilityRole={multiple ? undefined : 'radiogroup'}
    >
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        {options.map((option) => {
          const on = selected.includes(option.value);
          return (
            <Pressable
              key={String(option.value)}
              accessibilityRole={multiple ? 'checkbox' : 'radio'}
              accessibilityLabel={option.accessibilityLabel ?? option.label}
              accessibilityState={multiple ? { checked: on } : { selected: on }}
              onPress={() => onToggle(option.value)}
              style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && styles.pressed]}
            >
              <Text style={[styles.chipLabel, on && styles.chipLabelOn]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.small },
  label: { fontSize: fontSizes.body, fontWeight: 'bold', color: colors.text },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.small },
  chip: {
    minHeight: touchTarget,
    minWidth: touchTarget,
    paddingHorizontal: spacing.medium,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipLabel: { fontSize: fontSizes.body, color: colors.text },
  chipLabelOn: { color: colors.primaryText, fontWeight: 'bold' },
  pressed: { opacity: 0.7 },
});
