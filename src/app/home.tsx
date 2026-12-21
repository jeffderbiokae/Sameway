import { useState } from 'react';

import { PrimaryButton } from '@/components/buttons';
import { Body, Heading } from '@/components/form-text';
import { Screen } from '@/components/screen';
import { useAuth } from '@/lib/auth';
import { formatGhanaPhone } from '@/lib/phone';

// The signed-in home screen. Stage 4 adds posting a ride, stage 5 finding one.
export default function HomeScreen() {
  const { session, displayName, signOut } = useAuth();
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
      <Body>Posting and finding rides come next.</Body>
      <PrimaryButton label="Sign out" onPress={handleSignOut} busy={busy} />
    </Screen>
  );
}
