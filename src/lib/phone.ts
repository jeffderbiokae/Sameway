// Ghana phone numbers.
//
// People type numbers in many ways: "024 123 4567", "0241234567",
// "+233 24 123 4567" or "233241234567". Supabase needs one form, the
// international one with no spaces: "+233241234567".
//
// SameWay only accepts Ghana mobile numbers. Mobile numbers in Ghana are
// 0 + 9 digits, and the first of those 9 digits is 2 or 5 (for example 024,
// 054, 020, 050). Refusing other countries also stops people from using
// SameWay to send costly SMS to numbers abroad.

const GHANA_COUNTRY_CODE = '233';
const NATIONAL_MOBILE = /^[25]\d{8}$/;

/**
 * Turns what the person typed into "+233XXXXXXXXX", or returns null if it is
 * not a Ghana mobile number.
 */
export function toGhanaPhone(input: string): string | null {
  // Keep a leading "+" and the digits. Drop spaces, dashes, dots and brackets.
  const trimmed = input.trim();
  if (/[^\d\s()+.-]/.test(trimmed)) {
    return null;
  }
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');

  let national: string;
  if (hasPlus || digits.startsWith(GHANA_COUNTRY_CODE)) {
    if (!digits.startsWith(GHANA_COUNTRY_CODE)) {
      return null;
    }
    national = digits.slice(GHANA_COUNTRY_CODE.length);
    // Some people write "+233 024 ...". Allow the extra 0.
    if (national.length === 10 && national.startsWith('0')) {
      national = national.slice(1);
    }
  } else if (digits.length === 10 && digits.startsWith('0')) {
    national = digits.slice(1);
  } else {
    national = digits;
  }

  return NATIONAL_MOBILE.test(national) ? `+${GHANA_COUNTRY_CODE}${national}` : null;
}

/** "+233241234567" (or "233241234567", as Supabase stores it) becomes "024 123 4567", the way people in Ghana write it. */
export function formatGhanaPhone(phone: string): string {
  const national = phone.replace(/^\+?233/, '');
  if (!NATIONAL_MOBILE.test(national)) {
    return phone;
  }
  return `0${national.slice(0, 2)} ${national.slice(2, 5)} ${national.slice(5)}`;
}
