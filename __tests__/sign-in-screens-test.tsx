import { AuthApiError } from '@supabase/supabase-js';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router as mockRouter } from 'expo-router';

import CodeScreen from '@/app/code';
import WelcomeScreen from '@/app/index';
import NameScreen from '@/app/name';
import PhoneScreen from '@/app/phone';

import { makeAuth } from './support/mock-auth';

let mockParams: Record<string, string | string[]> = {};
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => mockParams,
}));

// The real Supabase connection is never made in tests.
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

let mockAuth = makeAuth();
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual('@/lib/auth'),
  useAuth: () => mockAuth,
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth = makeAuth();
  mockParams = {};
});

describe('<WelcomeScreen />', () => {
  test('shows the app name and opens the phone step', async () => {
    await render(<WelcomeScreen />);
    expect(screen.getByRole('header')).toHaveTextContent('SameWay');
    expect(screen.getByText('Share the ride. Share the cost.')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Start with your phone number' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/phone');
  });
});

describe('<PhoneScreen />', () => {
  test('refuses a number that is not a Ghana mobile', async () => {
    await render(<PhoneScreen />);
    await fireEvent.changeText(screen.getByLabelText('Ghana mobile number'), '+44 7700 900123');
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));

    expect(screen.getByRole('alert')).toHaveTextContent(/Ghana mobile number/);
    expect(mockAuth.sendCode).not.toHaveBeenCalled();
  });

  test('sends the code to the number in +233 form and moves on', async () => {
    await render(<PhoneScreen />);
    await fireEvent.changeText(screen.getByLabelText('Ghana mobile number'), '024 123 4567');
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));

    expect(mockAuth.sendCode).toHaveBeenCalledWith('+233241234567');
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/code',
      params: { phone: '+233241234567' },
    });
  });

  test('shows a plain message when sending fails', async () => {
    mockAuth.sendCode.mockRejectedValueOnce(
      new AuthApiError('rate', 429, 'over_sms_send_rate_limit'),
    );
    await render(<PhoneScreen />);
    await fireEvent.changeText(screen.getByLabelText('Ghana mobile number'), '0241234567');
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));

    expect(screen.getByRole('alert')).toHaveTextContent(/Too many tries/);
    expect(mockRouter.push).not.toHaveBeenCalled();
  });
});

describe('<CodeScreen />', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockParams = { phone: '+233241234567' };
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  test('shows the number and checks the code once 6 digits are typed', async () => {
    await render(<CodeScreen />);
    expect(screen.getByText(/024 123 4567/)).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByLabelText('Code from the SMS'), '123 456');
    expect(mockAuth.verifyCode).toHaveBeenCalledWith('+233241234567', '123456');
  });

  test('asks for all 6 digits before checking', async () => {
    await render(<CodeScreen />);
    await fireEvent.changeText(screen.getByLabelText('Code from the SMS'), '123');
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));

    expect(screen.getByRole('alert')).toHaveTextContent(/6 numbers/);
    expect(mockAuth.verifyCode).not.toHaveBeenCalled();
  });

  test('shows a message for a wrong code', async () => {
    mockAuth.verifyCode.mockRejectedValueOnce(new AuthApiError('expired', 403, 'otp_expired'));
    await render(<CodeScreen />);
    await fireEvent.changeText(screen.getByLabelText('Code from the SMS'), '000000');

    expect(screen.getByRole('alert')).toHaveTextContent(/wrong or too old/);
  });

  test('lets the person ask for a new code only after 60 seconds', async () => {
    await render(<CodeScreen />);
    const waiting = screen.getByRole('button', { name: /Send a new code in 60 s/ });
    expect(waiting).toBeDisabled();

    for (let i = 0; i < 60; i++) {
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
    }
    await fireEvent.press(screen.getByRole('button', { name: 'Send a new code' }));
    expect(mockAuth.sendCode).toHaveBeenCalledWith('+233241234567');
    expect(screen.getByText('We sent a new code.')).toBeOnTheScreen();
  });

  test('checks a code only once, even if Continue is pressed during the check', async () => {
    let finish = () => {};
    mockAuth.verifyCode.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    await render(<CodeScreen />);
    await fireEvent.changeText(screen.getByLabelText('Code from the SMS'), '123456');
    await fireEvent.changeText(screen.getByLabelText('Code from the SMS'), '123456');
    await act(async () => finish());

    expect(mockAuth.verifyCode).toHaveBeenCalledTimes(1);
  });

  test('copes with a link that gives the number twice', async () => {
    mockParams = { phone: ['+233241234567', 'x'] };
    await render(<CodeScreen />);
    expect(screen.getByText(/024 123 4567/)).toBeOnTheScreen();
  });

  test('refuses a link with a bad number', async () => {
    mockParams = { phone: '+15551234567' };
    await render(<CodeScreen />);
    expect(screen.getByText('The phone number is missing.')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Code from the SMS')).toBeNull();
  });
});

describe('<NameScreen />', () => {
  test('asks for a name before saving', async () => {
    await render(<NameScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Type your name.');
    expect(mockAuth.saveName).not.toHaveBeenCalled();
  });

  test('saves the name', async () => {
    await render(<NameScreen />);
    await fireEvent.changeText(screen.getByLabelText('Your name'), 'Ama');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(mockAuth.saveName).toHaveBeenCalledWith('Ama');
  });
});
