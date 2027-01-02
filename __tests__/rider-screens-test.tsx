import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router as mockRouter } from 'expo-router';

import FindScreen from '@/app/find';
import PlanScreen from '@/app/plan';
import RideScreen from '@/app/ride';
import { mapLink } from '@/lib/map-link';
import TripsScreen from '@/app/trips';
import * as rider from '@/lib/rider';

import { makeAuth } from './support/mock-auth';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useFocusEffect: jest.fn(),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/rider', () => ({
  ...jest.requireActual('@/lib/rider'),
  findRides: jest.fn(),
  findPlans: jest.fn(),
  getRide: jest.fn(),
  getPlan: jest.fn(),
  bookSeat: jest.fn(),
  cancelBooking: jest.fn(),
  joinPlan: jest.fn(),
  leavePlan: jest.fn(),
  listMyBookings: jest.fn(),
  listMyRegularSeats: jest.fn(),
  getRidePoints: jest.fn(),
  getCar: jest.fn(),
  newRequestId: jest.fn(),
}));

const mockOutbox = {
  pending: [] as unknown[],
  failures: [] as unknown[],
  add: jest.fn(async () => {}),
  dismissFailure: jest.fn(),
  sentCount: 0,
};
jest.mock('@/lib/outbox', () => ({ useOutbox: () => mockOutbox }));

const mockAuth = makeAuth({ session: { user: { id: 'u1', phone: '233241234567' } } });
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual('@/lib/auth'),
  useAuth: () => mockAuth,
}));

const r = jest.mocked(rider);

const RIDE: rider.FoundRide = {
  id: 'r1',
  plan_id: null,
  origin_name: 'Madina',
  destination_name: 'Circle',
  origin_area_lat: 5.68,
  origin_area_lng: -0.17,
  destination_area_lat: 5.57,
  destination_area_lng: -0.21,
  departs_at: '2030-01-07T06:30:00Z',
  seats_offered: 3,
  seats_booked: 1,
  price_per_seat_pesewas: 1500,
  status: 'scheduled',
  driver_id: 'd1',
  driver: { display_name: 'Kwame' },
};

const PLAN: rider.FoundPlan = {
  id: 'p1',
  origin_name: 'Madina',
  destination_name: 'Circle',
  origin_area_lat: 5.68,
  origin_area_lng: -0.17,
  destination_area_lat: 5.57,
  destination_area_lng: -0.21,
  departure_time: '06:30:00',
  weekdays: [1, 2, 3, 4, 5],
  seats_offered: 3,
  price_per_seat_pesewas: 1200,
  status: 'active',
  driver_id: 'd1',
  driver: { display_name: 'Kwame' },
};

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  r.listMyBookings.mockResolvedValue([]);
  r.listMyRegularSeats.mockResolvedValue([]);
  r.newRequestId.mockReturnValue('req-1');
});

