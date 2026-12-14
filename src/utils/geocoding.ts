/**
 * Geocoding utilities for address and airport code lookup
 *
 * Nominatim's usage policy forbids autocomplete-style querying, so these
 * functions must only be called on an explicit user action (button / Enter),
 * never on keystrokes.
 */

type Coord = [number, number]

/**
 * Airport code to coordinates (subset of major airports).
 * Coordinates are the airport itself, not the city it serves.
 */
const AIRPORT_COORDINATES: Record<string, { coords: Coord; name: string }> = {
  // US Airports
  ORD: { coords: [41.9786, -87.9048], name: "Chicago O'Hare International Airport" },
  LAX: { coords: [33.9416, -118.4085], name: 'Los Angeles International Airport' },
  JFK: { coords: [40.6413, -73.7781], name: 'John F. Kennedy International Airport' },
  SFO: { coords: [37.6213, -122.3790], name: 'San Francisco International Airport' },
  MIA: { coords: [25.7959, -80.2870], name: 'Miami International Airport' },
  SEA: { coords: [47.4502, -122.3088], name: 'Seattle–Tacoma International Airport' },
  BOS: { coords: [42.3656, -71.0096], name: 'Boston Logan International Airport' },
  DEN: { coords: [39.8561, -104.6737], name: 'Denver International Airport' },
  DFW: { coords: [32.8998, -97.0403], name: 'Dallas/Fort Worth International Airport' },
  ATL: { coords: [33.6407, -84.4277], name: 'Hartsfield–Jackson Atlanta International Airport' },
  DCA: { coords: [38.8512, -77.0402], name: 'Ronald Reagan Washington National Airport' },
  IAD: { coords: [38.9531, -77.4565], name: 'Washington Dulles International Airport' },
  BWI: { coords: [39.1774, -76.6684], name: 'Baltimore/Washington International Airport' },
  EWR: { coords: [40.6895, -74.1745], name: 'Newark Liberty International Airport' },
  LGA: { coords: [40.7769, -73.8740], name: 'LaGuardia Airport' },
  PHL: { coords: [39.8744, -75.2424], name: 'Philadelphia International Airport' },

  // International Airports
  LHR: { coords: [51.4700, -0.4543], name: 'London Heathrow Airport' },
  CDG: { coords: [49.0097, 2.5479], name: 'Paris Charles de Gaulle Airport' },
  FRA: { coords: [50.0379, 8.5622], name: 'Frankfurt Airport' },
  AMS: { coords: [52.3105, 4.7683], name: 'Amsterdam Airport Schiphol' },
  NRT: { coords: [35.7720, 140.3929], name: 'Narita International Airport' },
  HND: { coords: [35.5494, 139.7798], name: 'Tokyo Haneda Airport' },
  ICN: { coords: [37.4602, 126.4407], name: 'Incheon International Airport' },
  PEK: { coords: [40.0799, 116.6031], name: 'Beijing Capital International Airport' },
  HKG: { coords: [22.3080, 113.9185], name: 'Hong Kong International Airport' },
  SIN: { coords: [1.3644, 103.9915], name: 'Singapore Changi Airport' },
}

export interface PlaceCandidate {
  name: string // Short name, e.g. "Denver International Airport" or "50 Revere Ct"
  address: string // Full description from the geocoder
  coords: Coord
}

/**
 * Returns the IATA code if the text looks like one ("den", "DEN", "DEN airport").
 */
export function parseAirportCode(text: string): string | undefined {
  const match = text.trim().match(/^([A-Za-z]{3})(\s+(international\s+)?airport)?$/i)
  return match ? match[1].toUpperCase() : undefined
}

export function getKnownAirport(code: string): PlaceCandidate | undefined {
  const upperCode = code.trim().toUpperCase()
  const airport = AIRPORT_COORDINATES[upperCode]
  if (!airport) return undefined
  return { name: upperCode, address: airport.name, coords: airport.coords }
}

interface NominatimResult {
  lat: string
  lon: string
  name?: string
  display_name: string
}

async function nominatimSearch(query: string, limit: number): Promise<PlaceCandidate[]> {
  const response = await fetch(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(query)}&limit=${limit}`
  )
  if (!response.ok) {
    throw new Error(`Geocoding failed: ${response.status}`)
  }

  const results: NominatimResult[] = await response.json()
  return results
    .map(result => {
      const latitude = parseFloat(result.lat)
      const longitude = parseFloat(result.lon)
      // Street addresses come back as "6515, Wydown Boulevard, ..." with no name.
      const [first = '', second = ''] = result.display_name.split(',').map(part => part.trim())
      const fallbackName = /^\d+[a-z]?$/i.test(first) && second ? `${first} ${second}` : first
      return {
        name: result.name?.trim() || fallbackName,
        address: result.display_name,
        coords: [latitude, longitude] as Coord,
      }
    })
    .filter(candidate => (
      Number.isFinite(candidate.coords[0]) &&
      Number.isFinite(candidate.coords[1]) &&
      Math.abs(candidate.coords[0]) <= 90 &&
      Math.abs(candidate.coords[1]) <= 180
    ))
}

/**
 * Search for up to `limit` candidate places for the user to choose from.
 * Airport codes resolve from the built-in table first.
 * Throws on network/HTTP failure so the caller can tell "no results" from "offline".
 */
export async function searchPlaceCandidates(
  query: string,
  { preferAirport = false, limit = 3 }: { preferAirport?: boolean; limit?: number } = {}
): Promise<PlaceCandidate[]> {
  const trimmed = query.trim()
  if (!trimmed) return []

  const airportCode = parseAirportCode(trimmed)
  if (airportCode) {
    const known = getKnownAirport(airportCode)
    if (known) return [known]
  }

  if (airportCode || preferAirport) {
    const airportResults = await nominatimSearch(
      airportCode ? `${airportCode} airport` : `${trimmed} airport`,
      limit
    )
    if (airportResults.length > 0) {
      return airportCode
        ? airportResults.map(result => ({ ...result, name: airportCode }))
        : airportResults
    }
  }

  return nominatimSearch(trimmed, limit)
}
