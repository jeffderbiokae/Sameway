import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';

import TripScreen from '@/app/trip';
import { DriverNearby } from '@/components/driver-nearby';
import * as driver from '@/lib/driver';
import * as rider from '@/lib/rider';
import * as trip from '@/lib/trip';
import {
  canStartTrip,
  describeAge,
  describeDistance,
  riderTripLine,
  type DriverLocation,
} from '@/lib/trip';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useLocalSearchParams: () => ({ id: 'r1' }),
  useFocusEffect: (effect: () => void | (() => void)) => {
    // Run once, like a screen that is open.
    const { useEffect } = jest.requireActual('react');
    useEffect(effect, [effect]);
  },
}));
jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  requestForegroundPermissionsAsync: jest.fn(),
  hasServicesEnabledAsync: jest.fn(),
  watchPositionAsync: jest.fn(),
}));
jest.mock('@/lib/rider', () => ({ ...jest.requireActual('@/lib/rider'), getRide: jest.fn() }));
jest.mock('@/lib/driver', () => ({
  ...jest.requireActual('@/lib/driver'),
  listRidersOnRides: jest.fn(),
}));
jest.mock('@/lib/trip', () => ({
  ...jest.requireActual('@/lib/trip'),
  startTrip: jest.fn(),
  shareLocation: jest.fn(),
  finishPickup: jest.fn(),
  getDriverLocation: jest.fn(),
}));

const loc = jest.mocked(Location);
const t = jest.mocked(trip);
const NOW = new Date('2030-01-07T06:00:00Z');

const RIDE = {
  id: 'r1',
  plan_id: null,
  origin_name: 'Madina',
  destination_name: 'Circle',
  origin_area_lat: 5.68,
  origin_area_lng: -0.17,
  destination_area_lat: 5.56,
  destination_area_lng: -0.21,
  departs_at: '2030-01-07T06:30:00Z',
  seats_offered: 3,
  seats_booked: 1,
  price_per_seat_pesewas: 1500,
  status: 'scheduled' as const,
  driver_id: 'd1',
  driver: { display_name: 'Kwame' },
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(rider.getRide).mockResolvedValue(RIDE);
  jest
    .mocked(driver.listRidersOnRides)
    .mockResolvedValue([{ id: 'b1', ride_id: 'r1', seats: 1, rider: { display_name: 'Ama' } }]);
  loc.requestForegroundPermissionsAsync.mockResolvedValue({ granted: true } as never);
  loc.hasServicesEnabledAsync.mockResolvedValue(true);
  t.getDriverLocation.mockResolvedValue({
    state: 'waiting',
    lat: null,
    lng: null,
    accuracy_m: null,
    updated_at: null,
  });
});

describe('trip helpers', () => {
  test('distances read plainly', () => {
    expect(describeDistance(0.05)).toBe('less than 100 m');
    expect(describeDistance(0.34)).toBe('about 300 m');
    expect(describeDistance(1.24)).toBe('about 1.2 km');
    expect(describeDistance(12.6)).toBe('about 13 km');
  });

  test('how old a position is', () => {
    expect(describeAge('2030-01-07T05:59:40Z', NOW)).toBe('just now');
    expect(describeAge('2030-01-07T05:59:00Z', NOW)).toBe('1 minute ago');
    expect(describeAge('2030-01-07T05:55:00Z', NOW)).toBe('5 minutes ago');
  });

  test('the rider line for each state', () => {
    const base: DriverLocation = {
      state: 'waiting',
      lat: null,
      lng: null,
      accuracy_m: null,
      updated_at: null,
    };
    const pickup = { lat: 5.6837, lng: -0.1657 };
    expect(riderTripLine(base, pickup, NOW)).toBe('Your driver has not set off yet.');
    expect(riderTripLine({ ...base, state: 'done' }, pickup, NOW)).toMatch(/finished/);
    expect(riderTripLine({ ...base, state: 'on_the_way' }, pickup, NOW)).toMatch(/shows here soon/);
    const near = {
      state: 'on_the_way' as const,
      lat: 5.6837,
      lng: -0.1757,
      accuracy_m: 20,
      updated_at: '2030-01-07T05:59:50Z',
    };
    expect(riderTripLine(near, pickup, NOW)).toBe(
      'Your driver is about 1.1 km from the pickup point (just now).',
    );
    expect(riderTripLine({ ...near, updated_at: '2030-01-07T05:55:00Z' }, pickup, NOW)).toMatch(
      /was about 1\.1 km from the pickup point 5 minutes ago\. Their phone may have lost signal/,
    );
    expect(riderTripLine(near, null, NOW)).toBe('Your driver is on the way (just now).');
  });

  test('"On my way" opens 2 hours before and closes 3 hours after', () => {
    expect(canStartTrip('2030-01-07T08:00:00Z', NOW)).toBe(true);
    expect(canStartTrip('2030-01-07T08:01:00Z', NOW)).toBe(false);
    expect(canStartTrip('2030-01-07T03:00:00Z', NOW)).toBe(true);
    expect(canStartTrip('2030-01-07T02:59:00Z', NOW)).toBe(false);
  });
});

function onTheWay() {
  t.getDriverLocation.mockResolvedValue({
    state: 'on_the_way',
    lat: null,
    lng: null,
    accuracy_m: null,
    updated_at: null,
  });
}

