import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { PrimaryButton } from '@/components/buttons';
import { Chips } from '@/components/chips';
import { Body, ErrorText, Heading, Muted } from '@/components/form-text';
import { Screen } from '@/components/screen';
import { dataErrorMessage } from '@/lib/errors';
import { formatPrice } from '@/lib/money';
import { useAuth } from '@/lib/auth';
import { getPlan, joinPlan } from '@/lib/rider';
import { notifyGuardian } from '@/lib/safety';
import { formatWeekdays, weekdayName, type Weekday } from '@/lib/time';
import { useLoad } from '@/lib/use-load';
import { colors } from '@/theme';

// A driver's regular ride: take the same seat on the days you travel.
export default function PlanScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { ageGroup } = useAuth();
  const plan = useLoad(() => getPlan(id), [id], { cacheKey: `plan:${id}` });
  const [days, setDays] = useState<Weekday[] | null>(null);
  const [seats, setSeats] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!plan.data) {
    return (
      <Screen>
        {plan.error || (!plan.loading && !plan.data) ? (
          <ErrorText>{dataErrorMessage(plan.error ?? { code: 'P0002' })}</ErrorText>
        ) : (
          <ActivityIndicator color={colors.primary} accessibilityLabel="Loading" />
        )}
      </Screen>
    );
  }

  const p = plan.data;
  const planDays = p.weekdays as Weekday[];
  const chosen = days ?? planDays;

  function toggle(day: Weekday) {
    setDays(chosen.includes(day) ? chosen.filter((d) => d !== day) : [...chosen, day]);
  }

  async function handleJoin() {
    if (chosen.length === 0) {
      setError('Pick the days you travel.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const standing = await joinPlan(p.id, seats, chosen);
      if (ageGroup === 'minor') void notifyGuardian('regular', standing.id);
      router.replace('/trips');
    } catch (e) {
      setError(dataErrorMessage(e));
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Heading>{`${p.origin_name} to ${p.destination_name}`}</Heading>
      <Body>{`${formatWeekdays(p.weekdays)} at ${p.departure_time.slice(0, 5)}`}</Body>
      <Muted>{`Driver: ${p.driver?.display_name ?? 'Driver'} · ${formatPrice(p.price_per_seat_pesewas)} a seat each trip`}</Muted>
      <Chips
        label="Days you travel"
        options={planDays.map((d) => ({ value: d, label: weekdayName(d) }))}
        selected={chosen}
        onToggle={toggle}
        multiple
      />
      <Chips
        label="Seats"
        options={Array.from({ length: Math.min(p.seats_offered, 4) }, (_, i) => ({
          value: i + 1,
          label: String(i + 1),
        }))}
        selected={[seats]}
        onToggle={setSeats}
      />
      <Muted>
        You get a seat on every ride on those days, until you stop. You can skip a single day from
        My trips.
      </Muted>
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label="Take a regular seat" onPress={handleJoin} busy={busy} />
    </Screen>
  );
}
