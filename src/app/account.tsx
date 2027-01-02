import { router } from 'expo-router';
import { useState } from 'react';
import { Linking } from 'react-native';

import { Card } from '@/components/card';
import { PrimaryButton, TextButton } from '@/components/buttons';
import { Body, ErrorText, Heading, Muted, Subheading } from '@/components/form-text';
import { Screen } from '@/components/screen';
import { deleteMyAccount, RidesStillBookedError } from '@/lib/account';
import { useAuth } from '@/lib/auth';
import { isNetworkError } from '@/lib/errors';
import { PRIVACY_URL } from '@/lib/links';
import { formatGhanaPhone } from '@/lib/phone';

// Your account: the privacy policy, and deleting the account. Google Play
// asks that people can delete their account from inside the app.
export default function AccountScreen() {
  const { session, displayName, signOut } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ridesBooked, setRidesBooked] = useState(false);
  const phone = session?.user.phone ? formatGhanaPhone(session.user.phone) : '';

  async function handleDelete() {
    setError(null);
    setRidesBooked(false);
    setBusy(true);
    try {
      await deleteMyAccount();
      // The account is gone. Sign out on this phone too; the app then
      // shows the welcome screen.
      await signOut();
    } catch (e) {
      setBusy(false);
      if (e instanceof RidesStillBookedError) {
        setConfirming(false);
        setRidesBooked(true);
        setError(
          e.rides === 1
            ? 'You still drive riders on a coming ride or a regular ride. Cancel the ride or end the regular ride first, so they are told.'
            : `You still drive riders on ${e.rides} coming rides or regular rides. Cancel them or end them first, so the riders are told.`,
        );
      } else if (isNetworkError(e)) {
        setError('No connection. Check your mobile data or Wi-Fi and try again.');
      } else {
        setError('Your account could not be deleted. Please try again.');
      }
    }
  }

  return (
    <Screen>
      <Heading>Your account</Heading>
      {displayName ? <Body>{`Name: ${displayName}`}</Body> : null}
      {phone ? <Body>{`Phone: ${phone}`}</Body> : null}
      <TextButton label="Privacy policy" onPress={() => Linking.openURL(PRIVACY_URL)} />

      <Subheading>Delete my account</Subheading>
      <Card>
        <Body>
          This deletes your name, phone number, age, parent details, cars, rides, bookings and
          reports from SameWay. It cannot be undone.
        </Body>
        <Muted>
          If you drive a coming ride or a regular ride with riders, cancel or end it first. You can
          sign up again later with the same number.
        </Muted>
      </Card>
      <ErrorText>{error}</ErrorText>
      {confirming ? (
        <>
          <Body>Are you sure? Everything listed above is deleted at once.</Body>
          <PrimaryButton label="Yes, delete my account" onPress={handleDelete} busy={busy} />
          <TextButton
            label="No, keep my account"
            onPress={() => setConfirming(false)}
            disabled={busy}
          />
        </>
      ) : (
        <>
          <PrimaryButton label="Delete my account" onPress={() => setConfirming(true)} />
          {ridesBooked ? (
            <TextButton label="Go to my rides" onPress={() => router.push('/drive')} />
          ) : null}
        </>
      )}
    </Screen>
  );
}
