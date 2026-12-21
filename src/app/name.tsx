import { useState } from 'react';
import { TextInput } from 'react-native';

import { PrimaryButton } from '@/components/buttons';
import { Body, ErrorText, Heading, inputStyle } from '@/components/form-text';
import { Screen } from '@/components/screen';
import { NAME_MAX_LENGTH, useAuth } from '@/lib/auth';
import { authErrorMessage } from '@/lib/auth-errors';
import { colors } from '@/theme';

// Shown once, right after a new account is made.
export default function NameScreen() {
  const { saveName, signOut } = useAuth();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSave() {
    if (name.trim().length === 0) {
      setError('Type your name.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await saveName(name);
      // The root layout now shows the home screen.
    } catch (e) {
      setError(authErrorMessage(e));
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Heading>What should people call you?</Heading>
      <Body>
        Drivers and riders you share a trip with see this name. Your first name is enough.
      </Body>
      <TextInput
        accessibilityLabel="Your name"
        value={name}
        onChangeText={setName}
        placeholder="Ama"
        placeholderTextColor={colors.mutedText}
        autoComplete="given-name"
        textContentType="givenName"
        autoCapitalize="words"
        maxLength={NAME_MAX_LENGTH}
        returnKeyType="done"
        onSubmitEditing={handleSave}
        style={inputStyle}
      />
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label="Save" onPress={handleSave} busy={busy} />
      <Body>You can sign out and finish this later.</Body>
      <PrimaryButton label="Sign out" onPress={signOut} disabled={busy} />
    </Screen>
  );
}
