import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Share } from 'react-native';

import { PrimaryButton, TextButton } from '@/components/buttons';
import { Chips } from '@/components/chips';
import { DriverNearby } from '@/components/driver-nearby';
import { Body, ErrorText, Heading, Muted, Subheading } from '@/components/form-text';
import { SavedNote } from '@/components/saved-note';
import { Screen } from '@/components/screen';
import { useAuth } from '@/lib/auth';
import { dataErrorMessage, isNetworkError } from '@/lib/errors';
import { mapLink } from '@/lib/map-link';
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
import { useOutbox } from '@/lib/outbox';
import { notifyGuardian, tripShareText } from '@/lib/safety';
import { formatDeparture } from '@/lib/time';
import { canStartTrip } from '@/lib/trip';
import { useLoad } from '@/lib/use-load';
import { colors } from '@/theme';

// One ride: book seats, or see your seat, the car and the exact points.
export default function RideScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session, displayName, ageGroup } = useAuth();
  const userId = session?.user.id ?? '';
  const outbox = useOutbox();

  const info = useLoad(
    async () => {
      const [ride, bookings] = await Promise.all([getRide(id), listMyBookings(userId)]);
      const booking = bookings.find((b) => b.ride?.id === id && b.status === 'confirmed') ?? null;
      if (!booking) return { ride, booking, car: null, points: null };
      // Exact points show from 24 hours before the ride (SW007 before that).
      const [car, points] = await Promise.all([getCar(id), getRidePoints(id).catch(() => null)]);
      return { ride, booking, car, points };
    },
    [id, userId, outbox.sentCount],
    { cacheKey: `ride:${userId}:${id}` },
  );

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
  const waiting = outbox.pending.find(
    (p) =>
      (p.action.kind === 'book' && p.action.rideId === ride.id) ||
      (p.action.kind === 'cancel' && p.action.bookingId === booking?.id),
  );

  async function handleBook() {
    setError(null);
    setBusy(true);
    const id_ = (requestId.current ??= newRequestId());
    try {
      const made = await bookSeat(ride!.id, seats, id_);
      requestId.current = null;
      // Riders under 18: SameWay texts their parent about the booking.
      if (ageGroup === 'minor') void notifyGuardian('booking', made.id);
      setJustBooked(true);
      info.reload();
    } catch (e) {
      if (isNetworkError(e)) {
        // Send it again, with the same id, once the connection is back.
        await outbox.add({
          kind: 'book',
          rideId: ride!.id,
          seats,
          requestId: id_,
          label: `${seats} ${seats === 1 ? 'seat' : 'seats'}, ${ride!.origin_name} to ${ride!.destination_name}, ${formatDeparture(ride!.departs_at)}`,
        });
        requestId.current = null;
      } else {
        setError(dataErrorMessage(e));
      }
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
            if (isNetworkError(e)) {
              await outbox.add({
                kind: 'cancel',
                bookingId: booking!.id,
                label: `Cancel seat, ${ride!.origin_name} to ${ride!.destination_name}, ${formatDeparture(ride!.departs_at)}`,
              });
            } else {
              setError(dataErrorMessage(e));
            }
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
      <SavedNote savedAt={info.savedAt} />
      {waiting ? (
        <>
          <Subheading>Waiting for a connection</Subheading>
          <Body>
            {waiting.action.kind === 'book'
              ? 'Your booking is saved on this phone. It is sent as soon as you are back online, and you will see your seat here.'
              : 'Your cancellation is saved on this phone. It is sent as soon as you are back online.'}
          </Body>
        </>
      ) : booking ? (
        <>
          <Subheading>
            {booking.seats > 1 ? `You have ${booking.seats} seats` : 'You have a seat'}
          </Subheading>
          {car ? (
            <Body>{`Look for a ${car.colour} ${car.make} ${car.model}, ${car.plate}.`}</Body>
          ) : null}
          {canStartTrip(ride.departs_at) ? (
            <DriverNearby
              rideId={ride.id}
              pickup={points ? { lat: points.origin_lat, lng: points.origin_lng } : null}
            />
          ) : null}
          {points ? (
            <TextButton
              label="Show the pickup point on a map"
              onPress={() => Linking.openURL(mapLink(points.origin_lat, points.origin_lng))}
            />
          ) : null}
          {!points ? (
            <Muted>The exact pickup point shows here from 24 hours before the ride.</Muted>
          ) : null}
          <Muted>Pay the driver in cash or mobile money, as you agree.</Muted>
          <ErrorText>{error}</ErrorText>
          <PrimaryButton
            label="Share trip details"
            onPress={() =>
              Share.share({
                message: tripShareText({
                  riderName: displayName,
                  driverName: ride.driver?.display_name ?? null,
                  origin: ride.origin_name,
                  destination: ride.destination_name,
                  departsAt: ride.departs_at,
                  car,
                }),
              })
            }
          />
          <TextButton
            label="Report a problem"
            onPress={() => router.push({ pathname: '/safety', params: { rideId: ride.id } })}
          />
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
          {ageGroup === 'minor' ? (
            <TextButton label="Parent approval" onPress={() => router.push('/guardian')} />
          ) : null}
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
