import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';

import { dataErrorMessage, isNetworkError } from '@/lib/errors';
import { onReconnect } from '@/lib/network';

// The outbox: booking and cancelling seats when the connection drops.
//
// If "Book" or "Cancel" cannot reach SameWay, the request is saved on the
// phone and sent again, with the same request id, as soon as the connection
// is back (or the app is opened again). The database treats a repeat of the
// same request as the same booking, so nothing is ever done twice.
//
// The outbox belongs to one signed-in person and is emptied at sign-out.

const STORAGE_KEY = 'sameway-outbox:v1';
// Keep trying for a day at most; after that a ride has left anyway.
const MAX_AGE_MS = 24 * 3_600_000;
// While anything waits, try again this often. A weak signal can fail a
// request while the phone still says it is online, so a reconnect alone
// is not enough to wake the outbox.
export const RETRY_EVERY_MS = 20_000;

export type OutboxAction =
  | { kind: 'book'; rideId: string; seats: number; requestId: string; label: string }
  | { kind: 'cancel'; bookingId: string; label: string };

export type OutboxItem = { id: string; userId: string; createdAt: string; action: OutboxAction };
export type OutboxFailure = { id: string; label: string; message: string };

export type Runner = (action: OutboxAction) => Promise<void>;

type Outbox = {
  pending: OutboxItem[];
  failures: OutboxFailure[];
  add: (action: OutboxAction) => Promise<void>;
  dismissFailure: (id: string) => void;
  /** Called after items were sent, so screens can load fresh data. */
  sentCount: number;
};

const OutboxContext = createContext<Outbox | null>(null);

async function readItems(): Promise<OutboxItem[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as OutboxItem[]) : [];
  } catch {
    return [];
  }
}

async function saveItems(items: OutboxItem[]) {
  try {
    if (items.length === 0) await AsyncStorage.removeItem(STORAGE_KEY);
    else await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // If the phone is full, the item stays in memory until the app closes.
  }
}

export async function clearOutbox() {
  await saveItems([]);
}

/**
 * Sends each item in order. Stops at the first one that still cannot reach
 * the server. Items the server refuses (for example the ride is now full)
 * are removed and reported.
 */
export async function flushItems(
  items: OutboxItem[],
  run: Runner,
  userId: string,
  now: Date = new Date(),
): Promise<{ left: OutboxItem[]; failures: OutboxFailure[]; sent: number }> {
  const left: OutboxItem[] = [];
  const failures: OutboxFailure[] = [];
  let sent = 0;
  let offline = false;
  for (const item of items) {
    // Another person's leftovers are never sent with this person's sign-in.
    if (item.userId !== userId) continue;
    if (now.getTime() - new Date(item.createdAt).getTime() > MAX_AGE_MS) {
      failures.push({
        id: item.id,
        label: item.action.label,
        message: 'Not sent: no connection for a whole day.',
      });
      continue;
    }
    if (offline) {
      left.push(item);
      continue;
    }
    try {
      await run(item.action);
      sent++;
    } catch (error) {
      if (isNetworkError(error)) {
        offline = true;
        left.push(item);
      } else {
        failures.push({ id: item.id, label: item.action.label, message: dataErrorMessage(error) });
      }
    }
  }
  return { left, failures, sent };
}

export function OutboxProvider({
  userId,
  run,
  children,
}: {
  userId: string | null;
  run: Runner;
  children: ReactNode;
}) {
  const [pending, setPending] = useState<OutboxItem[]>([]);
  const [failures, setFailures] = useState<OutboxFailure[]>([]);
  const [sentCount, setSentCount] = useState(0);
  const busy = useRef(false);
  const items = useRef<OutboxItem[]>([]);
  // The person the outbox currently belongs to. A send that finishes after
  // sign-out must not write the last person's items back.
  const owner = useRef(userId);
  useEffect(() => {
    owner.current = userId;
  }, [userId]);

  const flush = useCallback(async () => {
    if (!userId || busy.current) return;
    busy.current = true;
    try {
      const batch = items.current;
      const result = await flushItems(batch, run, userId);
      if (owner.current !== userId) return;
      // Remove what was sent or refused; keep anything added meanwhile.
      const keep = new Set(result.left.map((i) => i.id));
      const done = new Set(batch.filter((i) => !keep.has(i.id)).map((i) => i.id));
      items.current = items.current.filter((i) => !done.has(i.id));
      await saveItems(items.current);
      setPending(items.current);
      if (result.failures.length) setFailures((f) => [...f, ...result.failures]);
      if (result.sent) setSentCount((c) => c + result.sent);
    } finally {
      busy.current = false;
    }
  }, [userId, run]);

  // Load what was waiting from last time, then try to send it.
  useEffect(() => {
    let active = true;
    readItems().then((saved) => {
      if (!active) return;
      items.current = userId ? saved.filter((i) => i.userId === userId) : [];
      setPending(items.current);
      void flush();
    });
    return () => {
      active = false;
    };
  }, [userId, flush]);

  const waiting = pending.length > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void flush(), RETRY_EVERY_MS);
    return () => clearInterval(timer);
  }, [waiting, flush]);

  useEffect(() => {
    const stopNet = onReconnect(() => void flush());
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void flush();
    });
    return () => {
      stopNet();
      sub.remove();
    };
  }, [flush]);

  const add = useCallback(
    async (action: OutboxAction) => {
      if (!userId) return;
      const item: OutboxItem = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        userId,
        createdAt: new Date().toISOString(),
        action,
      };
      items.current = [...items.current, item];
      await saveItems(items.current);
      setPending(items.current);
    },
    [userId],
  );

  const dismissFailure = useCallback(
    (id: string) => setFailures((f) => f.filter((x) => x.id !== id)),
    [],
  );

  const value = useMemo(
    () => ({ pending, failures, add, dismissFailure, sentCount }),
    [pending, failures, add, dismissFailure, sentCount],
  );
  return <OutboxContext value={value}>{children}</OutboxContext>;
}

export function useOutbox(): Outbox {
  const value = use(OutboxContext);
  if (!value) throw new Error('useOutbox must be used inside <OutboxProvider>');
  return value;
}
