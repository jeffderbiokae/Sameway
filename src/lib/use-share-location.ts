import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { SHARE_EVERY_MS, shareLocation } from '@/lib/trip';

export type SharingStatus =
  'off' | 'starting' | 'sharing' | 'cannot-send' | 'no-permission' | 'location-off' | 'ended';

/** After this many failed sends in a row, tell the driver. */
const FAILURES_BEFORE_WARNING = 3;

type Coords = { latitude: number; longitude: number; accuracy: number | null };

/**
 * While `rideId` is set, watches the phone's position and sends the latest
 * one every 10 seconds, also when the car stands still. Only while SameWay
 * is open on screen: SameWay never asks for background location. A failed
 * send (no signal) is tried again 10 seconds later. Calls onEnded when the
 * database says sharing has ended. If location was refused or turned off,
 * it tries again when the driver comes back to the app from the settings.
 */
export function useShareLocation(rideId: string | null, onEnded: () => void): SharingStatus {
  const [status, setStatus] = useState<SharingStatus>('off');
  const [attempt, setAttempt] = useState(0);
  const ended = useRef(onEnded);
  useEffect(() => {
    ended.current = onEnded;
  }, [onEnded]);

  // Coming back from the phone's settings: check permission and location again.
  const blocked = status === 'no-permission' || status === 'location-off';
  useEffect(() => {
    if (!rideId || !blocked) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setAttempt((n) => n + 1);
    });
    return () => sub.remove();
  }, [rideId, blocked]);

  useEffect(() => {
    if (!rideId) return;
    let active = true;
    let subscription: Location.LocationSubscription | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let latest: Coords | null = null;
    let failures = 0;
    let sending = false;

    function stop() {
      subscription?.remove();
      subscription = null;
      if (timer) clearInterval(timer);
      timer = null;
    }

    function send() {
      if (!latest || sending) return;
      sending = true;
      const { latitude, longitude, accuracy } = latest;
      shareLocation(rideId!, latitude, longitude, accuracy).then(
        (stillOn) => {
          sending = false;
          if (!active) return;
          failures = 0;
          if (stillOn) {
            setStatus('sharing');
          } else {
            stop();
            setStatus('ended');
            ended.current();
          }
        },
        () => {
          sending = false;
          failures += 1;
          if (active && failures >= FAILURES_BEFORE_WARNING) setStatus('cannot-send');
        },
      );
    }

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
        { accuracy: Location.Accuracy.Balanced, timeInterval: SHARE_EVERY_MS, distanceInterval: 0 },
        (position) => {
          const first = latest === null;
          latest = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy ?? null,
          };
          // Send the first position at once; the timer sends the rest.
          if (first) send();
        },
      );
      if (!active) {
        sub.remove();
        return;
      }
      subscription = sub;
      timer = setInterval(send, SHARE_EVERY_MS);
    }

    begin().catch(() => {
      if (active) setStatus('location-off');
    });
    return () => {
      active = false;
      stop();
      setStatus('off');
    };
  }, [rideId, attempt]);

  return rideId ? status : 'off';
}
