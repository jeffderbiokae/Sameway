import { screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { makeAuth } from './support/mock-auth';

// Checks which screen people land on, signed in or not.

// The real Supabase connection is never made in tests.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

let mockAuth = makeAuth();
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual('@/lib/auth'),
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => mockAuth,
}));

const session = { user: { id: 'u1', phone: '233241234567' } };

async function open(path = '/') {
  const { default: RootLayout } = jest.requireActual('@/app/_layout');
  await renderRouter(
    {
      _layout: RootLayout,
      index: jest.requireActual('@/app/index').default,
      phone: jest.requireActual('@/app/phone').default,
      code: jest.requireActual('@/app/code').default,
      name: jest.requireActual('@/app/name').default,
      home: jest.requireActual('@/app/home').default,
      age: jest.requireActual('@/app/age').default,
    },
    { initialUrl: path },
  );
}

test('signed out: the welcome screen', async () => {
  mockAuth = makeAuth();
  await open();
  expect(screen.getByText('Share the ride. Share the cost.')).toBeOnTheScreen();
});

test('signed out: the home screen cannot be opened', async () => {
  mockAuth = makeAuth();
  await open('/home');
  expect(screen.queryByText(/Hello/)).toBeNull();
});

test('new account with no name: asks for a name', async () => {
  mockAuth = makeAuth({ session, displayName: '' });
  await open();
  expect(screen.getByText('What should people call you?')).toBeOnTheScreen();
});

test('signed in with a name: the home screen', async () => {
  mockAuth = makeAuth({ session, displayName: 'Ama' });
  await open();
  expect(screen.getByText('Hello, Ama')).toBeOnTheScreen();
  expect(screen.getByText('Signed in with 024 123 4567.')).toBeOnTheScreen();
});

test('signed in but the name could not load (no connection): the home screen', async () => {
  mockAuth = makeAuth({ session, displayName: null });
  await open();
  expect(screen.getByText('Hello')).toBeOnTheScreen();
});

test('while loading: a spinner, no screens', async () => {
  mockAuth = makeAuth({ isLoading: true });
  await open();
  expect(screen.getByLabelText('Loading')).toBeOnTheScreen();
});

test('signed in with a name but no age answer: asks for the age once', async () => {
  mockAuth = makeAuth({ session, displayName: 'Ama', ageGroup: null });
  await open();
  expect(screen.getByText('Are you 18 or older?')).toBeOnTheScreen();
});