describe('<FindScreen />', () => {
  test('searches between two places and lists rides and regular rides', async () => {
    r.findRides.mockResolvedValue([RIDE]);
    r.findPlans.mockResolvedValue([PLAN]);
    await render(<FindScreen />);
    await fireEvent.changeText(screen.getByLabelText('From'), 'madina');
    await fireEvent.press(screen.getByRole('button', { name: 'From: Madina' }));
    await fireEvent.changeText(screen.getByLabelText('To'), 'circle');
    await fireEvent.press(screen.getByRole('button', { name: 'To: Circle' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Search' }));

    expect(r.findRides).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'madina' }),
      expect.objectContaining({ id: 'circle' }),
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      'u1',
    );
    expect(await screen.findByText('Kwame · 2 seats left · GH₵15')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: /^Regular ride Madina to Circle/ }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/plan', params: { id: 'p1' } });
  });

  test('asks for both places first', async () => {
    await render(<FindScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Search' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Pick where you start/);
    expect(r.findRides).not.toHaveBeenCalled();
  });
});

describe('<RideScreen />', () => {
  beforeEach(() => {
    mockParams = { id: 'r1' };
  });

  test('books seats; a dropped connection saves the booking to send later with the same id', async () => {
    r.getRide.mockResolvedValue(RIDE);
    r.bookSeat.mockRejectedValueOnce(new TypeError('Network request failed'));
    await render(<RideScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: '2' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Book for GH₵30' }));
    await waitFor(() =>
      expect(mockOutbox.add).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'book', rideId: 'r1', seats: 2, requestId: 'req-1' }),
      ),
    );
    expect(r.bookSeat).toHaveBeenCalledWith('r1', 2, 'req-1');
  });

  test('pressing again after a refusal sends the same request id', async () => {
    r.getRide.mockResolvedValue(RIDE);
    r.bookSeat.mockRejectedValueOnce({ code: 'XX000', message: 'server hiccup' });
    r.bookSeat.mockResolvedValueOnce({ id: 'b1' });
    await render(<RideScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Book for GH₵15' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Something went wrong/);
    await fireEvent.press(screen.getByRole('button', { name: 'Book for GH₵15' }));
    await waitFor(() => expect(r.bookSeat).toHaveBeenCalledTimes(2));
    expect(r.bookSeat).toHaveBeenNthCalledWith(2, 'r1', 1, 'req-1');
    expect(mockOutbox.add).not.toHaveBeenCalled();
  });

  test('a new seat count is a new request, and the form goes away once booked', async () => {
    r.getRide.mockResolvedValue(RIDE);
    r.newRequestId.mockReturnValueOnce('req-1').mockReturnValueOnce('req-2');
    r.bookSeat.mockRejectedValueOnce({ code: 'SW002' });
    r.bookSeat.mockResolvedValueOnce({ id: 'b1' });
    // The reload after booking never finishes, like a very slow connection.
    await render(<RideScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Book for GH₵15' }));
    await screen.findByRole('alert');
    r.getRide.mockReturnValue(new Promise(() => {}));
    await fireEvent.press(screen.getByRole('radio', { name: '2' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Book for GH₵30' }));
    expect(r.bookSeat).toHaveBeenNthCalledWith(2, 'r1', 2, 'req-2');
    expect(await screen.findByText('Seat booked')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Book for/ })).toBeNull();
  });

  test('after booking: shows the car and a map link', async () => {
    r.getRide.mockResolvedValue(RIDE);
    r.listMyBookings.mockResolvedValue([
      { id: 'b1', seats: 1, status: 'confirmed', standing_booking_id: null, ride: RIDE },
    ]);
    r.getCar.mockResolvedValue({
      make: 'Toyota',
      model: 'Corolla',
      colour: 'Silver',
      plate: 'GR 1234-21',
    });
    r.getRidePoints.mockResolvedValue({
      origin_lat: 5.6837,
      origin_lng: -0.1657,
      destination_lat: 5.57,
      destination_lng: -0.21,
    });
    await render(<RideScreen />);
    expect(
      await screen.findByText('Look for a Silver Toyota Corolla, GR 1234-21.'),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Show the pickup point on a map' }),
    ).toBeOnTheScreen();
    expect(mapLink(5.6837, -0.1657)).toBe(
      'https://www.google.com/maps/search/?api=1&query=5.683700,-0.165700',
    );
  });

  test('a cancelled ride says so', async () => {
    r.getRide.mockResolvedValue({ ...RIDE, status: 'cancelled' });
    await render(<RideScreen />);
    expect(await screen.findByText('Ride not available')).toBeOnTheScreen();
  });
});

describe('<PlanScreen />', () => {
  test('joins on the days picked', async () => {
    mockParams = { id: 'p1' };
    r.getPlan.mockResolvedValue(PLAN);
    r.joinPlan.mockResolvedValue({ id: 's1' });
    await render(<PlanScreen />);
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Fri' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Take a regular seat' }));
    expect(r.joinPlan).toHaveBeenCalledWith('p1', 1, [1, 2, 3, 4]);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/trips'));
  });
});

describe('<TripsScreen />', () => {
  test('lists coming trips and regular seats', async () => {
    r.listMyBookings.mockResolvedValue([
      { id: 'b1', seats: 2, status: 'confirmed', standing_booking_id: null, ride: RIDE },
    ]);
    r.listMyRegularSeats.mockResolvedValue([
      { id: 's1', seats: 1, weekdays: [1, 3, 5], status: 'active', plan: PLAN },
    ]);
    await render(<TripsScreen />);
    expect(await screen.findByText('2 seats · Kwame · GH₵30')).toBeOnTheScreen();
    expect(screen.getByText('Mon, Wed, Fri at 06:30 · Kwame')).toBeOnTheScreen();
  });

  test('with no trips, offers to find one', async () => {
    await render(<TripsScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Find a ride' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/find');
  });
});

describe('distanceKm', () => {
  test('Madina to Accra Central is about 16 km', () => {
    expect(rider.distanceKm(5.6837, -0.1657, 5.5502, -0.2174)).toBeCloseTo(15.9, 0);
  });
});
