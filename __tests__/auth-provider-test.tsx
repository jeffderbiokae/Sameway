import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { AuthProvider, useAuth } from '@/lib/auth';

// A fake Supabase client that records what the app asks for.
const mockState = {
  session: null as null | { user: { id: string; phone: string } },
  profile: {
    data: { display_name: '' } as { display_name: string } | null,
    error: null as unknown,
  },
  listener: null as null | ((event: string, session: unknown) => void),
  updates: [] as unknown[],
};

jest.mock('@/lib/supabase', () => {
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => mockState.profile,
    update: (values: unknown) => {
      mockState.updates.push(values);
      return { eq: async () => ({ error: null }) };
    },
  };
  return {
    supabase: {
      auth: {
        getSession: async () => ({ data: { session: mockState.session } }),
        onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
          mockState.listener = cb;
          return { data: { subscription: { unsubscribe: jest.fn() } } };
        },
        signInWithOtp: jest.fn(async () => ({ error: null })),
        verifyOtp: jest.fn(async () => ({ error: null })),
        signOut: jest.fn(async () => ({ error: null })),
      },
      from: () => query,
    },
  };
});

// eslint-disable-next-line import/first
import { supabase } from '@/lib/supabase';

let auth: ReturnType<typeof useAuth>;
function Probe() {
  auth = useAuth();
  return (
    <Text>
      {auth.isLoading ? 'loading' : `ready:${auth.session ? 'in' : 'out'}:${auth.displayName}`}
    </Text>
  );
}

beforeEach(() => {
  mockState.session = null;
  mockState.profile = { data: { display_name: '' }, error: null };
  mockState.updates = [];
});

test('signed out after loading', async () => {
  await render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  expect(await screen.findByText('ready:out:null')).toBeOnTheScreen();
});

test('loads the name of the signed-in person', async () => {
  mockState.session = { user: { id: 'u1', phone: '233241234567' } };
  mockState.profile = { data: { display_name: 'Ama' }, error: null };
  await render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  expect(await screen.findByText('ready:in:Ama')).toBeOnTheScreen();
});

test('name stays unknown when the profile cannot load', async () => {
  mockState.session = { user: { id: 'u1', phone: '233241234567' } };
  mockState.profile = { data: null, error: new Error('offline') };
  await render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  expect(await screen.findByText('ready:in:null')).toBeOnTheScreen();
});

test('sends and checks codes with Supabase phone sign-in', async () => {
  await render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  await screen.findByText('ready:out:null');
  await act(() => auth.sendCode('+233241234567'));
  await act(() => auth.verifyCode('+233241234567', '123456'));

  expect(supabase.auth.signInWithOtp).toHaveBeenCalledWith({ phone: '+233241234567' });
  expect(supabase.auth.verifyOtp).toHaveBeenCalledWith({
    phone: '+233241234567',
    token: '123456',
    type: 'sms',
  });
});

test('saves a trimmed name and refuses an empty one', async () => {
  mockState.session = { user: { id: 'u1', phone: '233241234567' } };
  await render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  await screen.findByText('ready:in:');

  await expect(auth.saveName('   ')).rejects.toThrow();
  await act(() => auth.saveName('  Kofi  '));

  expect(mockState.updates).toEqual([{ display_name: 'Kofi' }]);
  expect(screen.getByText('ready:in:Kofi')).toBeOnTheScreen();
});

test('signing out only signs out this phone', async () => {
  await render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  await screen.findByText('ready:out:null');
  await act(() => auth.signOut());
  expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
});

test('follows sign-in changes from Supabase', async () => {
  await render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  await screen.findByText('ready:out:null');
  mockState.profile = { data: { display_name: 'Esi' }, error: null };
  await act(async () => {
    mockState.listener?.('SIGNED_IN', { user: { id: 'u2', phone: '233551234567' } });
  });
  expect(await screen.findByText('ready:in:Esi')).toBeOnTheScreen();
});
