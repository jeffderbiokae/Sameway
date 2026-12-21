import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Text, TextInput } from 'react-native';

import { PrimaryButton, TextButton } from '@/components/buttons';
import { Body, ErrorText, Heading, inputStyle } from '@/components/form-text';
import { Screen } from '@/components/screen';
import { useAuth } from '@/lib/auth';
import { authErrorMessage } from '@/lib/auth-errors';
import { formatGhanaPhone, toGhanaPhone } from '@/lib/phone';
import { colors, fontSizes } from '@/theme';

// Supabase allows one new code a minute for each number.
export const RESEND_WAIT_SECONDS = 60;
const CODE_LENGTH = 6;

// Step 2 of signing up or logging in: the code from the SMS.
// When the code is right, the person is signed in and the app moves on by itself.
export default function CodeScreen() {
  const params = useLocalSearchParams<{ phone?: string | string[] }>();
  // Check the number again: anything can be put in a link, even the same
  // part twice (which gives a list).
  const rawPhone = Array.isArray(params.phone) ? params.phone[0] : params.phone;
  const phone = toGhanaPhone(rawPhone ?? '');
  const { verifyCode, sendCode } = useAuth();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Blocks a second check of the same code (for example when the phone fills
  // in the code and the person also presses Continue).
  const checking = useRef(false);
  const [wait, setWait] = useState(RESEND_WAIT_SECONDS);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  if (!phone) {
    return (
      <Screen>
        <Heading>Start again</Heading>
        <Body>The phone number is missing.</Body>
        <PrimaryButton label="Type your number" onPress={() => router.replace('/phone')} />
      </Screen>
    );
  }

  async function handleVerify(value = code) {
    if (!phone || checking.current) return;
    if (!new RegExp(`^\\d{${CODE_LENGTH}}$`).test(value)) {
      setError(`Type the ${CODE_LENGTH} numbers from the SMS.`);
      return;
    }
    setError(null);
    setNotice(null);
    checking.current = true;
    setBusy(true);
    try {
      await verifyCode(phone, value);
      // Signed in. The root layout now shows the next screen.
    } catch (e) {
      setError(authErrorMessage(e));
      setBusy(false);
      checking.current = false;
    }
  }

  async function handleResend() {
    if (!phone) return;
    setError(null);
    setNotice(null);
    setWait(RESEND_WAIT_SECONDS);
    try {
      await sendCode(phone);
      setNotice('We sent a new code.');
    } catch (e) {
      setError(authErrorMessage(e));
    }
  }

  function handleChange(text: string) {
    const digits = text.replace(/\D/g, '').slice(0, CODE_LENGTH);
    setCode(digits);
    // Check as soon as all 6 numbers are in, so there is one less tap.
    if (digits.length === CODE_LENGTH) {
      void handleVerify(digits);
    }
  }

  return (
    <Screen>
      <Heading>Type the code</Heading>
      <Body>{`We sent a ${CODE_LENGTH}-digit code by SMS to ${formatGhanaPhone(phone)}.`}</Body>
      <TextInput
        accessibilityLabel="Code from the SMS"
        value={code}
        onChangeText={handleChange}
        placeholder="123456"
        placeholderTextColor={colors.mutedText}
        keyboardType="number-pad"
        autoComplete="sms-otp"
        textContentType="oneTimeCode"
        maxLength={CODE_LENGTH}
        editable={!busy}
        autoFocus
        style={[inputStyle, { letterSpacing: 8 }]}
      />
      <ErrorText>{error}</ErrorText>
      {notice ? (
        <Text style={{ fontSize: fontSizes.body, color: colors.text }}>{notice}</Text>
      ) : null}
      <PrimaryButton label="Continue" onPress={() => handleVerify()} busy={busy} />
      <TextButton
        label={wait > 0 ? `Send a new code in ${wait} s` : 'Send a new code'}
        onPress={handleResend}
        disabled={wait > 0 || busy}
      />
      <TextButton label="Use a different number" onPress={() => router.back()} />
    </Screen>
  );
}
