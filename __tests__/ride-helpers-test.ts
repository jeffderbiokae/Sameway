import { cedisToPesewas, formatPrice } from '@/lib/money';
import { placeById, searchPlaces } from '@/lib/places';
import { checkCarForm, checkRideForm, normalisePlate, type RideFormInput } from '@/lib/ride-form';
import { dayLabel, formatDeparture, formatWeekdays, nextDays, parseTime } from '@/lib/time';

// Saturday 2 January 2027, 07:00 in Accra.
const NOW = new Date('2027-01-02T07:00:00Z');

describe('money', () => {
  test.each([
    ['15', 1500],
    ['12.5', 1250],
    ['12.50', 1250],
    ['GH₵ 8', 800],
    ['0', 0],
    ['1,000', 100000],
  ])('%s cedis is %d pesewas', (input, pesewas) => {
    expect(cedisToPesewas(input)).toBe(pesewas);
  });

  test.each(['', 'abc', '-5', '12.345', '1000.01', '20000'])('refuses %p', (input) => {
    expect(cedisToPesewas(input)).toBeNull();
  });

  test('formats prices for people', () => {
    expect(formatPrice(1500)).toBe('GH₵15');
    expect(formatPrice(1250)).toBe('GH₵12.50');
    expect(formatPrice(5)).toBe('GH₵0.05');
    expect(formatPrice(0)).toBe('Free');
  });
});

describe('time', () => {
  test.each([
    ['6:30', '06:30'],
    ['06:30', '06:30'],
    ['0630', '06:30'],
    ['18.05', '18:05'],
  ])('reads %s as %s', (input, out) => {
    expect(parseTime(input)).toBe(out);
  });

  test.each(['24:00', '7', '12:60', 'noon', ''])('refuses %p', (input) => {
    expect(parseTime(input)).toBeNull();
  });

  test('lists days from today in Accra and names them', () => {
    const days = nextDays(3, NOW);
    expect(days).toEqual(['2027-01-02', '2027-01-03', '2027-01-04']);
    expect(days.map((d) => dayLabel(d, NOW))).toEqual(['Today', 'Tomorrow', 'Mon 4 Jan']);
    expect(formatDeparture('2027-01-04T06:30:00Z', NOW)).toBe('Mon 4 Jan, 06:30');
  });

  test('describes weekdays briefly', () => {
    expect(formatWeekdays([1, 2, 3, 4, 5])).toBe('Mon to Fri');
    expect(formatWeekdays([1, 2, 3, 4, 5, 6, 7])).toBe('Every day');
    expect(formatWeekdays([5, 1, 3])).toBe('Mon, Wed, Fri');
    expect(formatWeekdays([1, 2])).toBe('Mon, Tue');
  });
});

describe('places', () => {
  test('finds places by name or other name, ignoring case', () => {
    expect(searchPlaces('ug').map((p) => p.id)).toContain('legon');
    expect(searchPlaces('MAKOLA').map((p) => p.id)).toEqual(['accra-central']);
    expect(searchPlaces('').length).toBeGreaterThan(10);
  });

  test('every place has a unique id and a point in the Greater Accra area', () => {
    const ids = new Set(searchPlaces('').map((p) => p.id));
    expect(ids.size).toBe(searchPlaces('').length);
    for (const p of searchPlaces('')) {
      expect(p.lat).toBeGreaterThan(5.4);
      expect(p.lat).toBeLessThan(5.9);
      expect(p.lng).toBeGreaterThan(-0.5);
      expect(p.lng).toBeLessThan(0.1);
    }
  });
});

describe('checkRideForm', () => {
  const good: RideFormInput = {
    kind: 'once',
    from: placeById('madina')!,
    to: placeById('circle')!,
    date: '2027-01-02',
    time: '08:00',
    weekdays: [],
    seats: 2,
    price: '15',
    vehicleId: 'car-1',
  };

  test('accepts a complete one-off ride', () => {
    const result = checkRideForm(good, NOW);
    expect(result).toMatchObject({
      ok: true,
      value: { pricePesewas: 1500, time: '08:00', seats: 2 },
    });
    expect(result.ok && result.value.departsAt.toISOString()).toBe('2027-01-02T08:00:00.000Z');
  });

  test.each([
    [{ from: null }, 'Pick where the ride starts.'],
    [{ to: placeById('madina')! }, 'The start and end must be different places.'],
    [{ time: '8' }, 'Type the time like 06:30 or 17:45.'],
    [{ price: 'free' }, /price per seat/],
    [{ seats: null }, /how many seats/],
    [{ time: '07:10' }, /15 minutes from now/],
    [{ kind: 'regular' as const, weekdays: [] }, 'Pick the days you drive this route.'],
  ])('refuses %p', (change, message) => {
    const result = checkRideForm({ ...good, ...change }, NOW);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatch(message);
  });

  test('a regular ride may start at a time already past today', () => {
    const result = checkRideForm(
      { ...good, kind: 'regular', time: '06:00', weekdays: [1, 2, 3, 4, 5] },
      NOW,
    );
    expect(result.ok).toBe(true);
  });
});

describe('checkCarForm', () => {
  test('tidies the plate and accepts a complete car', () => {
    expect(normalisePlate(' gr 1234 - 21 ')).toBe('GR 1234-21');
    expect(
      checkCarForm({ make: 'Toyota', model: 'Vitz', colour: 'Blue', plate: 'gt 55-22', seats: 3 }),
    ).toEqual({
      ok: true,
      value: {
        make: 'Toyota',
        model: 'Vitz',
        colour: 'Blue',
        plate: 'GT 55-22',
        passenger_seats: 3,
      },
    });
  });

  test('refuses a bad plate or missing seats', () => {
    const car = { make: 'Toyota', model: 'Vitz', colour: 'Blue', plate: 'GT 55-22', seats: 3 };
    expect(checkCarForm({ ...car, plate: '#!' }).ok).toBe(false);
    expect(checkCarForm({ ...car, seats: null }).ok).toBe(false);
    expect(checkCarForm({ ...car, colour: ' ' }).ok).toBe(false);
  });
});