describe('<TripScreen />', () => {
  test('explains first, then shares the position after "On my way"', async () => {
    let send: ((p: unknown) => void) | undefined;
    loc.watchPositionAsync.mockImplementation(async (_opts, callback) => {
      send = callback as (p: unknown) => void;
      return { remove: jest.fn() } as never;
    });
    t.startTrip.mockResolvedValue(undefined);
    t.shareLocation.mockResolvedValue(true);

    await render(<TripScreen />);
    expect(await screen.findByText(/shares your phone's position with the riders/)).toBeTruthy();
    expect(loc.requestForegroundPermissionsAsync).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'On my way' }));
    expect(t.startTrip).toHaveBeenCalledWith('r1');
    await waitFor(() => expect(loc.watchPositionAsync).toHaveBeenCalled());
    await act(async () => {
      send!({ coords: { latitude: 5.61, longitude: -0.18, accuracy: 15 } });
    });
    expect(t.shareLocation).toHaveBeenCalledWith('r1', 5.61, -0.18, 15);
    expect(await screen.findByText('Your position is being shared.')).toBeTruthy();
  });

  test('"Everyone picked up" stops sharing', async () => {
    const remove = jest.fn();
    loc.watchPositionAsync.mockResolvedValue({ remove } as never);
    onTheWay();
    t.finishPickup.mockResolvedValue(undefined);

    await render(<TripScreen />);
    await waitFor(() => expect(loc.watchPositionAsync).toHaveBeenCalled());
    await fireEvent.press(screen.getByRole('button', { name: 'Everyone picked up' }));
    expect(t.finishPickup).toHaveBeenCalledWith('r1');
    expect(await screen.findByText('Sharing has stopped')).toBeTruthy();
    await waitFor(() => expect(remove).toHaveBeenCalled());
  });

  test('says so when location is not allowed', async () => {
    onTheWay();
    loc.requestForegroundPermissionsAsync.mockResolvedValue({ granted: false } as never);
    await render(<TripScreen />);
    expect(await screen.findByText(/may not use your location/)).toBeTruthy();
    expect(loc.watchPositionAsync).not.toHaveBeenCalled();
  });

  test('stops when the database says sharing has ended', async () => {
    let send: ((p: unknown) => void) | undefined;
    const remove = jest.fn();
    loc.watchPositionAsync.mockImplementation(async (_opts, callback) => {
      send = callback as (p: unknown) => void;
      return { remove } as never;
    });
    onTheWay();
    t.shareLocation.mockResolvedValue(false);
    await render(<TripScreen />);
    await waitFor(() => expect(send).toBeDefined());
    await act(async () => {
      send!({ coords: { latitude: 5.61, longitude: -0.18, accuracy: null } });
    });
    expect(await screen.findByText('Sharing has stopped')).toBeTruthy();
    expect(remove).toHaveBeenCalled();
  });
});

describe('sharing keeps going', () => {
  afterEach(() => jest.useRealTimers());

  test('sends every 10 seconds when standing still, and warns after 3 failed sends', async () => {
    jest.useFakeTimers();
    let send: ((p: unknown) => void) | undefined;
    loc.watchPositionAsync.mockImplementation(async (_opts, callback) => {
      send = callback as (p: unknown) => void;
      return { remove: jest.fn() } as never;
    });
    onTheWay();
    t.shareLocation
      .mockResolvedValueOnce(true)
      .mockRejectedValue(new TypeError('Network request failed'));
    await render(<TripScreen />);
    await waitFor(() => expect(send).toBeDefined());
    await act(async () => {
      send!({ coords: { latitude: 5.61, longitude: -0.18, accuracy: 15 } });
    });
    expect(t.shareLocation).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10_000);
      });
    }
    expect(t.shareLocation).toHaveBeenCalledTimes(4);
    expect(await screen.findByText(/could not be sent for a while/)).toBeTruthy();
  });

  test('tries again after the driver allows location in the settings', async () => {
    const { AppState } = jest.requireActual('react-native');
    const listeners: ((s: string) => void)[] = [];
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((
      _type: string,
      fn: (s: string) => void,
    ) => {
      listeners.push(fn);
      return { remove: jest.fn() };
    }) as never);
    onTheWay();
    loc.requestForegroundPermissionsAsync
      .mockResolvedValueOnce({ granted: false } as never)
      .mockResolvedValue({ granted: true } as never);
    loc.watchPositionAsync.mockResolvedValue({ remove: jest.fn() } as never);
    await render(<TripScreen />);
    expect(await screen.findByText(/may not use your location/)).toBeTruthy();
    await act(async () => {
      listeners.forEach((fn) => fn('active'));
    });
    await waitFor(() => expect(loc.watchPositionAsync).toHaveBeenCalled());
    spy.mockRestore();
  });
});

describe('<DriverNearby />', () => {
  test('shows how far the driver is and a map button', async () => {
    t.getDriverLocation.mockResolvedValue({
      state: 'on_the_way',
      lat: 5.6837,
      lng: -0.1757,
      accuracy_m: 20,
      updated_at: new Date().toISOString(),
    });
    await render(<DriverNearby rideId="r1" pickup={{ lat: 5.6837, lng: -0.1657 }} />);
    expect(await screen.findByText(/about 1\.1 km from the pickup point/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show the driver on a map' })).toBeTruthy();
  });

  test('before the driver sets off there is no map button', async () => {
    t.getDriverLocation.mockResolvedValue({
      state: 'waiting',
      lat: null,
      lng: null,
      accuracy_m: null,
      updated_at: null,
    });
    await render(<DriverNearby rideId="r1" pickup={null} />);
    expect(await screen.findByText('Your driver has not set off yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show the driver on a map' })).toBeNull();
  });
});
