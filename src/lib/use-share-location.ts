import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';

import { SHARE_EVERY_MS, shareLocation } from '@/lib/trip';

export type SharingStatus =
  'off' | 'starting' | 'sharing' | 'no-permission' | 'location-off' | 'ended';

/**
 * While `rideId` is set, watches the phone's position and sends it at most
 * every 10 seconds. Only while SameWay is open on screen: SameWay never asks
 * for background location. A failed send (no signal) is skipped; the next
 * position is sent instead. Calls onEnded when the database says sharing
 * has ended.
 */
export function useShareLocation(rideId: string | null, onEnded: () => void): SharingStatus {
  const [status, setStatus] = useState<SharingStatus>('off');
  const lastSent = useRef(0);
  const ended = useRef(onEnded);
  useEffect(() => {
    ended.current = onEnded;
  }, [onEnded]);

  useEffect(() => {
    if (!rideId) return;
    let active = true;
    let subscription: Location.LocationSubscription | null = null;
    lastSent.current = 0;

    async function begin() {
      setStatus('starting');
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!active) return;
      if (!permission.granted) {
        setStatus('no-permission');
        return;
      }
      if (!(await Location.hasServicesEnabledAsync())) {
        if (active) setStatus('location-off');
        return;
      }
      const sub = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          timeInterval: SHARE_EVERY_MS,
          distanceInterval: 20,
        },
        (position) => {
          const now = Date.now();
          if (now - lastSent.current < SHARE_EVERY_MS - 500) return;
          lastSent.current = now;
          const { latitude, longitude, accuracy } = position.coords;
          shareLocation(rideId!, latitude, longitude, accuracy ?? null).then(
            (stillOn) => {
              if (!active) return;
              if (stillOn) {
                setStatus('sharing');
              } else {
                setStatus('ended');
                subscription?.remove();
                subscription = null;
                ended.current();
              }
            },
            // No signal: try again with the next position.
            () => {},
          );
        },
      );
      if (!active) {
        sub.remove();
        return;
      }
      subscription = sub;
      setStatus('sharing');
    }

    begin().catch(() => {
      if (active) setStatus('location-off');
    });
    return () => {
      active = false;
      subscription?.remove();
      setStatus('off');
    };
  }, [rideId]);

  return rideId ? status : 'off';
}
