import NetInfo, { useNetInfo } from '@react-native-community/netinfo';

// Working on a slow or patchy mobile connection.
//
// Every request to Supabase goes through fetchWithRetry:
//   - it gives up after REQUEST_TIMEOUT_MS instead of spinning for ever;
//   - reads (GET) are tried again up to twice, after 1 and then 3 seconds,
//     when the network drops or the server is briefly unavailable.
// Writes (POST, PATCH, DELETE) are never repeated here, because repeating
// them could do something twice. Bookings have their own safe retry (see
// outbox.ts), which sends the same request id again.

export const REQUEST_TIMEOUT_MS = 15_000;
const RETRY_DELAYS_MS = [1_000, 3_000];
const RETRY_STATUSES = new Set([502, 503, 504]);

type Fetch = typeof fetch;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function method(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return init.method.toUpperCase();
  if (typeof Request !== 'undefined' && input instanceof Request) return input.method.toUpperCase();
  return 'GET';
}

async function withTimeout(base: Fetch, input: RequestInfo | URL, init?: RequestInit) {
  const controller = new AbortController();
  // Also stop if the caller cancels.
  const outer = init?.signal;
  const onAbort = () => controller.abort();
  outer?.addEventListener('abort', onAbort);
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await base(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted && !outer?.aborted) {
      throw new TypeError('Network request timed out');
    }
    throw error;
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onAbort);
  }
}

export function makeFetchWithRetry(base: Fetch = fetch, delays = RETRY_DELAYS_MS): Fetch {
  return async (input, init) => {
    const isRead = ['GET', 'HEAD'].includes(method(input, init));
    for (let attempt = 0; ; attempt++) {
      const canRetry = isRead && attempt < delays.length && !init?.signal?.aborted;
      try {
        const response = await withTimeout(base, input, init);
        if (canRetry && RETRY_STATUSES.has(response.status)) {
          await wait(delays[attempt]!);
          continue;
        }
        return response;
      } catch (error) {
        if (!canRetry) throw error;
        await wait(delays[attempt]!);
      }
    }
  };
}

export const fetchWithRetry = makeFetchWithRetry();

/** False only when the phone is sure it has no connection. */
export function useOnline(): boolean {
  const state = useNetInfo();
  return state.isConnected !== false && state.isInternetReachable !== false;
}

/** Calls `onBack` each time the connection comes back. Returns a stop function. */
export function onReconnect(onBack: () => void): () => void {
  let wasOnline = true;
  return NetInfo.addEventListener((state) => {
    const online = state.isConnected !== false && state.isInternetReachable !== false;
    if (online && !wasOnline) onBack();
    wasOnline = online;
  });
}
