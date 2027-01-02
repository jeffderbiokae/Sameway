import AsyncStorage from '@react-native-async-storage/async-storage';

// A saved copy of what each screen last loaded, so the app still shows
// your trips and rides with no connection. Everything is stored in the
// app's private storage on the phone and deleted at sign-out, so the next
// person to use a shared phone sees nothing of yours.

const PREFIX = 'sameway-cache:v1:';

export type Cached<T> = { data: T; savedAt: string };

export async function readCache<T>(key: string): Promise<Cached<T> | null> {
  try {
    const raw = await AsyncStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as Cached<T>) : null;
  } catch {
    return null;
  }
}

export async function writeCache<T>(key: string, data: T, now: Date = new Date()): Promise<void> {
  try {
    await AsyncStorage.setItem(PREFIX + key, JSON.stringify({ data, savedAt: now.toISOString() }));
  } catch {
    // A full phone must not stop the app working.
  }
}

export async function clearCache(): Promise<void> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    await AsyncStorage.multiRemove(keys.filter((k) => k.startsWith(PREFIX)));
  } catch {
    // Nothing more to do.
  }
}
