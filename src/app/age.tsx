import { useState } from 'react';

import { PrimaryButton, TextButton } from '@/components/buttons';
import { Body, ErrorText, Heading, Muted } from '@/components/form-text';
import { Screen } from '@/components/screen';
import { useAuth, type AgeGroup } from '@/lib/auth';
import { dataErrorMessage } from '@/lib/errors';

// Asked once, after the name. Riders under 18 need a parent to approve them.
export default function AgeScreen() {
  const { saveAgeGroup, signOut } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<AgeGroup | null>(null);

  async function choose(group: AgeGroup) {
    setError(null);
    setBusy(group);
    try {
      await saveAgeGroup(group);
      // The root layout now shows the home screen.
    } catch (e) {
      setError(dataErrorMessage(e));
      setBusy(null);
    }
  }

  return (
    <Screen>
      <Heading>Are you 18 or older?</Heading>
      <Body>
        SameWay asks once. Riders under 18 need a parent or guardian to approve them before they can
        book, and the parent gets an SMS for each booking.
      </Body>
      <Muted>Please answer truthfully. Only the SameWay team can change this later.</Muted>
      <ErrorText>{error}</ErrorText>
      <PrimaryButton
        label="Yes, I am 18 or older"
        onPress={() => choose('adult')}
        busy={busy === 'adult'}
        disabled={busy !== null}
      />
      <PrimaryButton
        label="No, I am under 18"
        onPress={() => choose('minor')}
        busy={busy === 'minor'}
        disabled={busy !== null}
      />
      <TextButton label="Sign out" onPress={signOut} disabled={busy !== null} />
    </Screen>
  );
}
