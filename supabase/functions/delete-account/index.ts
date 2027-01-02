// Deletes the signed-in person's SameWay account and everything linked to
// it. The app's Account screen and the web page site/delete-account.html
// call it. Google Play asks for both ways.
//
// It takes no input: the account deleted is always the one whose sign-in
// token comes with the request. The database refuses (SW010) while the
// person still drives riders (see the account deletion migration). Open
// safety reports that involve the person are kept for 180 days first.
//
// Deployed with --no-verify-jwt so the web page's CORS check (OPTIONS, which
// carries no token) reaches this code. The token is checked here instead,
// with Supabase Auth, before anything is deleted.
//
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set by Supabase itself.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { bearerToken, corsHeaders } from './logic.ts';

Deno.serve(async (req) => {
  const cors = corsHeaders(req.headers.get('Origin'));
  const reply = (status: number, body: Record<string, unknown> = {}) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'Method not allowed' });

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return reply(500, { error: 'Not set up' });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  const token = bearerToken(req.headers.get('Authorization'));
  if (!token) return reply(401, { error: 'Sign in first' });
  const { data: userData, error: userError } = await admin.auth.getUser(token);
  const user = userData?.user;
  if (userError || !user) return reply(401, { error: 'Sign in first' });

  const { data: blockers, error: checkError } = await admin.rpc('account_deletion_blockers', {
    p_user_id: user.id,
  });
  if (checkError) return reply(500, { error: 'Could not check the account' });
  if (typeof blockers === 'number' && blockers > 0) {
    return reply(409, { code: 'SW010', rides: blockers });
  }

  // Keep a copy of open safety reports that involve this person. If the
  // delete below then fails, the copy is harmless and goes after 180 days.
  const { error: archiveError } = await admin.rpc('archive_account_reports', {
    p_user_id: user.id,
  });
  if (archiveError) return reply(500, { error: 'Could not delete the account' });

  const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
  if (deleteError) {
    console.error(`Account deletion failed: ${deleteError.message}`);
    // A rider may have booked a seat a moment ago, and the database refused.
    const { data: again } = await admin.rpc('account_deletion_blockers', { p_user_id: user.id });
    if (typeof again === 'number' && again > 0) return reply(409, { code: 'SW010', rides: again });
    return reply(500, { error: 'Could not delete the account' });
  }
  return reply(200, { deleted: true });
});
