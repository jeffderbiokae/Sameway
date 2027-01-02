import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';

import AgeScreen from '@/app/age';
import GuardianScreen from '@/app/guardian';
import SafetyScreen from '@/app/safety';
import * as safety from '@/lib/safety';
import {
  buildBookingMessage,
  buildCodeMessage,
  formatAccraTime,
  makeCode,
  parseRequest,
} from '../supabase/functions/guardian/logic';

import { makeAuth } from './support/mock-auth';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useFocusEffect: jest.fn(),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/safety', () => ({
  ...jest.requireActual('@/lib/safety'),
  getGuardianStatus: jest.fn(),
  sendGuardianCode: jest.fn(),
  verifyGuardianCode: jest.fn(),
  sendReport: jest.fn(),
}));

let mockAuth = makeAuth();
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual('@/lib/auth'),
  useAuth: () => mockAuth,
}));

const s = jest.mocked(safety);

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  mockAuth = makeAuth({ session: { user: { id: 'u1' } } });
});

describe('<AgeScreen />', () => {
  test('saves the answer', async () => {
    await render(<AgeScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'No, I am under 18' }));
    expect(mockAuth.saveAgeGroup).toHaveBeenCalledWith('minor');
  });
});

describe('<GuardianScreen />', () => {
  test('sends a code to the parent in +233 form, then checks the code', async () => {
    s.getGuardianStatus.mockResolvedValueOnce(null);
    s.getGuardianStatus.mockResolvedValueOnce({
      phone_hint: '+233241****67',
      approved: false,
      code_waiting: true,
    });
    s.getGuardianStatus.mockResolvedValueOnce({
      phone_hint: '+233241****67',
      approved: true,
      code_waiting: false,
    });
    s.verifyGuardianCode.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    await render(<GuardianScreen />);
    await fireEvent.changeText(
      await screen.findByLabelText('Parent or guardian’s mobile number'),
      '024 123 4567',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Send code to my parent' }));
    expect(s.sendGuardianCode).toHaveBeenCalledWith('+233241234567');

    await fireEvent.changeText(await screen.findByLabelText('Code from your parent'), '000000');
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/wrong/);
    await fireEvent.changeText(screen.getByLabelText('Code from your parent'), '123456');
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('Approved')).toBeOnTheScreen();
  });

  test('says when too many codes were sent', async () => {
    s.getGuardianStatus.mockResolvedValue(null);
    s.sendGuardianCode.mockRejectedValue(new safety.SmsLimitError('x'));
    await render(<GuardianScreen />);
    await fireEvent.changeText(
      await screen.findByLabelText('Parent or guardian’s mobile number'),
      '0241234567',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Send code to my parent' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Wait an hour/);
  });
});

describe('<SafetyScreen />', () => {
  test('calls emergency numbers and sends a report about a ride', async () => {
    mockParams = { rideId: 'r1' };
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await render(<SafetyScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Call 112: All emergencies' }));
    expect(open).toHaveBeenCalledWith('tel:112');

    await fireEvent.changeText(screen.getByLabelText('What happened?'), 'Driver was very late');
    await fireEvent.press(screen.getByRole('button', { name: 'Send report' }));
    expect(s.sendReport).toHaveBeenCalledWith('Driver was very late', 'r1');
    await waitFor(() =>
      expect(screen.getByText('Thank you. The SameWay team will look at it.')).toBeOnTheScreen(),
    );
  });
});

describe('trip sharing text', () => {
  test('names the route, time, driver and car', () => {
    expect(
      safety.tripShareText({
        riderName: 'Ama',
        driverName: 'Kwame',
        origin: 'Madina',
        destination: 'Circle',
        departsAt: '2030-01-07T06:30:00Z',
        car: { colour: 'Silver', make: 'Toyota', model: 'Corolla', plate: 'GR 1234-21' },
      }),
    ).toBe(
      'Ama is riding with SameWay: Madina to Circle, Mon 7 Jan, 06:30 (Accra time). Driver: Kwame. The car is a Silver Toyota Corolla, plate GR 1234-21.',
    );
  });
});

describe('guardian function logic', () => {
  test('accepts only the two actions with valid values', () => {
    expect(parseRequest({ action: 'send-code', phone: '+233241234567' })).toEqual({
      action: 'send-code',
      phone: '+233241234567',
    });
    expect(parseRequest({ action: 'send-code', phone: '+447700900123' })).toBeNull();
    expect(parseRequest({ action: 'notify-booking', bookingId: 'not-a-uuid' })).toBeNull();
    expect(parseRequest({ action: 'delete-all' })).toBeNull();
    expect(parseRequest(null)).toBeNull();
  });

  test('makes 6-digit codes', () => {
    expect(makeCode((a) => a.fill(42))).toBe('000042');
    expect(makeCode((a) => a.fill(4_294_967_295))).toBe('967295');
  });

  test('builds plain SMS texts and strips odd characters from names', () => {
    expect(buildCodeMessage('Kojo<script>', '123456')).toBe(
      'SameWay: Kojoscript asks you, as parent or guardian, to let them book shared rides. If you agree, give them this code: 123456. If not, ignore this SMS.',
    );
    expect(formatAccraTime('2027-01-04T06:30:00Z')).toBe('Mon 4 Jan 06:30');
    expect(
      buildBookingMessage({
        rider_name: 'Kojo',
        driver_name: 'Kwame',
        origin_name: 'Madina',
        destination_name: 'Circle',
        departs_at: '2027-01-04T06:30:00Z',
        car: 'Silver Toyota Corolla, GR 1234-21',
      }),
    ).toBe(
      'SameWay: Kojo booked a seat with Kwame, Mon 4 Jan 06:30, Madina to Circle. Car: Silver Toyota Corolla, GR 1234-21.',
    );
  });
});

describe('notifyGuardian', () => {
  test('tries once more when the first call fails, and never throws', async () => {
    const invoke = jest
      .fn()
      .mockResolvedValueOnce({ error: new Error('502') })
      .mockResolvedValueOnce({ error: null });
    const { supabase } = jest.requireMock('@/lib/supabase');
    supabase.functions = { invoke };
    const { notifyGuardian } = jest.requireActual('@/lib/safety');
    await notifyGuardian('regular', 's1', 0);
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(invoke).toHaveBeenLastCalledWith('guardian', {
      body: { action: 'notify-regular', standingBookingId: 's1' },
    });
  });
});

describe('guardian messages keep user text harmless', () => {
  test('place names lose digits and links', () => {
    const { buildBookingMessage: build } = jest.requireActual(
      '../supabase/functions/guardian/logic',
    );
    const text = build({
      rider_name: 'Kojo',
      driver_name: 'Kwame',
      origin_name: 'Pay 0241234567 now http://x.y',
      destination_name: 'Circle',
      departs_at: '2027-01-04T06:30:00Z',
      car: 'Silver Toyota, GR 1234-21',
    });
    expect(text).not.toMatch(/0241234567|:\/\/|x\.y/);
    expect(text).toContain('GR 1234-21');
  });
});
