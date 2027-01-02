import { router } from 'expo-router';
import { useState } from 'react';

import { PrimaryButton } from '@/components/buttons';
import { Chips } from '@/components/chips';
import { Field } from '@/components/field';
import { Body, ErrorText, Heading } from '@/components/form-text';
import { Screen } from '@/components/screen';
import { useAuth } from '@/lib/auth';
import { addVehicle } from '@/lib/driver';
import { dataErrorMessage } from '@/lib/errors';
import { checkCarForm } from '@/lib/ride-form';

const SEAT_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: n, label: String(n) }));

export default function AddCarScreen() {
  const { session } = useAuth();
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [colour, setColour] = useState('');
  const [plate, setPlate] = useState('');
  const [seats, setSeats] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSave() {
    const checked = checkCarForm({ make, model, colour, plate, seats });
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await addVehicle(session?.user.id ?? '', checked.value);
      router.back();
    } catch (e) {
      setError(dataErrorMessage(e));
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Heading>Add a car</Heading>
      <Body>Riders see these details only after they book, so they can find you at pickup.</Body>
      <Field label="Make" value={make} onChangeText={setMake} placeholder="Toyota" maxLength={40} />
      <Field
        label="Model"
        value={model}
        onChangeText={setModel}
        placeholder="Corolla"
        maxLength={40}
      />
      <Field
        label="Colour"
        value={colour}
        onChangeText={setColour}
        placeholder="Silver"
        maxLength={30}
      />
      <Field
        label="Number plate"
        value={plate}
        onChangeText={setPlate}
        placeholder="GR 1234-21"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={16}
      />
      <Chips
        label="Seats for riders (not counting you)"
        options={SEAT_OPTIONS}
        selected={seats ? [seats] : []}
        onToggle={setSeats}
      />
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label="Save car" onPress={handleSave} busy={busy} />
    </Screen>
  );
}
