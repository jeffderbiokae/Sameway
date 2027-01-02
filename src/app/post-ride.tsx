import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { PrimaryButton } from '@/components/buttons';
import { Chips } from '@/components/chips';
import { Field } from '@/components/field';
import { Body, ErrorText, Heading, Muted } from '@/components/form-text';
import { PlacePicker } from '@/components/place-picker';
import { Screen } from '@/components/screen';
import { useAuth } from '@/lib/auth';
import { listMyVehicles, postPlan, postRide } from '@/lib/driver';
import { dataErrorMessage } from '@/lib/errors';
import type { Place } from '@/lib/places';
import { checkRideForm } from '@/lib/ride-form';
import {
  ALL_WEEKDAYS,
  dayLabel,
  nextDays,
  SCHOOL_DAYS,
  weekdayName,
  type Weekday,
} from '@/lib/time';
import { useLoad } from '@/lib/use-load';
import { colors } from '@/theme';

const KIND_OPTIONS = [
  { value: 'regular' as const, label: 'Regular' },
  { value: 'once' as const, label: 'Just once' },
];
const WEEKDAY_OPTIONS = ALL_WEEKDAYS.map((d) => ({ value: d, label: weekdayName(d) }));

export default function PostRideScreen() {
  const { session } = useAuth();
  const userId = session?.user.id ?? '';
  const cars = useLoad(() => listMyVehicles(userId), [userId]);

  // Most SameWay drivers make the same trip every weekday, so "regular" is first.
  const [kind, setKind] = useState<'regular' | 'once'>('regular');
  const [from, setFrom] = useState<Place | null>(null);
  const [to, setTo] = useState<Place | null>(null);
  const [days] = useState(() => nextDays(14));
  const [date, setDate] = useState(days[0] ?? '');
  const [time, setTime] = useState('');
  const [weekdays, setWeekdays] = useState<Weekday[]>([...SCHOOL_DAYS]);
  const [seats, setSeats] = useState<number | null>(null);
  const [price, setPrice] = useState('');
  const [pickedCar, setPickedCar] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!cars.data) {
    return (
      <Screen>
        {cars.error ? (
          <ErrorText>{dataErrorMessage(cars.error)}</ErrorText>
        ) : (
          <ActivityIndicator color={colors.primary} accessibilityLabel="Loading" />
        )}
      </Screen>
    );
  }

  const carId = pickedCar ?? cars.data[0]?.id ?? null;
  const car = cars.data.find((c) => c.id === carId);
  const seatOptions = Array.from({ length: car?.passenger_seats ?? 0 }, (_, i) => ({
    value: i + 1,
    label: String(i + 1),
  }));

  function toggleWeekday(day: Weekday) {
    setWeekdays((current) =>
      current.includes(day) ? current.filter((d) => d !== day) : [...current, day],
    );
  }

  async function handlePost() {
    const checked = checkRideForm({
      kind,
      from,
      to,
      date,
      time,
      weekdays,
      seats: seats && car && seats <= car.passenger_seats ? seats : null,
      price,
      vehicleId: carId,
    });
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setError(null);
    setBusy(true);
    const v = checked.value;
    try {
      if (kind === 'once') {
        await postRide(userId, { ...v, departsAt: v.departsAt });
      } else {
        await postPlan(userId, { ...v, startsOn: v.date });
      }
      router.back();
    } catch (e) {
      setError(dataErrorMessage(e));
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Heading>Post a ride</Heading>
      <Chips label="How often?" options={KIND_OPTIONS} selected={[kind]} onToggle={setKind} />
      <PlacePicker label="From" value={from} onChange={setFrom} exclude={to} />
      <PlacePicker label="To" value={to} onChange={setTo} exclude={from} />
      {kind === 'regular' ? (
        <Chips
          label="Days you drive"
          options={WEEKDAY_OPTIONS}
          selected={weekdays}
          onToggle={toggleWeekday}
          multiple
        />
      ) : null}
      <Chips
        label={kind === 'regular' ? 'First day' : 'Day'}
        options={days.map((d) => ({ value: d, label: dayLabel(d) }))}
        selected={[date]}
        onToggle={setDate}
      />
      <Field
        label="Time you leave (Accra time)"
        value={time}
        onChangeText={setTime}
        placeholder="06:30"
        keyboardType="numbers-and-punctuation"
        maxLength={5}
      />
      {cars.data.length > 1 ? (
        <Chips
          label="Car"
          options={cars.data.map((c) => ({ value: c.id, label: `${c.make} ${c.plate}` }))}
          selected={carId ? [carId] : []}
          onToggle={(id) => {
            setPickedCar(id);
            setSeats(null);
          }}
        />
      ) : null}
      <Chips
        label="Seats riders can book"
        options={seatOptions}
        selected={seats ? [seats] : []}
        onToggle={setSeats}
      />
      <Field
        label="Price per seat in cedis"
        hint="Share the fuel cost. Riders pay you in cash or mobile money."
        value={price}
        onChangeText={setPrice}
        placeholder="15"
        keyboardType="decimal-pad"
        maxLength={7}
      />
      {kind === 'regular' ? (
        <Muted>
          Riders can book your rides for the next 7 days. New days are added every night.
        </Muted>
      ) : null}
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label="Post ride" onPress={handlePost} busy={busy} />
      <Body>Riders searching see only the area, about 1 km, until they book.</Body>
    </Screen>
  );
}
