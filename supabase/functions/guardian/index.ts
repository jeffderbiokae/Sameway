// The app calls this function for parent approval of riders under 18:
//   { action: 'send-code', phone }      text a 6-digit code to the parent
//   { action: 'notify-booking', bookingId }  text the parent about a booking
//   { action: 'notify-regular', standingBookingId }  ... about a regular seat
//
// Only signed-in users can call it (Supabase checks the sign-in token).
// The database decides everything else: who is under 18, how many codes
// an hour, and that a booking notice goes out once, for the caller's own
// booking. This function only makes the code and sends the SMS.
//
// Secrets (Supabase dashboard > Edge Functions > Secrets), the same as
// send-sms: ARKESEL_API_KEY, optional ARKESEL_SENDER_ID and ARKESEL_SANDBOX.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set by Supabase itself.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { maskPhone, readSettings, sendWithArkesel } from '../send-sms/sms.ts';
import {
  buildBookingMessage,
  buildCodeMessage,
  buildRegularMessage,
  makeCode,
  parseRequest,
} from './logic.ts';

function reply(status: number, body: Record<string, unknown> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return reply(500, { error: 'Not set up' });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // Who is asking. Supabase has already checked the token is valid.
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: userData, error: userError } = await admin.auth.getUser(token);
  const user = userData?.user;
  if (userError || !user) return reply(401, { error: 'Sign in first' });

  let request: ReturnType<typeof parseRequest>;
  try {
    request = parseRequest(await req.json());
  } catch {
    request = null;
  }
  if (!request) return reply(400, { error: 'Bad request' });

  let settings: ReturnType<typeof readSettings>;
  try {
    settings = readSettings((name) => Deno.env.get(name));
  } catch (error) {
    console.error(`SMS is not set up: ${String(error)}`);
    return reply(500, { error: 'SMS is not set up' });
  }

  if (request.action === 'send-code') {
    const code = makeCode((a) => crypto.getRandomValues(a));
    const { data: stored, error } = await admin.rpc('store_guardian_code', {
      p_rider_id: user.id,
      p_phone: request.phone,
      p_code: code,
    });
    if (error) return reply(400, { error: 'Only riders under 18 need a parent to approve' });
    if (stored !== true) return reply(429, { error: 'Too many codes. Try again in an hour.' });

    const { data: profile } = await admin
      .from('profiles')
      .select('display_name')
      .eq('id', user.id)
      .maybeSingle();
    try {
      await sendWithArkesel(settings, request.phone, buildCodeMessage(profile?.display_name, code));
    } catch (e) {
      console.error(`Parent code SMS to ${maskPhone(request.phone)} failed: ${String(e)}`);
      // Forget the code so it does not count, and the rider can try again.
      await admin.rpc('release_guardian_code', { p_rider_id: user.id });
      return reply(502, { error: 'Could not send the SMS' });
    }
    return reply(200, { sent: true });
  }

  // A notice to the parent about a booking or a regular seat, once each.
  const isBooking = request.action === 'notify-booking';
  const id = request.action === 'notify-booking' ? request.bookingId : request.standingBookingId;
  const { data: rows, error } = isBooking
    ? await admin.rpc('claim_guardian_booking_notice', { p_rider_id: user.id, p_booking_id: id })
    : await admin.rpc('claim_guardian_regular_notice', {
        p_rider_id: user.id,
        p_standing_booking_id: id,
      });
  if (error) return reply(500, { error: 'Could not check the booking' });
  const notice = Array.isArray(rows) ? rows[0] : null;
  // Nothing to send: not an under-18, not their own, or already sent.
  if (!notice) return reply(200, { sent: false });
  try {
    await sendWithArkesel(
      settings,
      notice.guardian_phone,
      isBooking ? buildBookingMessage(notice) : buildRegularMessage(notice),
    );
  } catch (e) {
    console.error(`Parent notice to ${maskPhone(notice.guardian_phone)} failed: ${String(e)}`);
    // Let the app try again later.
    await admin.rpc('release_guardian_notice', {
      p_kind: isBooking ? 'booking' : 'regular',
      p_id: id,
    });
    return reply(502, { error: 'Could not send the SMS' });
  }
  return reply(200, { sent: true });
});
