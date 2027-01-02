import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking } from 'react-native';

import { TextButton } from '@/components/buttons';
import { Body, Subheading } from '@/components/form-text';
import { mapLink } from '@/lib/map-link';
import { getDriverLocation, riderTripLine, SHARE_EVERY_MS, type DriverLocation } from '@/lib/trip';

// On a rider's booked ride: how far away the driver is, checked every 10
// seconds while this screen is open and the driver is on the way. Each
// check is a few hundred bytes. The map opens only when pressed.
export function DriverNearby({
  rideId,
  pickup,
}: {
  rideId: string;
  pickup: { lat: number; lng: number } | null;
}) {
  const [loc, setLoc] = useState<DriverLocation | null>(null);
  const [focused, setFocused] = useState(true);
  // Redraws "1 minute ago" even when a check fails.
  const [now, setNow] = useState(() => new Date());

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  const done = loc?.state === 'done';
  useEffect(() => {
    if (!focused || done) return;
    let active = true;
    const check = () =>
      getDriverLocation(rideId).then(
        (next) => {
          if (active) {
            setLoc(next);
            setNow(new Date());
          }
        },
        // No signal: keep the last answer and try again.
        () => {
          if (active) setNow(new Date());
        },
      );
    void check();
    const timer = setInterval(check, SHARE_EVERY_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [rideId, focused, done]);

  if (!loc) return null;
  return (
    <>
      <Subheading>Your driver</Subheading>
      <Body>{riderTripLine(loc, pickup, now)}</Body>
      {loc.state === 'on_the_way' && loc.lat !== null && loc.lng !== null ? (
        <TextButton
          label="Show the driver on a map"
          onPress={() => Linking.openURL(mapLink(loc.lat!, loc.lng!))}
        />
      ) : null}
    </>
  );
}
