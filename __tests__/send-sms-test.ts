import {
  ARKESEL_SEND_URL,
  SmsError,
  buildMessage,
  isGhanaMobile,
  maskPhone,
  readSettings,
  sendWithArkesel,
} from '../supabase/functions/send-sms/sms';

const settings = { apiKey: 'test-key', sender: 'SameWay', sandbox: false };

function fakeFetch(status: number, body: unknown) {
  return jest.fn(async () => new Response(JSON.stringify(body), { status })) as jest.Mock &
    typeof fetch;
}

describe('isGhanaMobile', () => {
  test('accepts Ghana mobile numbers as Supabase gives them', () => {
    expect(isGhanaMobile('233241234567')).toBe(true);
    expect(isGhanaMobile('+233551234567')).toBe(true);
  });

  test('refuses other countries and landlines', () => {
    expect(isGhanaMobile('447700900123')).toBe(false);
    expect(isGhanaMobile('15551234567')).toBe(false);
    expect(isGhanaMobile('233301234567')).toBe(false);
    expect(isGhanaMobile('2332412345678')).toBe(false);
    expect(isGhanaMobile('')).toBe(false);
  });
});

describe('buildMessage', () => {
  test('fits in one SMS and holds the code', () => {
    const message = buildMessage('123456');
    expect(message).toContain('123456');
    expect(message.length).toBeLessThanOrEqual(160);
    // Plain characters only, so phones do not split it into several SMS.
    expect(message).toMatch(/^[A-Za-z0-9 .,]+$/);
  });
});

describe('maskPhone', () => {
  test('hides the middle of the number', () => {
    expect(maskPhone('233241234567')).toBe('2332****567');
    expect(maskPhone('123')).toBe('****');
  });
});

describe('readSettings', () => {
  test('needs the API key', () => {
    expect(() => readSettings(() => undefined)).toThrow(SmsError);
  });

  test('uses SameWay as the sender by default', () => {
    expect(readSettings((n) => (n === 'ARKESEL_API_KEY' ? 'k' : undefined))).toEqual({
      apiKey: 'k',
      sender: 'SameWay',
      sandbox: false,
    });
  });

  test('refuses a sender name longer than 11 characters', () => {
    const env = (n: string) => ({ ARKESEL_API_KEY: 'k', ARKESEL_SENDER_ID: 'TwelveLetter' })[n];
    expect(() => readSettings(env)).toThrow(/1 to 11/);
  });

  test('sandbox only when set to true', () => {
    const env = (n: string) => ({ ARKESEL_API_KEY: 'k', ARKESEL_SANDBOX: 'true' })[n];
    expect(readSettings(env).sandbox).toBe(true);
  });
});

describe('sendWithArkesel', () => {
  test('sends one SMS with the API key in the header', async () => {
    const fetchFn = fakeFetch(200, { status: 'success', data: [] });
    await sendWithArkesel(settings, '233241234567', 'hello', fetchFn);

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(ARKESEL_SEND_URL);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['api-key']).toBe('test-key');
    expect(JSON.parse(init.body as string)).toEqual({
      sender: 'SameWay',
      message: 'hello',
      recipients: ['233241234567'],
    });
  });

  test('adds sandbox when testing', async () => {
    const fetchFn = fakeFetch(200, { status: 'success' });
    await sendWithArkesel({ ...settings, sandbox: true }, '+233241234567', 'hi', fetchFn);
    const body = JSON.parse((fetchFn.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(body.sandbox).toBe(true);
    expect(body.recipients).toEqual(['233241234567']);
  });

  test('fails when Arkesel refuses', async () => {
    const fetchFn = fakeFetch(401, { status: 'error', message: 'Invalid API key' });
    await expect(sendWithArkesel(settings, '233241234567', 'hi', fetchFn)).rejects.toThrow(
      /HTTP 401: Invalid API key/,
    );
  });

  test('fails when Arkesel answers 200 without success', async () => {
    const fetchFn = fakeFetch(200, { status: 'error' });
    await expect(sendWithArkesel(settings, '233241234567', 'hi', fetchFn)).rejects.toThrow(
      SmsError,
    );
  });

  test('fails when Arkesel cannot be reached', async () => {
    const fetchFn = jest.fn(async () => {
      throw new TypeError('network down');
    }) as unknown as typeof fetch;
    await expect(sendWithArkesel(settings, '233241234567', 'hi', fetchFn)).rejects.toThrow(
      /Could not reach Arkesel/,
    );
  });
});
