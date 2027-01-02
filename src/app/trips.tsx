import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert } from 'react-native';

import { Card } from '@/components/card';
import { PrimaryButton, TextButton } from '@/components/buttons';
import { Body, ErrorText, Heading, Muted, Subheading } from '@/components/form-text';
import { SavedNote } from '@/components/saved-note';
import { Screen } from '@/components/screen';
import { useAuth } from '@/lib/auth';
import { dataErrorMessage } from '@/lib/errors';
import { formatPrice } from '@/lib/money';
import { leavePlan, listMyBookings, listMyRegularSeats, type MyRegularSeat } from '@/lib/rider';
import { useOutbox } from '@/lib/outbox';
import { formatDeparture, formatWeekdays } from '@/lib/time';
import { useLoad } from '@/lib/use-load';
import { colors } from '@/theme';

// The rider's coming trips and regular seats.
export default function TripsScreen() {
  const { session } = useAuth();
  const userId = session?.user.id ?? '';
  const outbox = useOutbox();
  const trips = useLoad(
    async () => {
      const [bookings, regular] = await Promise.all([
        listMyBookings(userId),
        listMyRegularSeats(userId),
      ]);
      return { bookings, regular };
    },
    [userId, outbox.sentCount],
    { cacheKey: `trips:${userId}` },
  );
  const [error, setError] = useState<string | null>(null);

  const reload = trips.reload;
  const seenOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (seenOnce.current) reload();
      seenOnce.current = true;
    }, [reload]),
  );

  if (!trips.data) {
    return (
      <Screen>
        {trips.error ? (
          <>
            <ErrorText>{dataErrorMessage(trips.error)}</ErrorText>
            <PrimaryButton label="Try again" onPress={trips.reload} />
          </>
        ) : (
          <ActivityIndicator color={colors.primary} accessibilityLabel="Loading" />
        )}
      </Screen>
    );
  }

  function confirmLeave(seat: MyRegularSeat) {
    Alert.alert('Stop this regular seat?', 'Your seats on its coming rides are cancelled too.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Stop',
        style: 'destructive',
        onPress: async () => {
          setError(null);
          try {
            await leavePlan(seat.id);
            trips.reload();
          } catch (e) {
            setError(dataErrorMessage(e));
          }
        },
      },
    ]);
  }

  const { bookings, regular } = trips.data;
  const coming = bookings.filter((b) => b.ride);
  return (
    <Screen>
      <Heading>My trips</Heading>
      <SavedNote savedAt={trips.savedAt} />
      <ErrorText>{error}</ErrorText>
      {outbox.failures.map((f) => (
        <Card key={f.id}>
          <ErrorText>{`${f.label}: ${f.message}`}</ErrorText>
          <TextButton label="OK" onPress={() => outbox.dismissFailure(f.id)} />
        </Card>
      ))}
      {outbox.pending.map((p) => (
        <Card key={p.id}>
          <Body>{p.action.label}</Body>
          <Muted>Waiting for a connection. It is sent by itself.</Muted>
        </Card>
      ))}
      {coming.length === 0 && outbox.pending.length === 0 ? (
        <>
          <Body>No trips yet.</Body>
          <PrimaryButton label="Find a ride" onPress={() => router.push('/find')} />
        </>
      ) : null}
      {coming.map(({ id, seats, status, ride }) => (
        <Card key={id}>
          <Body>{`${formatDeparture(ride!.departs_at)}: ${ride!.origin_name} to ${ride!.destination_name}`}</Body>
          {status === 'confirmed' && ride!.status === 'scheduled' ? (
            <>
              <Muted>{`${seats > 1 ? `${seats} seats` : '1 seat'} · ${ride!.driver?.display_name ?? 'Driver'} · ${formatPrice(ride!.price_per_seat_pesewas * seats)}`}</Muted>
              <TextButton
                label="See details"
                onPress={() => router.push({ pathname: '/ride', params: { id: ride!.id } })}
              />
            </>
          ) : (
            <Muted>
              {status === 'cancelled_by_rider'
                ? 'You cancelled this seat.'
                : 'Cancelled by the driver.'}
            </Muted>
          )}
        </Card>
      ))}
      {regular.length > 0 ? <Subheading>Regular seats</Subheading> : null}
      {regular.map((seat) => (
        <Card key={seat.id}>
          <Body>{`${seat.plan?.origin_name} to ${seat.plan?.destination_name}`}</Body>
          <Muted>{`${formatWeekdays(seat.weekdays)} at ${seat.plan?.departure_time.slice(0, 5)} · ${seat.plan?.status === 'paused' ? 'paused by the driver' : (seat.plan?.driver?.display_name ?? 'Driver')}`}</Muted>
          <TextButton label="Stop this regular seat" onPress={() => confirmLeave(seat)} />
        </Card>
      ))}
    </Screen>
  );
}
