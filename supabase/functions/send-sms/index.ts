// Supabase calls this function each time someone asks for a sign-in code.
// Supabase makes the code; this function only delivers it through Arkesel,
// a Ghana SMS company that costs much less per SMS than Twilio.
//
// Set up once (see docs/sms-setup.md):
//   - Supabase dashboard > Authentication > Auth Hooks > Send SMS hook,
//     pointing at this function. Supabase signs every call with a secret.
//   - Edge function secrets: SEND_SMS_HOOK_SECRET, ARKESEL_API_KEY and
//     (optional) ARKESEL_SENDER_ID, ARKESEL_SANDBOX.
//
// Calls that are not signed with the hook secret are refused, so nobody else
// can use this function to send SMS.
import { Webhook } from 'npm:standardwebhooks@1.0.0';

import { buildMessage, isGhanaMobile, maskPhone, readSettings, sendWithArkesel } from './sms.ts';

type HookPayload = { user: { phone?: string }; sms: { otp: string } };

function reply(status: number, message?: string): Response {
  const body = message ? { error: { http_code: status, message } } : {};
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return reply(405, 'Method not allowed');
  }

  const hookSecret = Deno.env.get('SEND_SMS_HOOK_SECRET');
  if (!hookSecret) {
    console.error('SEND_SMS_HOOK_SECRET is not set');
    return reply(500, 'SMS is not set up');
  }

  let payload: HookPayload;
  try {
    const wh = new Webhook(hookSecret.replace('v1,whsec_', ''));
    payload = wh.verify(await req.text(), Object.fromEntries(req.headers)) as HookPayload;
  } catch {
    return reply(401, 'Invalid signature');
  }

  const phone = payload.user?.phone ?? '';
  const otp = payload.sms?.otp ?? '';
  if (!isGhanaMobile(phone)) {
    console.warn(`Refused a code for a number outside Ghana: ${maskPhone(phone)}`);
    return reply(400, 'SameWay only sends codes to Ghana mobile numbers.');
  }
  if (!/^\d{4,10}$/.test(otp)) {
    return reply(400, 'Bad code');
  }

  try {
    const settings = readSettings((name) => Deno.env.get(name));
    await sendWithArkesel(settings, phone, buildMessage(otp));
  } catch (error) {
    // Never log the code itself.
    console.error(`SMS to ${maskPhone(phone)} failed: ${String(error)}`);
    return reply(502, 'Could not send the SMS');
  }

  return reply(200);
});
