// Money in SameWay is stored as whole pesewas (100 pesewas = 1 cedi), so
// there are never rounding errors. People type and read cedis.

export const MAX_PRICE_PESEWAS = 100_000; // GH₵1,000, the database limit.

/**
 * "12", "12.5", "12.50" or "GH₵ 12" → 1250 pesewas. Null if it is not a price
 * from GH₵0 to GH₵1,000 with at most 2 decimal places.
 */
export function cedisToPesewas(input: string): number | null {
  const clean = input
    .replace(/gh₵|ghs|₵|cedis?/gi, '')
    .replace(/,/g, '')
    .trim();
  const match = /^(\d{1,4})(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match) return null;
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? '').padEnd(2, '0'));
  const pesewas = whole * 100 + fraction;
  return pesewas <= MAX_PRICE_PESEWAS ? pesewas : null;
}

/** 1250 → "GH₵12.50", 1200 → "GH₵12", 0 → "Free". */
export function formatPrice(pesewas: number): string {
  if (pesewas === 0) return 'Free';
  const cedis = Math.floor(pesewas / 100);
  const rest = pesewas % 100;
  const whole = cedis.toLocaleString('en-GH');
  return rest === 0 ? `GH₵${whole}` : `GH₵${whole}.${String(rest).padStart(2, '0')}`;
}
