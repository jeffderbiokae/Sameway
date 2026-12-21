import { router } from 'expo-router';
import { useState } from 'react';
import { Text, TextInput } from 'react-native';

import { PrimaryButton, TextButton } from '@/components/buttons';
import { Body, ErrorText, Heading, inputStyle } from '@/components/form-text';
import { Screen } from '@/components/screen';
import { useAuth } from '@/lib/auth';
import { authErrorMessage } from '@/lib/auth-errors';
import { toGhanaPhone } from '@/lib/phone';
import { colors, fontSizes } from '@/theme';

// Step 1 of signing up or logging in: the phone number.
export default function PhoneScreen() {
  const { sendCode } = useAuth();
  const [number, setNumber] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSend() {
    const phone = toGhanaPhone(number);
    if (!phone) {
      setError('Type a Ghana mobile number, for example 024 123 4567.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await sendCode(phone);
      router.push({ pathname: '/code', params: { phone } });
    } catch (e) {
      setError(authErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Heading>Your phone number</Heading>
      <Body>We send a 6-digit code to this number by SMS.</Body>
      <Text style={{ fontSize: fontSizes.body, color: colors.text }}>Ghana mobile number</Text>
      <TextInput
        accessibilityLabel="Ghana mobile number"
        value={number}
        onChangeText={setNumber}
        placeholder="024 123 4567"
        placeholderTextColor={colors.mutedText}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
        maxLength={20}
        returnKeyType="send"
        onSubmitEditing={handleSend}
        style={inputStyle}
      />
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label="Send code" onPress={handleSend} busy={busy} />
      <TextButton label="Back" onPress={() => router.back()} />
    </Screen>
  );
}
