import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js';

import { authErrorMessage } from '@/lib/auth-errors';

describe('authErrorMessage', () => {
  test('no connection', () => {
    expect(authErrorMessage(new AuthRetryableFetchError('Failed to fetch', 0))).toMatch(
      /No connection/,
    );
    expect(authErrorMessage(new TypeError('Network request failed'))).toMatch(/No connection/);
  });

  test('wrong or old code', () => {
    expect(authErrorMessage(new AuthApiError('Token has expired', 403, 'otp_expired'))).toMatch(
      /wrong or too old/,
    );
  });

  test('too many tries', () => {
    expect(authErrorMessage(new AuthApiError('rate', 429, 'over_sms_send_rate_limit'))).toMatch(
      /Too many tries/,
    );
    expect(authErrorMessage(new AuthApiError('rate', 429, undefined))).toMatch(/Too many tries/);
  });

  test('SMS could not be sent', () => {
    expect(authErrorMessage(new AuthApiError('hook', 500, 'sms_send_failed'))).toMatch(
      /could not send the SMS/,
    );
  });

  test('anything else gets a plain message with no technical detail', () => {
    const message = authErrorMessage(new Error('secret internal detail'));
    expect(message).toBe('Something went wrong. Please try again.');
  });
});
