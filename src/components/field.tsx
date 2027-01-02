import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { inputStyle } from '@/components/form-text';
import { colors, fontSizes, spacing } from '@/theme';

// A labelled text box. The label is also what screen readers announce.
export function Field({
  label,
  hint,
  ...input
}: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={styles.group}>
      <Text style={styles.label}>{label}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.mutedText}
        style={inputStyle}
        {...input}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.small },
  label: { fontSize: fontSizes.body, fontWeight: 'bold', color: colors.text },
  hint: { fontSize: fontSizes.body, color: colors.mutedText },
});
