import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router as mockRouter } from 'expo-router';

import AddCarScreen from '@/app/add-car';
import DriveScreen from '@/app/drive';
import PostRideScreen from '@/app/post-ride';
import * as driver from '@/lib/driver';
import { dataErrorMessage } from '@/lib/errors';

import { makeAuth } from './support/mock-auth';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useFocusEffect: jest.fn(),
  useLocalSearchParams: () => ({}),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/driver');

const mockAuth = makeAuth({ session: { user: { id: 'u1', phone: '233241234567' } } });
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual('@/lib/auth'),
  useAuth: () => mockAuth,
}));

const d = jest.mocked(driver);
const CAR = {
  id: 'car-1',
  make: 'Toyota',
  model: 'Corolla',
  colour: 'Silver',
  plate: 'GR 1234-21',
  passenger_seats: 3,
};

beforeEach(async () => {
  jest.clearAllMocks();
  await jest.requireActual('@/lib/cache').clearCache();
  d.listMyVehicles.mockResolvedValue([CAR]);
  d.listMyRides.mockResolvedValue([]);
  d.listMyPlans.mockResolvedValue([]);
  d.listRidersOnRides.mockResolvedValue([]);
});

describe('<DriveScreen />', () => {
  test('someone not yet a driver can ask to drive', async () => {
    d.getDriverStatus.mockResolvedValueOnce({ approved: false, request: null });
    d.getDriverStatus.mockResolvedValueOnce({
      approved: false,
      request: { status: 'pending', usual_route: 'Madina to Circle' },
    });
    await render(<DriveScreen />);
    await fireEvent.changeText(
      await screen.findByLabelText('Where do you usually drive?'),
      'Madina to Circle',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Ask to drive' }));
    expect(d.sendDriverRequest).toHaveBeenCalledWith('u1', 'Madina to Circle');
    expect(await screen.findByText('Request sent')).toBeOnTheScreen();
  });

  test('an approved driver sees their rides with who booked', async () => {
    d.getDriverStatus.mockResolvedValue({ approved: true, request: null });
    d.listMyRides.mockResolvedValue([
      {
        id: 'r1',
        plan_id: null,
        origin_name: 'Madina',
        destination_name: 'Circle',
        departs_at: '2030-01-07T06:30:00Z',
        seats_offered: 3,
        seats_booked: 2,
        price_per_seat_pesewas: 1500,
        status: 'scheduled',
        trip_started_at: null,
        riders_picked_up_at: null,
      },
    ]);
    d.listRidersOnRides.mockResolvedValue([
      { id: 'b1', ride_id: 'r1', seats: 2, rider: { display_name: 'Ama' } },
    ]);
    await render(<DriveScreen />);
    expect(await screen.findByText('2 of 3 seats booked: Ama (2)')).toBeOnTheScreen();
    expect(screen.getByText('Silver Toyota Corolla')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Post a ride' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/post-ride');
  });

  test('an approved driver with no car is asked to add one', async () => {
    d.getDriverStatus.mockResolvedValue({ approved: true, request: null });
    d.listMyVehicles.mockResolvedValue([]);
    await render(<DriveScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Add a car' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/add-car');
  });

  test('offline with a saved copy: shows the saved cars and rides', async () => {
    const { writeCache } = jest.requireActual('@/lib/cache');
    await writeCache('driver-status:u1', { approved: true, request: null });
    await writeCache('drive:u1', { cars: [CAR], rides: [], plans: [], riders: [] });
    const offline = new TypeError('Network request failed');
    d.getDriverStatus.mockRejectedValue(offline);
    d.listMyVehicles.mockRejectedValue(offline);
    await render(<DriveScreen />);
    expect(await screen.findByText('Silver Toyota Corolla')).toBeOnTheScreen();
    expect(screen.getByText(/^Saved copy from/)).toBeOnTheScreen();
  });

  test('shows a plain message when offline', async () => {
    d.getDriverStatus.mockRejectedValue(new TypeError('Network request failed'));
    await render(<DriveScreen />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/No connection/);
  });
});

describe('<AddCarScreen />', () => {
  test('saves a car with a tidy plate, then goes back', async () => {
    await render(<AddCarScreen />);
    await fireEvent.changeText(screen.getByLabelText('Make'), 'Toyota');
    await fireEvent.changeText(screen.getByLabelText('Model'), 'Vitz');
    await fireEvent.changeText(screen.getByLabelText('Colour'), 'Blue');
    await fireEvent.changeText(screen.getByLabelText('Number plate'), 'gt 55 - 22');
    await fireEvent.press(screen.getByRole('radio', { name: '3' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save car' }));
    expect(d.addVehicle).toHaveBeenCalledWith('u1', {
      make: 'Toyota',
      model: 'Vitz',
      colour: 'Blue',
      plate: 'GT 55-22',
      passenger_seats: 3,
    });
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  });
});

describe('<PostRideScreen />', () => {
  async function fillRoute() {
    await fireEvent.changeText(await screen.findByLabelText('From'), 'madina');
    await fireEvent.press(screen.getByRole('button', { name: 'From: Madina' }));
    await fireEvent.changeText(screen.getByLabelText('To'), 'circle');
    await fireEvent.press(screen.getByRole('button', { name: 'To: Circle' }));
    await fireEvent.changeText(screen.getByLabelText('Time you leave (Accra time)'), '6:30');
    await fireEvent.press(screen.getByRole('radio', { name: '2' }));
    await fireEvent.changeText(screen.getByLabelText('Price per seat in cedis'), '15');
  }

  test('posts a regular weekday ride by default', async () => {
    await render(<PostRideScreen />);
    await fillRoute();
    await fireEvent.press(screen.getByRole('button', { name: 'Post ride' }));
    expect(d.postPlan).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({
        vehicleId: 'car-1',
        time: '06:30',
        weekdays: [1, 2, 3, 4, 5],
        seats: 2,
        pricePesewas: 1500,
        from: expect.objectContaining({ id: 'madina' }),
        to: expect.objectContaining({ id: 'circle' }),
      }),
    );
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
  });

  test('only offers as many seats as the car has', async () => {
    await render(<PostRideScreen />);
    await screen.findByLabelText('From');
    expect(
      screen.getAllByRole('radio', { name: /^[0-9]$/ }).map((r) => r.props.accessibilityLabel),
    ).toEqual(['1', '2', '3']);
  });

  test('says what is missing instead of posting', async () => {
    await render(<PostRideScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Post ride' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Pick where the ride starts.');
    expect(d.postPlan).not.toHaveBeenCalled();
  });
});

describe('dataErrorMessage', () => {
  test('shows database rule messages written for people, hides the rest', () => {
    expect(
      dataErrorMessage({ code: '23514', message: 'More seats offered than this car has' }),
    ).toBe('More seats offered than this car has.');
    expect(dataErrorMessage({ code: '23514', message: 'new row violates check "x"' })).toMatch(
      /not allowed/,
    );
    expect(dataErrorMessage({ code: 'SW002' })).toBe('Not enough seats left.');
    expect(dataErrorMessage(new Error('boom'))).toBe('Something went wrong. Please try again.');
  });
});
