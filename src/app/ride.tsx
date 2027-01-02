import { useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking } from 'react-native';

import { PrimaryButton, TextButton } from '@/components/buttons';
import { Chips } from '@/components/chips';
import { Body, ErrorText, Heading, Muted, Subheading } from '@/components/form-text';
import { Screen } from '@/components/screen';
import { useAuth } from '@/lib/auth';
import { dataErrorMessage } from '@/lib/errors';
import { formatPrice } from '@/lib/money';
import {
  bookSeat,
  cancelBooking,
  getCar,
  getRide,
  getRidePoints,
  listMyBookings,
  newRequestId,
} from '@/lib/rider';
import { formatDeparture } from '@/lib/time';
import { useLoad } from '@/lib/use-load';
import { colors } from '@/theme';

// One ride: book seats, or see your seat, the car and the exact points.
export default function RideScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const userId = session?.user.id ?? '';

  const info = useLoad(async () => {
    const [ride, bookings] = await Promise.all([getRide(id), listMyBookings(userId)]);
    const booking = bookings.find((b) => b.ride?.id === id && b.status === 'confirmed') ?? null;
    if (!booking) return { ride, booking, car: null, points: null };
    const [car, points] = await Promise.all([getCar(id), getRidePoints(id)]);
    return { ride, booking, car, points };
  }, [id, userId]);

  const [seats, setSeats] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // One id per booking attempt. Pressing "Book" again after a dropped
  // connection sends the same id, so the rider never gets two bookings.
  const requestId = useRef<string | null>(null);
  // Set once "Book" succeeds, so the form is gone at once, before the
  // screen has finished loading the new seat on a slow connection.
  const [justBooked, setJustBooked] = useState(false);

  function pickSeats(n: number) {
    // A different number of seats is a different request.
    if (n !== seats) requestId.current = null;
    setSeats(n);
  }

  if (!info.data) {
    return (
      <Screen>
        {info.error ? (
          <>
            <ErrorText>{dataErrorMessage(info.error)}</ErrorText>
            <PrimaryButton label="Try again" onPress={info.reload} />
          </>
        ) : (
          <ActivityIndicator color={colors.primary} accessibilityLabel="Loading" />
        )}
      </Screen>
    );
  }

  const { ride, booking, car, points } = info.data;
  if (!ride || ride.status !== 'scheduled') {
    return (
      <Screen>
        <Heading>Ride not available</Heading>
        <Body>This ride was cancelled or has already left.</Body>
      </Screen>
    );
  }
  const left = ride.seats_offered - ride.seats_booked;

  async function handleBook() {
    setError(null);
    setBusy(true);
    requestId.current ??= newRequestId();
    try {
      await bookSeat(ride!.id, seats, requestId.current);
      requestId.current = null;
      setJustBooked(true);
      info.reload();
    } catch (e) {
      setError(dataErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function confirmCancel() {
    Alert.alert('Cancel your seat?', 'The driver will see that you are not coming.', [
      { text: 'Keep my seat', style: 'cancel' },
      {
        text: 'Cancel seat',
        style: 'destructive',
        onPress: async () => {
          setError(null);
          try {
            await cancelBooking(booking!.id);
            info.reload();
          } catch (e) {
            setError(dataErrorMessage(e));
          }
        },
      },
    ]);
  }

  return (
    <Screen>
      <Heading>{`${ride.origin_name} to ${ride.destination_name}`}</Heading>
      <Body>{formatDeparture(ride.departs_at)}</Body>
      <Muted>{`Driver: ${ride.driver?.display_name ?? 'Driver'} · ${formatPrice(ride.price_per_seat_pesewas)} a seat`}</Muted>
      {booking ? (
        <>
          <Subheading>
            {booking.seats > 1 ? `You have ${booking.seats} seats` : 'You have a seat'}
          </Subheading>
          {car ? (
            <Body>{`Look for a ${car.colour} ${car.make} ${car.model}, ${car.plate}.`}</Body>
          ) : null}
          {points ? (
            <TextButton
              label="Show the pickup point on a map"
              onPress={() => Linking.openURL(mapLink(points.origin_lat, points.origin_lng))}
            />
          ) : null}
          <Muted>Pay the driver in cash or mobile money, as you agree.</Muted>
          <ErrorText>{error}</ErrorText>
          <TextButton label="Cancel my seat" onPress={confirmCancel} />
        </>
      ) : justBooked ? (
        <>
          <Subheading>Seat booked</Subheading>
          {info.error ? (
            <>
              <ErrorText>{dataErrorMessage(info.error)}</ErrorText>
              <PrimaryButton label="Load the details" onPress={info.reload} />
            </>
          ) : (
            <ActivityIndicator color={colors.primary} accessibilityLabel="Loading" />
          )}
        </>
      ) : left <= 0 ? (
        <Body>This ride is full.</Body>
      ) : (
        <>
          <Muted>{`${left} ${left === 1 ? 'seat' : 'seats'} left. Pickup is near ${ride.origin_name}; you see the exact point after booking.`}</Muted>
          <Chips
            label="Seats"
            options={Array.from({ length: Math.min(left, 4) }, (_, i) => ({
              value: i + 1,
              label: String(i + 1),
            }))}
            selected={[seats]}
            onToggle={pickSeats}
          />
          <ErrorText>{error}</ErrorText>
          <PrimaryButton
            label={`Book for ${formatPrice(ride.price_per_seat_pesewas * seats)}`}
            onPress={handleBook}
            busy={busy}
          />
        </>
      )}
    </Screen>
  );
}

/** Opens the phone's map app at a point. Uses data only when pressed. */
export function mapLink(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;
}
