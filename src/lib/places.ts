// Pickup and drop-off points in and around Accra.
//
// SameWay uses named places instead of a map, so posting and finding a ride
// needs almost no data. Each place has a point near a spot everyone knows
// (a junction, market or school gate). Riders who search only ever see the
// point rounded to about 1 km; riders with a seat see the exact one.
//
// The points are close but not surveyed. Check each one on a map before the
// pilot and fix it here. To add a place, add a line: keep ids short, lower
// case and never change an id once riders use it.

export type Place = {
  id: string;
  name: string;
  /** Other names people use, so a search for "UG" finds Legon. */
  aliases?: string[];
  lat: number;
  lng: number;
};

export const PLACES: readonly Place[] = [
  { id: 'accra-central', name: 'Accra Central', aliases: ['Makola'], lat: 5.5502, lng: -0.2174 },
  { id: 'achimota', name: 'Achimota', aliases: ['Achimota Mall'], lat: 5.6275, lng: -0.227 },
  { id: 'adenta', name: 'Adenta', aliases: ['Adenta Barrier'], lat: 5.706, lng: -0.156 },
  { id: 'airport', name: 'Airport', aliases: ['Kotoka'], lat: 5.605, lng: -0.171 },
  { id: 'circle', name: 'Circle', aliases: ['Kwame Nkrumah Interchange'], lat: 5.57, lng: -0.214 },
  { id: 'dansoman', name: 'Dansoman', lat: 5.55, lng: -0.265 },
  { id: 'dome', name: 'Dome', lat: 5.65, lng: -0.235 },
  { id: 'east-legon', name: 'East Legon', aliases: ['A&C Mall'], lat: 5.637, lng: -0.153 },
  { id: 'haatso', name: 'Haatso', lat: 5.67, lng: -0.2 },
  { id: 'kaneshie', name: 'Kaneshie', aliases: ['Kaneshie Market'], lat: 5.569, lng: -0.237 },
  { id: 'kasoa', name: 'Kasoa', lat: 5.534, lng: -0.424 },
  { id: 'lapaz', name: 'Lapaz', lat: 5.606, lng: -0.251 },
  { id: 'legon', name: 'Legon', aliases: ['University of Ghana', 'UG'], lat: 5.6508, lng: -0.187 },
  { id: 'madina', name: 'Madina', aliases: ['Zongo Junction'], lat: 5.6837, lng: -0.1657 },
  {
    id: 'military-hospital',
    name: '37 Military Hospital',
    aliases: ['37'],
    lat: 5.587,
    lng: -0.184,
  },
  { id: 'osu', name: 'Osu', aliases: ['Oxford Street'], lat: 5.556, lng: -0.182 },
  { id: 'presec', name: 'Presec Legon', aliases: ['Presbyterian Boys'], lat: 5.659, lng: -0.179 },
  { id: 'ridge', name: 'Ridge', aliases: ['Ridge Hospital'], lat: 5.563, lng: -0.199 },
  { id: 'spintex', name: 'Spintex', aliases: ['Coca-Cola Roundabout'], lat: 5.628, lng: -0.113 },
  { id: 'tema-comm-1', name: 'Tema Community 1', aliases: ['Tema'], lat: 5.669, lng: -0.017 },
  { id: 'teshie', name: 'Teshie', lat: 5.583, lng: -0.107 },
];

/** Places whose name or other names contain the search text, A to Z. */
export function searchPlaces(query: string, places: readonly Place[] = PLACES): Place[] {
  const q = normalise(query);
  const matches = q
    ? places.filter((p) => [p.name, ...(p.aliases ?? [])].some((n) => normalise(n).includes(q)))
    : [...places];
  return matches.sort((a, b) => a.name.localeCompare(b.name));
}

export function placeById(id: string): Place | undefined {
  return PLACES.find((p) => p.id === id);
}

/** The place whose point matches, used to show a saved ride's place again. */
export function placeByName(name: string): Place | undefined {
  return PLACES.find((p) => p.name === name);
}

function normalise(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}
