import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import { clearCache, readCache, writeCache } from '@/lib/cache';
import { makeFetchWithRetry, REQUEST_TIMEOUT_MS } from '@/lib/network';
import { flushItems, type OutboxItem } from '@/lib/outbox';
import { useLoad } from '@/lib/use-load';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const ok = () => new Response('[]', { status: 200 });

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('fetchWithRetry', () => {
  test('tries a read again after a dropped connection', async () => {
    const base = jest
      .fn()
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValueOnce(ok());
    const f = makeFetchWithRetry(base as unknown as typeof fetch, [0, 0]);
    const response = await f('https://x/rest/v1/rides');
    expect(response.status).toBe(200);
    expect(base).toHaveBeenCalledTimes(2);
  });

  test('tries a read again when the server is briefly down, at most twice', async () => {
    const base = jest.fn().mockResolvedValue(new Response('', { status: 503 }));
    const f = makeFetchWithRetry(base as unknown as typeof fetch, [0, 0]);
    expect((await f('https://x/rest/v1/rides')).status).toBe(503);
    expect(base).toHaveBeenCalledTimes(3);
  });

  test('never repeats a write', async () => {
    const base = jest.fn().mockRejectedValue(new TypeError('Network request failed'));
    const f = makeFetchWithRetry(base as unknown as typeof fetch, [0, 0]);
    await expect(f('https://x/rest/v1/rpc/book_seat', { method: 'POST' })).rejects.toThrow();
    expect(base).toHaveBeenCalledTimes(1);
  });

  test('gives up on a request that hangs', async () => {
    jest.useFakeTimers();
    const base = jest.fn(
      (_input: unknown, init?: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const f = makeFetchWithRetry(base as unknown as typeof fetch, []);
    const result = f('https://x/rest/v1/rides').catch((e: Error) => e);
    jest.advanceTimersByTime(REQUEST_TIMEOUT_MS + 1);
    expect(((await result) as Error).message).toBe('Network request timed out');
    jest.useRealTimers();
  });
});

describe('outbox', () => {
  const item = (id: string, userId = 'u1', createdAt = new Date().toISOString()): OutboxItem => ({
    id,
    userId,
    createdAt,
    action: { kind: 'book', rideId: `ride-${id}`, seats: 1, requestId: `req-${id}`, label: id },
  });

  test('sends waiting items in order and stops while still offline', async () => {
    const run = jest
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new TypeError('Network request failed'));
    const result = await flushItems([item('a'), item('b'), item('c')], run, 'u1');
    expect(run).toHaveBeenCalledTimes(2);
    expect(result.sent).toBe(1);
    expect(result.left.map((i) => i.id)).toEqual(['b', 'c']);
  });

  test('reports a booking the server refused, such as a full ride', async () => {
    const run = jest.fn().mockRejectedValue({ code: 'SW002' });
    const result = await flushItems([item('a')], run, 'u1');
    expect(result.left).toEqual([]);
    expect(result.failures).toEqual([{ id: 'a', label: 'a', message: 'Not enough seats left.' }]);
  });

  test('never sends another person’s items, and drops items older than a day', async () => {
    const run = jest.fn().mockResolvedValue(undefined);
    const old = new Date(Date.now() - 25 * 3_600_000).toISOString();
    const result = await flushItems([item('a', 'u2'), item('b', 'u1', old)], run, 'u1');
    expect(run).not.toHaveBeenCalled();
    expect(result.failures.map((f) => f.id)).toEqual(['b']);
  });
});

describe('cache', () => {
  test('saves, reads and clears', async () => {
    await writeCache('trips:u1', [1, 2], new Date('2027-01-02T07:00:00Z'));
    await AsyncStorage.setItem('other-app-key', 'keep');
    expect(await readCache('trips:u1')).toEqual({
      data: [1, 2],
      savedAt: '2027-01-02T07:00:00.000Z',
    });
    await clearCache();
    expect(await readCache('trips:u1')).toBeNull();
    expect(await AsyncStorage.getItem('other-app-key')).toBe('keep');
  });
});

describe('useLoad with a saved copy', () => {
  function Show({ load }: { load: () => Promise<string> }) {
    const result = useLoad(load, [], { cacheKey: 'k' });
    return <Text>{`${result.data ?? 'none'} saved:${result.savedAt ? 'yes' : 'no'}`}</Text>;
  }

  test('shows the saved copy when there is no connection', async () => {
    await writeCache('k', 'old trips');
    await render(<Show load={() => Promise.reject(new TypeError('Network request failed'))} />);
    expect(await screen.findByText('old trips saved:yes')).toBeOnTheScreen();
  });

  test('replaces the saved copy with fresh data and saves it', async () => {
    await writeCache('k', 'old trips');
    await render(<Show load={() => Promise.resolve('new trips')} />);
    expect(await screen.findByText('new trips saved:no')).toBeOnTheScreen();
    await act(async () => {});
    await waitFor(async () => expect((await readCache('k'))?.data).toBe('new trips'));
  });
});

describe('<OutboxProvider />', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { OutboxProvider, useOutbox, RETRY_EVERY_MS } = require('@/lib/outbox');

  function AddButton() {
    const outbox = useOutbox();
    return (
      <Text
        onPress={() => outbox.add({ kind: 'cancel', bookingId: 'b1', label: 'Cancel seat' })}
      >{`waiting:${outbox.pending.length}`}</Text>
    );
  }

  test('tries again on a timer while the phone still says it is online', async () => {
    jest.useFakeTimers();
    const run = jest
      .fn()
      .mockRejectedValueOnce(new TypeError('Network request timed out'))
      .mockResolvedValue(undefined);
    await render(
      <OutboxProvider userId="u1" run={run}>
        <AddButton />
      </OutboxProvider>,
    );
    const { fireEvent } = jest.requireActual('@testing-library/react-native');
    await fireEvent.press(await screen.findByText('waiting:0'));
    expect(await screen.findByText('waiting:1')).toBeOnTheScreen();
    await act(async () => {
      jest.advanceTimersByTime(RETRY_EVERY_MS);
    });
    await act(async () => {
      jest.advanceTimersByTime(RETRY_EVERY_MS);
    });
    expect(await screen.findByText('waiting:0')).toBeOnTheScreen();
    expect(run).toHaveBeenCalledTimes(2);
    jest.useRealTimers();
  });
});
