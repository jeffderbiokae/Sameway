import { useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Linking } from 'react-native';

import { Card } from '@/components/card';
import { PrimaryButton, TextButton } from '@/components/buttons';
import { Body, ErrorText, Heading, Muted, Subheading } from '@/components/form-text';
import { Screen } from '@/components/screen';
import { listRidersOnRides } from '@/lib/driver';
import { dataErrorMessage } from '@/lib/errors';
import { getRide } from '@/lib/rider';
import { formatDeparture } from '@/lib/time';
import { finishPickup, getDriverLocation, startTrip } from '@/lib/trip';
import { useLoad } from '@/lib/use-load';
import { useShareLocation, type SharingStatus } from '@/lib/use-share-location';
import { colors } from '@/theme';

// The driver's screen on the way to pick riders up. "On my way" starts
// sharing the phone's position with the riders of this ride; "Everyone
// picked up" stops it and deletes the position.
export default function TripScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const info = useLoad(async () => {
    const [ride, riders, trip] = await Promise.all([
      getRide(id),
      listRidersOnRides([id]),
      // Offline: treat as not started. Pressing On my way again is harmless.
      getDriverLocation(id).catch(() => null),
    ]);
    return { ride, riders, trip };
  }, [id]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Set by this screen once "On my way" or "Everyone picked up" succeeds, so
  // the screen changes at once without waiting for a reload.
  const [phase, setPhase] = useState<'sharing' | 'done' | null>(null);

  const ride = info.data?.ride ?? null;
  const serverState = info.data?.trip?.state ?? 'waiting';
  const finished = phase === 'done' || (phase === null && serverState === 'done');
  const started = phase === 'sharing' || (phase === null && serverState === 'on_the_way');
  const sharingRideId = ride && started && !finished ? ride.id : null;
  const onEnded = useCallback(() => setPhase('done'), []);
  const status = useShareLocation(sharingRideId, onEnded);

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
  if (!ride || ride.status !== 'scheduled') {
    return (
      <Screen>
        <Heading>Ride not available</Heading>
        <Body>This ride was cancelled.</Body>
      </Screen>
    );
  }

  const riderCount = info.data.riders.reduce((n, b) => n + b.seats, 0);
  const names = info.data.riders.map((b) => b.rider?.display_name ?? 'Rider').join(', ');

  async function run(action: () => Promise<void>, next: 'sharing' | 'done') {
    setError(null);
    setBusy(true);
    try {
      await action();
      setPhase(next);
    } catch (e) {
      setError(dataErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Heading>{`${ride.origin_name} to ${ride.destination_name}`}</Heading>
      <Body>{formatDeparture(ride.departs_at)}</Body>
      <Muted>{riderCount > 0 ? `Riders: ${names}` : 'Nobody has booked this ride.'}</Muted>
      <ErrorText>{error}</ErrorText>

      {finished ? (
        <>
          <Subheading>Sharing has stopped</Subheading>
          <Body>Your position is no longer shared, and SameWay has deleted it. Drive safely.</Body>
        </>
      ) : started ? (
        <>
          <Subheading>Riders can see where you are</Subheading>
          <SharingNote status={status} />
          <Muted>
            Keep SameWay open on this screen until you have picked everyone up. If you close it,
            riders see your last position.
          </Muted>
          <PrimaryButton
            label="Everyone picked up"
            onPress={() => run(() => finishPickup(ride.id), 'done')}
            busy={busy}
          />
        </>
      ) : (
        <>
          <Subheading>Before you set off</Subheading>
          <Card>
            <Body>
              When you press On my way, SameWay shares your phone&apos;s position with the riders
              booked on this ride, about every 10 seconds, so they know when to be at the pickup
              point.
            </Body>
            <Body>
              It stops when you press Everyone picked up, or after 3 hours. It only works while this
              screen is open. SameWay keeps only your latest position and deletes it when sharing
              stops.
            </Body>
          </Card>
          <PrimaryButton
            label="On my way"
            onPress={() => run(() => startTrip(ride.id), 'sharing')}
            busy={busy}
          />
        </>
      )}
    </Screen>
  );
}

function SharingNote({ status }: { status: SharingStatus }) {
  switch (status) {
    case 'sharing':
      return <Body>Your position is being shared.</Body>;
    case 'no-permission':
      return (
        <>
          <ErrorText>
            SameWay may not use your location, so riders only see that you are on the way. To share
            it, allow location for SameWay in your phone&apos;s settings.
          </ErrorText>
          <TextButton label="Open settings" onPress={() => Linking.openSettings()} />
        </>
      );
    case 'cannot-send':
      return (
        <ErrorText>
          Your position could not be sent for a while. Check your mobile data. SameWay keeps trying.
        </ErrorText>
      );
    case 'location-off':
      return (
        <ErrorText>
          Your phone&apos;s location is off, so riders only see that you are on the way. Turn on
          location in your phone&apos;s quick settings.
        </ErrorText>
      );
    default:
      return <Muted>Finding your position…</Muted>;
  }
}
