// The parts of the send-sms function that do not depend on Deno, so the
// normal app tests (npm test) can check them. index.ts wires them together.

export const ARKESEL_SEND_URL = 'https://sms.arkesel.com/api/v2/sms/send';
// Arkesel refuses sender names longer than 11 characters.
export const SENDER_MAX_LENGTH = 11;
// Supabase waits about 5 seconds for this function, then gives up or tries
// again (which could send a second SMS). Give up on Arkesel before that.
const REQUEST_TIMEOUT_MS = 4_000;

/**
 * Supabase gives the phone number without the "+", for example
 * "233241234567". Only Ghana mobile numbers may get a code. This stops
 * anyone from making SameWay pay for SMS to other countries.
 */
export function isGhanaMobile(phone: string): boolean {
  return /^\+?233[25]\d{8}$/.test(phone);
}

/** Plain letters only, so the SMS fits in one message (160 characters). */
export function buildMessage(otp: string): string {
  return `Your SameWay code is ${otp}. Do not share it. SameWay staff will never ask for it.`;
}

/** Hides most of a number for logs: "233241234567" becomes "2332****567". */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 8) return '****';
  return `${digits.slice(0, 4)}****${digits.slice(-3)}`;
}

export type ArkeselSettings = {
  apiKey: string;
  sender: string;
  /** True while testing: Arkesel accepts the request but sends nothing and charges nothing. */
  sandbox: boolean;
};

export class SmsError extends Error {}

export function readSettings(env: (name: string) => string | undefined): ArkeselSettings {
  const apiKey = env('ARKESEL_API_KEY');
  const sender = env('ARKESEL_SENDER_ID') ?? 'SameWay';
  if (!apiKey) {
    throw new SmsError('ARKESEL_API_KEY is not set');
  }
  if (sender.length === 0 || sender.length > SENDER_MAX_LENGTH) {
    throw new SmsError(`ARKESEL_SENDER_ID must be 1 to ${SENDER_MAX_LENGTH} characters`);
  }
  return { apiKey, sender, sandbox: env('ARKESEL_SANDBOX') === 'true' };
}

/** Asks Arkesel to send one SMS. Throws SmsError if it did not accept it. */
export async function sendWithArkesel(
  settings: ArkeselSettings,
  phone: string,
  message: string,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  let response: Response;
  try {
    response = await fetchFn(ARKESEL_SEND_URL, {
      method: 'POST',
      headers: { 'api-key': settings.apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sender: settings.sender,
        message,
        recipients: [phone.replace(/^\+/, '')],
        ...(settings.sandbox ? { sandbox: true } : {}),
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new SmsError(`Could not reach Arkesel: ${String(error)}`);
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Not JSON. Handled below.
  }
  const status = (body as { status?: unknown } | null)?.status;
  if (!response.ok || status !== 'success') {
    const detail = (body as { message?: unknown } | null)?.message;
    throw new SmsError(
      `Arkesel refused the SMS (HTTP ${response.status}${typeof detail === 'string' ? `: ${detail}` : ''})`,
    );
  }
}
