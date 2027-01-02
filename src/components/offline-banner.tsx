import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useOnline } from '@/lib/network';
import { useOutbox } from '@/lib/outbox';
import { colors, fontSizes, spacing } from '@/theme';

// A strip at the top of every screen while there is no connection, or while
// bookings wait to be sent.
export function OfflineBanner() {
  const online = useOnline();
  const { pending } = useOutbox();
  const insets = useSafeAreaInsets();
  if (online && pending.length === 0) return null;
  const text = !online
    ? pending.length
      ? `No connection. ${pending.length} waiting to send.`
      : 'No connection. Showing saved information.'
    : `Sending ${pending.length} waiting ${pending.length === 1 ? 'change' : 'changes'}...`;
  return (
    <View
      style={[styles.banner, { paddingTop: insets.top + spacing.small }]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
    >
      <Text style={styles.text}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: colors.text,
    paddingHorizontal: spacing.medium,
    paddingBottom: spacing.small,
  },
  text: { color: colors.background, fontSize: fontSizes.body, fontWeight: 'bold' },
});
