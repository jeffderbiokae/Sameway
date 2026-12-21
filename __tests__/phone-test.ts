import { formatGhanaPhone, toGhanaPhone } from '@/lib/phone';

describe('toGhanaPhone', () => {
  test.each([
    ['0241234567', '+233241234567'],
    ['024 123 4567', '+233241234567'],
    ['024-123-4567', '+233241234567'],
    ['+233 24 123 4567', '+233241234567'],
    ['233241234567', '+233241234567'],
    ['+233 024 123 4567', '+233241234567'],
    ['241234567', '+233241234567'],
    ['0551234567', '+233551234567'],
    ['  0201234567  ', '+233201234567'],
  ])('accepts %p', (input, expected) => {
    expect(toGhanaPhone(input)).toBe(expected);
  });

  test.each([
    '',
    '024123456', // too short
    '02412345678', // too long
    '0301234567', // landline (starts 03)
    '+44 7700 900123', // UK
    '+1 555 123 4567', // US
    '+2330241234567x',
    '024 123 456a',
    '00233241234567',
  ])('refuses %p', (input) => {
    expect(toGhanaPhone(input)).toBeNull();
  });
});

describe('formatGhanaPhone', () => {
  test('writes a number the way people in Ghana do', () => {
    expect(formatGhanaPhone('+233241234567')).toBe('024 123 4567');
  });

  test('also works without the plus, as Supabase stores it', () => {
    expect(formatGhanaPhone('233241234567')).toBe('024 123 4567');
  });

  test('leaves other numbers alone', () => {
    expect(formatGhanaPhone('+447700900123')).toBe('+447700900123');
  });
});
