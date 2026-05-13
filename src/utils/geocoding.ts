/**
 * Geocoding utilities for address and airport code lookup
 */

// Simple airport code to coordinates mapping (subset of major airports)
const AIRPORT_COORDINATES: Record<string, [number, number]> = {
  // US Airports
  'ORD': [41.9786, -87.9048], // Chicago O'Hare [lat, lng]
  'LAX': [33.9425, -118.4085], // Los Angeles [lat, lng]
  'JFK': [40.6413, -73.7781], // New York JFK [lat, lng]
  'SFO': [37.7749, -122.4194], // San Francisco [lat, lng]
  'MIA': [25.7932, -80.2906], // Miami [lat, lng]
  'SEA': [47.4502, -122.3093], // Seattle [lat, lng]
  'BOS': [42.3601, -71.0589], // Boston [lat, lng]
  'DEN': [39.7392, -104.6737], // Denver [lat, lng]
  'DFW': [32.8998, -97.0381], // Dallas/Fort Worth [lat, lng]
  'ATL': [33.7490, -84.4281], // Atlanta [lat, lng]
  'DCA': [38.8512, -77.0402], // Ronald Reagan Washington National [lat, lng]
  'IAD': [38.9531, -77.4565], // Washington Dulles [lat, lng]
  'BWI': [39.1754, -76.6684], // Baltimore/Washington [lat, lng]
  'EWR': [40.6895, -74.1745], // Newark Liberty [lat, lng]
  'LGA': [40.7769, -73.8740], // New York LaGuardia [lat, lng]
  'PHL': [39.8744, -75.2424], // Philadelphia [lat, lng]

  // International Airports
  'LHR': [51.4775, -0.4543], // London Heathrow [lat, lng]
  'CDG': [48.8566, 2.3708], // Paris Charles de Gaulle [lat, lng]
  'FRA': [50.1109, 8.6821], // Frankfurt [lat, lng]
  'AMS': [52.3676, 4.9041], // Amsterdam [lat, lng]
  'NRT': [35.6895, 139.6917], // Tokyo Narita [lat, lng]
  'HND': [35.6895, 139.6917], // Tokyo Haneda [lat, lng]
  'ICN': [37.5665, 126.9780], // Seoul Incheon [lat, lng]
  'PEK': [39.9042, 116.4074], // Beijing [lat, lng]
  'HKG': [22.3193, 114.1694], // Hong Kong [lat, lng]
  'SIN': [1.3521, 103.8198], // Singapore [lat, lng]
}

/**
 * Geocode an address using Nominatim (OpenStreetMap)
 */
export async function geocodeAddress(address: string): Promise<[number, number] | null> {
  try {
    const encodedAddress = encodeURIComponent(address)
    const response = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&q=${encodedAddress}&limit=1`,
      {
        headers: {
          'User-Agent': 'BorderTrack/1.0'
        }
      }
    )

    if (!response.ok) {
      throw new Error(`Geocoding failed: ${response.status}`)
    }

    const data = await response.json()

    if (data && data.length > 0) {
      const { lat, lon } = data[0]
      const latitude = parseFloat(lat)
      const longitude = parseFloat(lon)
      
      // Validate coordinates are reasonable
      if (latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180) {
        return [latitude, longitude]
      }
    }

    return null
  } catch (error) {
    console.error('Geocoding error:', error)
    return null
  }
}

/**
 * Get coordinates for an airport code
 * First checks hardcoded list, then tries API for unknown codes
 */
export async function getAirportCoordinates(code: string): Promise<[number, number] | null> {
  const upperCode = code.toUpperCase().trim()
  
  // Check hardcoded list first
  if (AIRPORT_COORDINATES[upperCode]) {
    return AIRPORT_COORDINATES[upperCode]
  }

  // Try API lookup for airports not in hardcoded list
  try {
    // Try multiple search patterns for better results
    const searchQueries = [
      `${upperCode} airport`,
      `${upperCode} international airport`,
      `airport ${upperCode}`
    ]

    for (const query of searchQueries) {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=1&featuretype=airport`,
        {
          headers: {
            'User-Agent': 'BorderTrack/1.0'
          }
        }
      )

      if (!response.ok) continue

      const results = await response.json()
      if (results.length > 0) {
        const { lat, lon } = results[0]
        // Validate coordinates are reasonable (not in ocean, etc.)
        const latitude = parseFloat(lat)
        const longitude = parseFloat(lon)
        
        // Basic validation: latitude between -90 and 90, longitude between -180 and 180
        if (latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180) {
          return [latitude, longitude]
        }
      }
    }
  } catch (error) {
    console.error('Airport API lookup failed:', error)
  }

  return null
}

/**
 * Geocode either an address or airport code
 */
export async function geocodeLocation(input: string, isAirport: boolean = false): Promise<[number, number] | null> {
  if (isAirport) {
    return await getAirportCoordinates(input.trim())
  } else {
    return await geocodeAddress(input)
  }
}
