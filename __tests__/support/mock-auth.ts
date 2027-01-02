// A stand-in for useAuth(), so screen tests never talk to Supabase.
export function makeAuth(overrides: Record<string, unknown> = {}) {
  return {
    isLoading: false,
    session: null,
    displayName: null,
    ageGroup: 'adult',
    sendCode: jest.fn(async () => {}),
    verifyCode: jest.fn(async () => {}),
    saveName: jest.fn(async () => {}),
    saveAgeGroup: jest.fn(async () => {}),
    signOut: jest.fn(async () => {}),
    ...overrides,
  };
}
