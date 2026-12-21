import { isAuthApiError, isAuthRetryableFetchError } from '@supabase/supabase-js';

// Turns Supabase's error messages into short, plain sentences for the screen.
// The full error stays out of the app, so nothing technical or private is shown.
export function authErrorMessage(error: unknown): string {
  if (isAuthRetryableFetchError(error) || isNetworkError(error)) {
    return 'No connection. Check your mobile data or Wi-Fi and try again.';
  }

  if (isAuthApiError(error)) {
    switch (error.code) {
      case 'otp_expired':
        return 'That code is wrong or too old. Check it, or ask for a new code.';
      case 'over_sms_send_rate_limit':
      case 'over_request_rate_limit':
        return 'Too many tries. Wait a few minutes, then try again.';
      case 'sms_send_failed':
      case 'hook_timeout':
      case 'hook_timeout_after_retry':
        return 'We could not send the SMS. Check the number and try again.';
      case 'phone_provider_disabled':
      case 'signup_disabled':
        return 'Sign-up is closed right now. Please try again later.';
      case 'validation_failed':
        return 'That number does not look right. Check it and try again.';
    }
    if (error.status === 429) {
      return 'Too many tries. Wait a few minutes, then try again.';
    }
  }

  return 'Something went wrong. Please try again.';
}

function isNetworkError(error: unknown): boolean {
  return error instanceof TypeError && /network|fetch/i.test(error.message);
}
