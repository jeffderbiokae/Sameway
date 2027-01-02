import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';

import { Card } from '@/components/card';
import { PrimaryButton } from '@/components/buttons';
import { Chips } from '@/components/chips';
import { Body, ErrorText, Heading, Muted, Subheading } from '@/components/form-text';
import { PlacePicker } from '@/components/place-picker';
import { SavedNote } from '@/components/saved-note';
import { Screen } from '@/components/screen';
import { useAuth } from '@/lib/auth';
import { readCache, writeCache } from '@/lib/cache';
import { dataErrorMessage, isNetworkError } from '@/lib/errors';
import { formatPrice } from '@/lib/money';
import type { Place } from '@/lib/places';
import { findPlans, findRides, type FoundPlan, type FoundRide } from '@/lib/rider';
import { dayLabel, formatWeekdays, nextDays } from '@/lib/time';
import { colors } from '@/theme';

type Results = { rides: FoundRide[]; plans: FoundPlan[] };

export default function FindScreen() {
  const { session } = useAuth();
  const userId = session?.user.id ?? '';
  const [from, setFrom] = useState<Place | null>(null);
  const [to, setTo] = useState<Place | null>(null);
  const [days] = useState(() => nextDays(7));
  const [day, setDay] = useState(days[0] ?? '');
  const [results, setResults] = useState<Results | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSearch() {
    if (!from || !to) {
      setError('Pick where you start and where you are going.');
      return;
    }
    setError(null);
    setBusy(true);
    const cacheKey = `find:${userId}:${from.id}:${to.id}:${day}`;
    try {
      const [rides, plans] = await Promise.all([
        findRides(from, to, day, userId),
        findPlans(from, to, userId),
      ]);
      setResults({ rides, plans });
      setSavedAt(null);
      void writeCache(cacheKey, { rides, plans });
    } catch (e) {
      // With no connection, show the last results for this search, if any.
      const cached = isNetworkError(e) ? await readCache<Results>(cacheKey) : null;
      if (cached) {
        const stillComing = cached.data.rides.filter((r) => new Date(r.departs_at) > new Date());
        setResults({ ...cached.data, rides: stillComing });
        setSavedAt(cached.savedAt);
      } else {
        setError(dataErrorMessage(e));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Heading>Find a ride</Heading>
      <PlacePicker
        label="From"
        value={from}
        onChange={(p) => {
          setFrom(p);
          setResults(null);
        }}
        exclude={to}
      />
      <PlacePicker
        label="To"
        value={to}
        onChange={(p) => {
          setTo(p);
          setResults(null);
        }}
        exclude={from}
      />
      <Chips
        label="Day"
        options={days.map((d) => ({ value: d, label: dayLabel(d) }))}
        selected={[day]}
        onToggle={(d) => {
          setDay(d);
          setResults(null);
        }}
      />
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label="Search" onPress={handleSearch} busy={busy} />
      {busy && !results ? <ActivityIndicator color={colors.primary} /> : null}
      <SavedNote savedAt={results ? savedAt : null} />
      {results ? <ResultList results={results} day={day} /> : null}
    </Screen>
  );
}

function ResultList({ results, day }: { results: Results; day: string }) {
  return (
    <>
      <Subheading>{`Rides ${dayLabel(day).toLowerCase() === 'today' ? 'today' : `on ${dayLabel(day)}`}`}</Subheading>
      {results.rides.length === 0 ? (
        <Muted>No seats left on rides that day. Try a regular ride below, or another day.</Muted>
      ) : null}
      {results.rides.map((ride) => (
        <ResultCard
          key={ride.id}
          label={`${ride.departs_at.slice(11, 16)} ${ride.origin_name} to ${ride.destination_name}`}
          onPress={() => router.push({ pathname: '/ride', params: { id: ride.id } })}
        >
          <Body>{`${ride.departs_at.slice(11, 16)}: ${ride.origin_name} to ${ride.destination_name}`}</Body>
          <Muted>
            {`${ride.driver?.display_name ?? 'Driver'} · ${ride.seats_offered - ride.seats_booked} seats left · ${formatPrice(ride.price_per_seat_pesewas)}`}
          </Muted>
        </ResultCard>
      ))}
      <Subheading>Regular rides</Subheading>
      <Muted>Take the same seat every week, on the days you travel.</Muted>
      {results.plans.length === 0 ? <Muted>No regular rides on this route yet.</Muted> : null}
      {results.plans.map((plan) => (
        <ResultCard
          key={plan.id}
          label={`Regular ride ${plan.origin_name} to ${plan.destination_name} at ${plan.departure_time.slice(0, 5)}`}
          onPress={() => router.push({ pathname: '/plan', params: { id: plan.id } })}
        >
          <Body>{`${plan.origin_name} to ${plan.destination_name}`}</Body>
          <Muted>
            {`${formatWeekdays(plan.weekdays)} at ${plan.departure_time.slice(0, 5)} · ${plan.driver?.display_name ?? 'Driver'} · ${formatPrice(plan.price_per_seat_pesewas)}`}
          </Muted>
        </ResultCard>
      ))}
    </>
  );
}

function ResultCard({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress: () => void;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => pressed && styles.pressed}
    >
      <Card>{children}</Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({ pressed: { opacity: 0.7 } });
