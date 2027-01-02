// The parts of the delete-account function that do not depend on Deno, so
// the normal app tests (npm test) can check them. index.ts wires them up.

// The web page where people can delete their account without the app
// (site/delete-account.html, published with GitHub Pages). Browsers may call
// this function only from there. The phone app sends no Origin, so it is
// not affected.
export const WEB_ORIGIN = 'https://jeffderbiokae.github.io';

/** Headers that let the web page call this function. */
export function corsHeaders(origin: string | null): Record<string, string> {
  if (origin !== WEB_ORIGIN) return {};
  return {
    'Access-Control-Allow-Origin': WEB_ORIGIN,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

/** The sign-in token from an "Authorization: Bearer ..." header, or null. */
export function bearerToken(header: string | null): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? '');
  return match?.[1] ?? null;
}
