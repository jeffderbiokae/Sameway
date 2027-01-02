import { useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { PrimaryButton, TextButton } from '@/components/buttons';
import { Field } from '@/components/field';
import { Body, ErrorText, Heading, Muted } from '@/components/form-text';
import { Screen } from '@/components/screen';
import { dataErrorMessage } from '@/lib/errors';
import { toGhanaPhone } from '@/lib/phone';
import {
  getGuardianStatus,
  sendGuardianCode,
  SmsLimitError,
  verifyGuardianCode,
} from '@/lib/safety';
import { useLoad } from '@/lib/use-load';
import { colors } from '@/theme';

// For riders under 18: a parent or guardian approves them with a code by SMS.
export default function GuardianScreen() {
  const status = useLoad(() => getGuardianStatus());
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);

  if (status.loading && !status.data && !status.error) {
    return (
      <Screen>
        <ActivityIndicator color={colors.primary} accessibilityLabel="Loading" />
      </Screen>
    );
  }

  const s = status.data;
  if (s?.approved && !changing) {
    return (
      <Screen>
        <Heading>Approved</Heading>
        <Body>{`Your parent or guardian (${s.phone_hint}) approved you. They get an SMS each time you book a seat.`}</Body>
        <TextButton label="Use a different parent number" onPress={() => setChanging(true)} />
      </Screen>
    );
  }

  async function handleSend() {
    const number = toGhanaPhone(phone);
    if (!number) {
      setError('Type your parent’s Ghana mobile number, for example 024 123 4567.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await sendGuardianCode(number);
      setChanging(false);
      status.reload();
    } catch (e) {
      setError(
        e instanceof SmsLimitError
          ? 'Too many codes. Wait an hour, then try again.'
          : dataErrorMessage(e),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify() {
    if (!/^\d{6}$/.test(code.trim())) {
      setError('Type the 6-digit code your parent received.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const ok = await verifyGuardianCode(code.trim());
      if (!ok) setError('That code is wrong. Check it with your parent.');
      else status.reload();
    } catch (e) {
      setError(dataErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const waiting = s?.code_waiting && !changing;
  return (
    <Screen>
      <Heading>Parent approval</Heading>
      <Body>
        You are under 18, so a parent or guardian must agree before you book rides. SameWay sends
        them a code by SMS. If they agree, they give you the code.
      </Body>
      {waiting ? (
        <>
          <Muted>{`Code sent to ${s?.phone_hint}. It works for 15 minutes.`}</Muted>
          <Field
            label="Code from your parent"
            value={code}
            onChangeText={setCode}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="123456"
          />
          <ErrorText>{error}</ErrorText>
          <PrimaryButton label="Confirm" onPress={handleVerify} busy={busy} />
          <TextButton label="Send a new code" onPress={() => setChanging(true)} />
        </>
      ) : (
        <>
          <Field
            label="Parent or guardian’s mobile number"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            placeholder="024 123 4567"
            maxLength={20}
          />
          <ErrorText>{error}</ErrorText>
          <PrimaryButton label="Send code to my parent" onPress={handleSend} busy={busy} />
        </>
      )}
    </Screen>
  );
}
