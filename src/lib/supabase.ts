import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import { fetchWithRetry } from '@/lib/network';

// The connection to SameWay's Supabase project.
//
// The two values come from the .env file (see .env.example). Both are safe
// in the app: the publishable key can only do what the database rules allow.
// Never put the secret key here.
const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!url || !publishableKey) {
  throw new Error(
    'SameWay cannot find its Supabase settings. Copy .env.example to .env, ' +
      'fill in the two values, then stop and start the app again.',
  );
}

if (publishableKey.startsWith('sb_secret_')) {
  throw new Error(
    'The .env file holds the Supabase SECRET key. Replace it with the ' +
      'publishable key (it starts with sb_publishable_), then make a new ' +
      'secret key in the Supabase dashboard, because this one is no longer safe.',
  );
}

export const supabase = createClient(url, publishableKey, {
  // Time limits and safe retries for a weak mobile connection (network.ts).
  global: { fetch: fetchWithRetry },
  auth: {
    // Keeps people signed in after they close the app. The session is
    // stored in the app's private storage on the phone.
    ...(Platform.OS !== 'web' ? { storage: AsyncStorage } : {}),
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Refresh the sign-in only while the app is open, to save battery and data.
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      supabase.auth.startAutoRefresh();
    } else {
      supabase.auth.stopAutoRefresh();
    }
  });
}
