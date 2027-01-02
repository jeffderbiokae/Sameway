import { router } from 'expo-router';
import { useState } from 'react';

import { PrimaryButton, TextButton } from '@/components/buttons';
import { Body, Heading } from '@/components/form-text';
import { Screen } from '@/components/screen';
import { useAuth } from '@/lib/auth';
import { formatGhanaPhone } from '@/lib/phone';

// The signed-in home screen.
export default function HomeScreen() {
  const { session, displayName, ageGroup, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const phone = session?.user.phone ? formatGhanaPhone(session.user.phone) : '';

  async function handleSignOut() {
    setBusy(true);
    await signOut();
  }

  return (
    <Screen>
      <Heading>{displayName ? `Hello, ${displayName}` : 'Hello'}</Heading>
      {phone ? <Body>{`Signed in with ${phone}.`}</Body> : null}
      <PrimaryButton label="Find a ride" onPress={() => router.push('/find')} />
      <PrimaryButton label="My trips" onPress={() => router.push('/trips')} />
      {ageGroup === 'minor' ? (
        <TextButton label="Parent approval" onPress={() => router.push('/guardian')} />
      ) : (
        <TextButton label="Drive with SameWay" onPress={() => router.push('/drive')} />
      )}
      <TextButton label="Safety and emergency numbers" onPress={() => router.push('/safety')} />
      <TextButton label="Help" onPress={() => router.push('/help')} />
      <TextButton label="Account and privacy" onPress={() => router.push('/account')} />
      <TextButton label="Sign out" onPress={handleSignOut} disabled={busy} />
    </Screen>
  );
}
