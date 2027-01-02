import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking } from 'react-native';

import { Card } from '@/components/card';
import { PrimaryButton, TextButton } from '@/components/buttons';
import { Field } from '@/components/field';
import { Body, ErrorText, Heading, Muted, Subheading } from '@/components/form-text';
import { Screen } from '@/components/screen';
import { dataErrorMessage } from '@/lib/errors';
import { EMERGENCY_NUMBERS, sendReport } from '@/lib/safety';

// Emergency numbers, simple safety rules, and a way to tell the SameWay
// team about a problem. Opened from the home screen or from a ride.
export default function SafetyScreen() {
  const { rideId } = useLocalSearchParams<{ rideId?: string }>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleSend() {
    if (message.trim().length < 5) {
      setError('Tell us what happened, in a few words.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await sendReport(message, rideId ?? null);
      setSent(true);
      setMessage('');
    } catch (e) {
      setError(dataErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Heading>Safety</Heading>
      <Subheading>In an emergency</Subheading>
      {EMERGENCY_NUMBERS.map((n) => (
        <TextButton
          key={n.number}
          label={`Call ${n.number}: ${n.label}`}
          onPress={() => Linking.openURL(`tel:${n.number}`)}
        />
      ))}
      <Subheading>Before every trip</Subheading>
      <Card>
        <Body>Check the car colour, make and plate match what the app shows.</Body>
        <Body>Tell family or a friend about your trip. Use Share trip details on the ride.</Body>
        <Body>Sit in the back if you do not know the driver.</Body>
        <Body>Agree the price before you get in. Pay only what the app shows.</Body>
      </Card>
      <Subheading>{rideId ? 'Report a problem with this ride' : 'Report a problem'}</Subheading>
      <Muted>
        Only the SameWay team reads this. The driver or rider is not told who reported them.
      </Muted>
      {sent ? <Body>Thank you. The SameWay team will look at it.</Body> : null}
      <Field
        label="What happened?"
        value={message}
        onChangeText={(t) => {
          setMessage(t);
          setSent(false);
        }}
        multiline
        maxLength={1000}
        placeholder="For example: the driver was 30 minutes late and rude."
      />
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label="Send report" onPress={handleSend} busy={busy} />
    </Screen>
  );
}
