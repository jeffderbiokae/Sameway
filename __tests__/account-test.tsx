import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';

import AccountScreen from '@/app/account';
import { deleteMyAccount, RidesStillBookedError } from '@/lib/account';
import { PRIVACY_URL } from '@/lib/links';
import { bearerToken, corsHeaders, WEB_ORIGIN } from '../supabase/functions/delete-account/logic';

import { makeAuth } from './support/mock-auth';

const mockInvoke = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: { functions: { invoke: (...args: unknown[]) => mockInvoke(...args) } },
}));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

let mockAuth = makeAuth();
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual('@/lib/auth'),
  useAuth: () => mockAuth,
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth = makeAuth({
    session: { user: { id: 'u1', phone: '233241234567' } },
    displayName: 'Ama',
  });
});

function conflict(rides: number) {
  return {
    data: null,
    error: { context: { status: 409, json: async () => ({ code: 'SW010', rides }) } },
  };
}

describe('deleteMyAccount', () => {
  test('calls the delete-account function', async () => {
    mockInvoke.mockResolvedValueOnce({ data: { deleted: true }, error: null });
    await deleteMyAccount();
    expect(mockInvoke).toHaveBeenCalledWith('delete-account', { body: {} });
  });

  test('an account that is already gone counts as deleted', async () => {
    mockInvoke.mockResolvedValueOnce({ data: null, error: { context: { status: 401 } } });
    await expect(deleteMyAccount()).resolves.toBeUndefined();
  });

  test('says how many rides still have riders', async () => {
    mockInvoke.mockResolvedValueOnce(conflict(2));
    await expect(deleteMyAccount()).rejects.toEqual(new RidesStillBookedError(2));
  });
});

describe('<AccountScreen />', () => {
  test('shows the account and opens the privacy policy', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await render(<AccountScreen />);
    expect(screen.getByText('Name: Ama')).toBeTruthy();
    expect(screen.getByText('Phone: 024 123 4567')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Privacy policy' }));
    expect(open).toHaveBeenCalledWith(PRIVACY_URL);
  });

  test('asks once more, then deletes and signs out', async () => {
    mockInvoke.mockResolvedValueOnce({ data: { deleted: true }, error: null });
    await render(<AccountScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
    expect(mockInvoke).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Yes, delete my account' }));
    await waitFor(() => expect(mockAuth.signOut).toHaveBeenCalled());
  });

  test('"No, keep my account" deletes nothing', async () => {
    await render(<AccountScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
    await fireEvent.press(screen.getByRole('button', { name: 'No, keep my account' }));
    expect(screen.getByRole('button', { name: 'Delete my account' })).toBeTruthy();
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  test('a driver with booked riders is told to cancel first, and stays signed in', async () => {
    mockInvoke.mockResolvedValueOnce(conflict(1));
    await render(<AccountScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Yes, delete my account' }));
    expect(await screen.findByText(/Cancel the ride or end the regular ride first/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Go to my rides' })).toBeTruthy();
    expect(mockAuth.signOut).not.toHaveBeenCalled();
  });

  test('another failure keeps the account and says so', async () => {
    mockInvoke.mockResolvedValueOnce({ data: null, error: { context: { status: 500 } } });
    await render(<AccountScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Delete my account' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Yes, delete my account' }));
    expect(await screen.findByText(/could not be deleted/)).toBeTruthy();
    expect(mockAuth.signOut).not.toHaveBeenCalled();
  });
});

describe('delete-account function helpers', () => {
  test('only the SameWay web page gets CORS headers', () => {
    expect(corsHeaders(WEB_ORIGIN)['Access-Control-Allow-Origin']).toBe(WEB_ORIGIN);
    expect(corsHeaders('https://evil.example')).toEqual({});
    expect(corsHeaders(null)).toEqual({});
  });

  test('reads the bearer token', () => {
    expect(bearerToken('Bearer abc.def')).toBe('abc.def');
    expect(bearerToken('abc')).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });
});
