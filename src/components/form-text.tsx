import { StyleSheet, Text } from 'react-native';

import { colors, fontSizes } from '@/theme';

export function Heading({ children }: { children: string }) {
  return (
    <Text style={styles.heading} accessibilityRole="header">
      {children}
    </Text>
  );
}

export function Subheading({ children }: { children: string }) {
  return (
    <Text style={styles.subheading} accessibilityRole="header">
      {children}
    </Text>
  );
}

export function Muted({ children }: { children: string }) {
  return <Text style={styles.muted}>{children}</Text>;
}

export function Body({ children }: { children: string }) {
  return <Text style={styles.body}>{children}</Text>;
}

/** An error line that screen readers announce as soon as it appears. */
export function ErrorText({ children }: { children: string | null }) {
  if (!children) return null;
  return (
    <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
      {children}
    </Text>
  );
}

export const inputStyle = {
  minHeight: 56,
  borderWidth: 2,
  borderColor: colors.border,
  borderRadius: 8,
  paddingHorizontal: 12,
  fontSize: fontSizes.large,
  color: colors.text,
} as const;

const styles = StyleSheet.create({
  heading: { fontSize: fontSizes.heading, fontWeight: 'bold', color: colors.text },
  subheading: { fontSize: fontSizes.large, fontWeight: 'bold', color: colors.text },
  body: { fontSize: fontSizes.body, color: colors.text },
  muted: { fontSize: fontSizes.body, color: colors.mutedText },
  error: { fontSize: fontSizes.body, color: colors.error, fontWeight: 'bold' },
});
