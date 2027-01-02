import { cedisToPesewas } from '@/lib/money';
import type { Place } from '@/lib/places';
import { departsAt, parseTime, type Weekday } from '@/lib/time';

// Checks the "Post a ride" form before anything is sent, and says in plain
// words what to fix. The database checks everything again.

export type RideFormInput = {
  kind: 'once' | 'regular';
  from: Place | null;
  to: Place | null;
  /** "YYYY-MM-DD": the day of a one-off ride, or the first day of a regular one. */
  date: string;
  time: string;
  weekdays: readonly Weekday[];
  seats: number | null;
  price: string;
  vehicleId: string | null;
};

export type RideFormResult =
  | { ok: false; error: string }
  | {
      ok: true;
      value: {
        from: Place;
        to: Place;
        vehicleId: string;
        seats: number;
        pricePesewas: number;
        time: string;
        date: string;
        departsAt: Date;
        weekdays: readonly Weekday[];
      };
    };

// A ride must leave at least this long from now, so riders have time to book.
const MIN_LEAD_MINUTES = 15;

export function checkRideForm(input: RideFormInput, now: Date = new Date()): RideFormResult {
  if (!input.from) return { ok: false, error: 'Pick where the ride starts.' };
  if (!input.to) return { ok: false, error: 'Pick where the ride ends.' };
  if (input.from.id === input.to.id) {
    return { ok: false, error: 'The start and end must be different places.' };
  }
  if (!input.vehicleId) return { ok: false, error: 'Pick the car you will drive.' };
  const time = parseTime(input.time);
  if (!time) return { ok: false, error: 'Type the time like 06:30 or 17:45.' };
  if (!input.seats) return { ok: false, error: 'Pick how many seats riders can book.' };
  const pricePesewas = cedisToPesewas(input.price);
  if (pricePesewas === null) {
    return { ok: false, error: 'Type the price per seat in cedis, for example 15 or 12.50.' };
  }
  if (input.kind === 'regular' && input.weekdays.length === 0) {
    return { ok: false, error: 'Pick the days you drive this route.' };
  }
  const leaves = departsAt(input.date, time);
  if (input.kind === 'once' && leaves.getTime() < now.getTime() + MIN_LEAD_MINUTES * 60_000) {
    return { ok: false, error: 'Pick a time at least 15 minutes from now.' };
  }
  return {
    ok: true,
    value: {
      from: input.from,
      to: input.to,
      vehicleId: input.vehicleId,
      seats: input.seats,
      pricePesewas,
      time,
      date: input.date,
      departsAt: leaves,
      weekdays: input.weekdays,
    },
  };
}

export type CarFormInput = {
  make: string;
  model: string;
  colour: string;
  plate: string;
  seats: number | null;
};

/** "gr 1234 - 21" → "GR 1234-21". */
export function normalisePlate(input: string): string {
  return input
    .toUpperCase()
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function checkCarForm(input: CarFormInput) {
  const make = input.make.trim();
  const model = input.model.trim();
  const colour = input.colour.trim();
  const plate = normalisePlate(input.plate);
  if (!make || !model)
    return { ok: false as const, error: 'Type the make and model, like Toyota Corolla.' };
  if (!colour) return { ok: false as const, error: 'Type the colour, so riders can spot the car.' };
  if (!/^[A-Z0-9][A-Z0-9 -]{1,14}$/.test(plate)) {
    return { ok: false as const, error: 'Type the number plate like GR 1234-21.' };
  }
  if (!input.seats) return { ok: false as const, error: 'Pick how many riders fit in the car.' };
  return {
    ok: true as const,
    value: { make, model, colour, plate, passenger_seats: input.seats },
  };
}
