import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { OfflineBanner } from '@/components/offline-banner';
import { AuthProvider, useAuth } from '@/lib/auth';
import { OutboxProvider } from '@/lib/outbox';
import { runOutboxAction } from '@/lib/outbox-runner';
import { colors } from '@/theme';

// The root layout wraps every screen in the app.
// A Stack means screens slide on top of each other, with a back button.
export default function RootLayout() {
  return (
    <AuthProvider>
      <RootNavigator />
      <StatusBar style="dark" />
    </AuthProvider>
  );
}

// Which screens someone can open depends on whether they are signed in.
// When that changes, Expo Router moves them to the first screen they may see.
function RootNavigator() {
  const { isLoading, session, displayName, ageGroup } = useAuth();

  if (isLoading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={colors.primary} accessibilityLabel="Loading" />
      </View>
    );
  }

  const signedIn = session !== null;
  // Only ask for a name when we know it is empty. If it could not be loaded
  // (no connection), go to the home screen instead.
  const needsName = signedIn && displayName === '';
  // Then the age question, once. Skipped if it could not be loaded.
  const needsAge = signedIn && !needsName && ageGroup === null;
  const inApp = signedIn && !needsName && !needsAge;

  return (
    <OutboxProvider userId={session?.user.id ?? null} run={runOutboxAction}>
      <OfflineBanner />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="index" />
          <Stack.Screen name="phone" />
          <Stack.Screen name="code" />
        </Stack.Protected>
        <Stack.Protected guard={needsName}>
          <Stack.Screen name="name" />
        </Stack.Protected>
        <Stack.Protected guard={needsAge}>
          <Stack.Screen name="age" />
        </Stack.Protected>
        <Stack.Protected guard={inApp}>
          <Stack.Screen name="home" />
          <Stack.Screen name="find" options={{ headerShown: true, title: 'Find a ride' }} />
          <Stack.Screen name="ride" options={{ headerShown: true, title: 'Ride' }} />
          <Stack.Screen name="plan" options={{ headerShown: true, title: 'Regular ride' }} />
          <Stack.Screen name="trips" options={{ headerShown: true, title: 'My trips' }} />
          <Stack.Screen name="drive" options={{ headerShown: true, title: 'Drive' }} />
          <Stack.Screen name="add-car" options={{ headerShown: true, title: 'Add a car' }} />
          <Stack.Screen name="post-ride" options={{ headerShown: true, title: 'Post a ride' }} />
          <Stack.Screen name="guardian" options={{ headerShown: true, title: 'Parent approval' }} />
          <Stack.Screen name="safety" options={{ headerShown: true, title: 'Safety' }} />
          <Stack.Screen name="account" options={{ headerShown: true, title: 'Your account' }} />
          <Stack.Screen name="trip" options={{ headerShown: true, title: 'On the way' }} />
          <Stack.Screen name="help" options={{ headerShown: true, title: 'Help' }} />
        </Stack.Protected>
      </Stack>
    </OutboxProvider>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
});
