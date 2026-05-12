/**
 * US States and Locations Configuration
 * Pre-defined list of all 50 US states for location selection
 */

import { Location } from '../types/travel'

/**
 * Array of all 50 US states with full names
 * Ordered alphabetically
 */
export const US_STATES = [
  'Alabama',
  'Alaska',
  'Arizona',
  'Arkansas',
  'California',
  'Colorado',
  'Connecticut',
  'Delaware',
  'Florida',
  'Georgia',
  'Hawaii',
  'Idaho',
  'Illinois',
  'Indiana',
  'Iowa',
  'Kansas',
  'Kentucky',
  'Louisiana',
  'Maine',
  'Maryland',
  'Massachusetts',
  'Michigan',
  'Minnesota',
  'Mississippi',
  'Missouri',
  'Montana',
  'Nebraska',
  'Nevada',
  'New Hampshire',
  'New Jersey',
  'New Mexico',
  'New York',
  'North Carolina',
  'North Dakota',
  'Ohio',
  'Oklahoma',
  'Oregon',
  'Pennsylvania',
  'Rhode Island',
  'South Carolina',
  'South Dakota',
  'Tennessee',
  'Texas',
  'Utah',
  'Vermont',
  'Virginia',
  'Washington',
  'West Virginia',
  'Wisconsin',
  'Wyoming',
  'District of Columbia',
  'Puerto Rico',
]

/**
 * Array of major countries (excluding USA) for international travel
 * Organized by world regions for better UX
 */
export const COUNTRIES = [
  // North America
  'Canada',
  'Mexico',
  // South America
  'Argentina',
  'Bolivia',
  'Brazil',
  'Chile',
  'Colombia',
  'Ecuador',
  'Guyana',
  'Paraguay',
  'Peru',
  'Suriname',
  'Uruguay',
  'Venezuela',
  // Caribbean
  'Antigua and Barbuda',
  'Bahamas',
  'Barbados',
  'Belize',
  'Costa Rica',
  'Cuba',
  'Dominica',
  'Dominican Republic',
  'El Salvador',
  'Grenada',
  'Guatemala',
  'Haiti',
  'Honduras',
  'Jamaica',
  'Nicaragua',
  'Panama',
  'Saint Kitts and Nevis',
  'Saint Lucia',
  'Saint Vincent and the Grenadines',
  'Trinidad and Tobago',
  // Europe
  'Albania',
  'Andorra',
  'Austria',
  'Belarus',
  'Belgium',
  'Bosnia and Herzegovina',
  'Bulgaria',
  'Croatia',
  'Czech Republic',
  'Denmark',
  'Estonia',
  'Finland',
  'France',
  'Germany',
  'Greece',
  'Hungary',
  'Iceland',
  'Ireland',
  'Italy',
  'Kosovo',
  'Latvia',
  'Liechtenstein',
  'Lithuania',
  'Luxembourg',
  'Malta',
  'Moldova',
  'Monaco',
  'Montenegro',
  'Netherlands',
  'North Macedonia',
  'Norway',
  'Poland',
  'Portugal',
  'Romania',
  'Russia',
  'San Marino',
  'Serbia',
  'Slovakia',
  'Slovenia',
  'Spain',
  'Sweden',
  'Switzerland',
  'Ukraine',
  'United Kingdom',
  'Vatican City',
  // Africa
  'Algeria',
  'Angola',
  'Benin',
  'Botswana',
  'Burkina Faso',
  'Burundi',
  'Cameroon',
  'Cape Verde',
  'Central African Republic',
  'Chad',
  'Comoros',
  'Democratic Republic of the Congo',
  'Djibouti',
  'Egypt',
  'Equatorial Guinea',
  'Eritrea',
  'Eswatini',
  'Ethiopia',
  'Gabon',
  'Gambia',
  'Ghana',
  'Guinea',
  'Guinea-Bissau',
  'Ivory Coast',
  'Kenya',
  'Lesotho',
  'Liberia',
  'Libya',
  'Madagascar',
  'Malawi',
  'Mali',
  'Mauritania',
  'Mauritius',
  'Morocco',
  'Mozambique',
  'Namibia',
  'Niger',
  'Nigeria',
  'Republic of the Congo',
  'Rwanda',
  'São Tomé and Príncipe',
  'Senegal',
  'Seychelles',
  'Sierra Leone',
  'Somalia',
  'South Africa',
  'South Sudan',
  'Sudan',
  'Tanzania',
  'Togo',
  'Tunisia',
  'Uganda',
  'Zambia',
  'Zimbabwe',
  // Middle East
  'Bahrain',
  'Cyprus',
  'Iran',
  'Iraq',
  'Israel',
  'Jordan',
  'Kuwait',
  'Lebanon',
  'Oman',
  'Qatar',
  'Saudi Arabia',
  'Syria',
  'Turkey',
  'United Arab Emirates',
  'Yemen',
  // Asia
  'Afghanistan',
  'Armenia',
  'Azerbaijan',
  'Bangladesh',
  'Bhutan',
  'Brunei',
  'Cambodia',
  'China',
  'East Timor',
  'Georgia',
  'India',
  'Indonesia',
  'Japan',
  'Kazakhstan',
  'Kyrgyzstan',
  'Laos',
  'Malaysia',
  'Maldives',
  'Mongolia',
  'Myanmar',
  'Nepal',
  'North Korea',
  'Pakistan',
  'Philippines',
  'Singapore',
  'South Korea',
  'Sri Lanka',
  'Taiwan',
  'Tajikistan',
  'Thailand',
  'Turkmenistan',
  'Uzbekistan',
  'Vietnam',
  // Oceania
  'Australia',
  'Federated States of Micronesia',
  'Fiji',
  'Kiribati',
  'Marshall Islands',
  'Nauru',
  'New Zealand',
  'Palau',
  'Papua New Guinea',
  'Samoa',
  'Solomon Islands',
  'Tonga',
  'Tuvalu',
  'Vanuatu',
]

/**
 * World regions for organizing countries
 */
export const WORLD_REGIONS = [
  'North America',
  'South America',
  'Caribbean', // Caribbean region
  'Europe',
  'Africa',
  'Middle East',
  'Asia',
  'Oceania',
] as const

export type WorldRegion = typeof WORLD_REGIONS[number]

/**
 * Mapping of countries to their world regions
 */
export const COUNTRY_REGIONS: { [country: string]: WorldRegion } = {
  // North America
  'Canada': 'North America',
  'Mexico': 'North America',
  // South America
  'Argentina': 'South America',
  'Bolivia': 'South America',
  'Brazil': 'South America',
  'Chile': 'South America',
  'Colombia': 'South America',
  'Ecuador': 'South America',
  'Guyana': 'South America',
  'Paraguay': 'South America',
  'Peru': 'South America',
  'Suriname': 'South America',
  'Uruguay': 'South America',
  'Venezuela': 'South America',
  // Caribbean
  'Antigua and Barbuda': 'Caribbean',
  'Bahamas': 'Caribbean',
  'Barbados': 'Caribbean',
  'Belize': 'Caribbean',
  'Costa Rica': 'Caribbean',
  'Cuba': 'Caribbean',
  'Dominica': 'Caribbean',
  'Dominican Republic': 'Caribbean',
  'El Salvador': 'Caribbean',
  'Grenada': 'Caribbean',
  'Guatemala': 'Caribbean',
  'Haiti': 'Caribbean',
  'Honduras': 'Caribbean',
  'Jamaica': 'Caribbean',
  'Nicaragua': 'Caribbean',
  'Panama': 'Caribbean',
  'Saint Kitts and Nevis': 'Caribbean',
  'Saint Lucia': 'Caribbean',
  'Saint Vincent and the Grenadines': 'Caribbean',
  'Trinidad and Tobago': 'Caribbean',
  // Europe
  'Albania': 'Europe',
  'Andorra': 'Europe',
  'Austria': 'Europe',
  'Belarus': 'Europe',
  'Belgium': 'Europe',
  'Bosnia and Herzegovina': 'Europe',
  'Bulgaria': 'Europe',
  'Croatia': 'Europe',
  'Czech Republic': 'Europe',
  'Denmark': 'Europe',
  'Estonia': 'Europe',
  'Finland': 'Europe',
  'France': 'Europe',
  'Germany': 'Europe',
  'Greece': 'Europe',
  'Hungary': 'Europe',
  'Iceland': 'Europe',
  'Ireland': 'Europe',
  'Italy': 'Europe',
  'Kosovo': 'Europe',
  'Latvia': 'Europe',
  'Liechtenstein': 'Europe',
  'Lithuania': 'Europe',
  'Luxembourg': 'Europe',
  'Malta': 'Europe',
  'Moldova': 'Europe',
  'Monaco': 'Europe',
  'Montenegro': 'Europe',
  'Netherlands': 'Europe',
  'North Macedonia': 'Europe',
  'Norway': 'Europe',
  'Poland': 'Europe',
  'Portugal': 'Europe',
  'Romania': 'Europe',
  'Russia': 'Europe',
  'San Marino': 'Europe',
  'Serbia': 'Europe',
  'Slovakia': 'Europe',
  'Slovenia': 'Europe',
  'Spain': 'Europe',
  'Sweden': 'Europe',
  'Switzerland': 'Europe',
  'Ukraine': 'Europe',
  'United Kingdom': 'Europe',
  'Vatican City': 'Europe',
  // Africa
  'Algeria': 'Africa',
  'Angola': 'Africa',
  'Benin': 'Africa',
  'Botswana': 'Africa',
  'Burkina Faso': 'Africa',
  'Burundi': 'Africa',
  'Cameroon': 'Africa',
  'Cape Verde': 'Africa',
  'Central African Republic': 'Africa',
  'Chad': 'Africa',
  'Comoros': 'Africa',
  'Democratic Republic of the Congo': 'Africa',
  'Djibouti': 'Africa',
  'Egypt': 'Africa',
  'Equatorial Guinea': 'Africa',
  'Eritrea': 'Africa',
  'Eswatini': 'Africa',
  'Ethiopia': 'Africa',
  'Gabon': 'Africa',
  'Gambia': 'Africa',
  'Ghana': 'Africa',
  'Guinea': 'Africa',
  'Guinea-Bissau': 'Africa',
  'Ivory Coast': 'Africa',
  'Kenya': 'Africa',
  'Lesotho': 'Africa',
  'Liberia': 'Africa',
  'Libya': 'Africa',
  'Madagascar': 'Africa',
  'Malawi': 'Africa',
  'Mali': 'Africa',
  'Mauritania': 'Africa',
  'Mauritius': 'Africa',
  'Morocco': 'Africa',
  'Mozambique': 'Africa',
  'Namibia': 'Africa',
  'Niger': 'Africa',
  'Nigeria': 'Africa',
  'Republic of the Congo': 'Africa',
  'Rwanda': 'Africa',
  'São Tomé and Príncipe': 'Africa',
  'Senegal': 'Africa',
  'Seychelles': 'Africa',
  'Sierra Leone': 'Africa',
  'Somalia': 'Africa',
  'South Africa': 'Africa',
  'South Sudan': 'Africa',
  'Sudan': 'Africa',
  'Tanzania': 'Africa',
  'Togo': 'Africa',
  'Tunisia': 'Africa',
  'Uganda': 'Africa',
  'Zambia': 'Africa',
  'Zimbabwe': 'Africa',
  // Middle East
  'Bahrain': 'Middle East',
  'Cyprus': 'Middle East',
  'Iran': 'Middle East',
  'Iraq': 'Middle East',
  'Israel': 'Middle East',
  'Jordan': 'Middle East',
  'Kuwait': 'Middle East',
  'Lebanon': 'Middle East',
  'Oman': 'Middle East',
  'Qatar': 'Middle East',
  'Saudi Arabia': 'Middle East',
  'Syria': 'Middle East',
  'Turkey': 'Middle East',
  'United Arab Emirates': 'Middle East',
  'Yemen': 'Middle East',
  // Asia
  'Afghanistan': 'Asia',
  'Armenia': 'Asia',
  'Azerbaijan': 'Asia',
  'Bangladesh': 'Asia',
  'Bhutan': 'Asia',
  'Brunei': 'Asia',
  'Cambodia': 'Asia',
  'China': 'Asia',
  'East Timor': 'Asia',
  'Georgia': 'Asia',
  'India': 'Asia',
  'Indonesia': 'Asia',
  'Japan': 'Asia',
  'Kazakhstan': 'Asia',
  'Kyrgyzstan': 'Asia',
  'Laos': 'Asia',
  'Malaysia': 'Asia',
  'Maldives': 'Asia',
  'Mongolia': 'Asia',
  'Myanmar': 'Asia',
  'Nepal': 'Asia',
  'North Korea': 'Asia',
  'Pakistan': 'Asia',
  'Philippines': 'Asia',
  'Singapore': 'Asia',
  'South Korea': 'Asia',
  'Sri Lanka': 'Asia',
  'Taiwan': 'Asia',
  'Tajikistan': 'Asia',
  'Thailand': 'Asia',
  'Turkmenistan': 'Asia',
  'Uzbekistan': 'Asia',
  'Vietnam': 'Asia',
  // Oceania
  'Australia': 'Oceania',
  'Federated States of Micronesia': 'Oceania',
  'Fiji': 'Oceania',
  'Kiribati': 'Oceania',
  'Marshall Islands': 'Oceania',
  'Nauru': 'Oceania',
  'New Zealand': 'Oceania',
  'Palau': 'Oceania',
  'Papua New Guinea': 'Oceania',
  'Samoa': 'Oceania',
  'Solomon Islands': 'Oceania',
  'Tonga': 'Oceania',
  'Tuvalu': 'Oceania',
  'Vanuatu': 'Oceania',
}

/**
 * Map of state name to official abbreviation
 */
export const STATE_ABBREVIATIONS: { [key: string]: string } = {
  'Alabama': 'AL',
  'Alaska': 'AK',
  'Arizona': 'AZ',
  'Arkansas': 'AR',
  'California': 'CA',
  'Colorado': 'CO',
  'Connecticut': 'CT',
  'Delaware': 'DE',
  'Florida': 'FL',
  'Georgia': 'GA',
  'Hawaii': 'HI',
  'Idaho': 'ID',
  'Illinois': 'IL',
  'Indiana': 'IN',
  'Iowa': 'IA',
  'Kansas': 'KS',
  'Kentucky': 'KY',
  'Louisiana': 'LA',
  'Maine': 'ME',
  'Maryland': 'MD',
  'Massachusetts': 'MA',
  'Michigan': 'MI',
  'Minnesota': 'MN',
  'Mississippi': 'MS',
  'Missouri': 'MO',
  'Montana': 'MT',
  'Nebraska': 'NE',
  'Nevada': 'NV',
  'New Hampshire': 'NH',
  'New Jersey': 'NJ',
  'New Mexico': 'NM',
  'New York': 'NY',
  'North Carolina': 'NC',
  'North Dakota': 'ND',
  'Ohio': 'OH',
  'Oklahoma': 'OK',
  'Oregon': 'OR',
  'Pennsylvania': 'PA',
  'Rhode Island': 'RI',
  'South Carolina': 'SC',
  'South Dakota': 'SD',
  'Tennessee': 'TN',
  'Texas': 'TX',
  'Utah': 'UT',
  'Vermont': 'VT',
  'Virginia': 'VA',
  'Washington': 'WA',
  'West Virginia': 'WV',
  'Wisconsin': 'WI',
  'Wyoming': 'WY',
  'District of Columbia': 'DC',
  'Puerto Rico': 'PR',
}

/**
 * Reverse map of abbreviation to state name
 */
export const ABBREVIATIONS_TO_STATE: { [key: string]: string } = Object.fromEntries(
  Object.entries(STATE_ABBREVIATIONS).map(([state, abbr]) => [abbr, state])
)

/**
 * Helper: Create a Location object for a US state
 * @param stateName - Full state name (e.g., "California")
 * @returns Location object with country set to "United States"
 */
export function createUSLocation(stateName: string): Location {
  return {
    country: 'United States',
    state: stateName,
  }
}

/**
 * Helper: Get state abbreviation from full name
 * @param stateName - Full state name
 * @returns State abbreviation or undefined if not found
 */
export function getStateAbbreviation(stateName: string): string | undefined {
  return STATE_ABBREVIATIONS[stateName]
}

/**
 * Helper: Get state full name from abbreviation
 * @param abbr - State abbreviation (e.g., "CA")
 * @returns Full state name or undefined if not found
 */
export function getStateName(abbr: string): string | undefined {
  return ABBREVIATIONS_TO_STATE[abbr]
}

/**
 * Helper: Check if a state name is valid
 * @param stateName - State name to validate
 * @returns true if valid, false otherwise
 */
export function isValidStateName(stateName: string): boolean {
  return US_STATES.includes(stateName)
}

/**
 * Helper: Format a location for display
 * @param location - Location object
 * @returns Formatted string (e.g., "California" or "California, United States")
 */
export function formatLocation(location: Location): string {
  if (location.state) {
    return `${location.state}, ${location.country}`
  }
  return location.country
}

/**
 * Helper: Get location display name (state only for US, full for international)
 * @param location - Location object
 * @returns Short display name (e.g., "California" for US states)
 */
export function getLocationDisplayName(location: Location): string {
  if (location.country === 'United States' && location.state) {
    return location.state
  }
  return location.country
}

/**
 * Helper: Get countries sorted with priority region first
 * @param priorityRegion - Region to show first (optional)
 * @returns Array of country options with priority region countries first
 */
export function getCountriesByRegion(priorityRegion?: WorldRegion): Array<{ value: string; label: string }> {
  const countriesByRegion: { [region: string]: string[] } = {}

  // Group countries by region
  COUNTRIES.forEach(country => {
    const region = COUNTRY_REGIONS[country] || 'Other'
    if (!countriesByRegion[region]) {
      countriesByRegion[region] = []
    }
    countriesByRegion[region].push(country)
  })

  // Sort countries within each region alphabetically
  Object.keys(countriesByRegion).forEach(region => {
    countriesByRegion[region].sort()
  })

  const result: Array<{ value: string; label: string }> = []

  // If priority region specified, add it first
  if (priorityRegion && countriesByRegion[priorityRegion]) {
    countriesByRegion[priorityRegion].forEach(country => {
      result.push({ value: country, label: country })
    })
    delete countriesByRegion[priorityRegion]
  }

  // Add remaining regions in the defined order
  WORLD_REGIONS.forEach(region => {
    if (countriesByRegion[region]) {
      countriesByRegion[region].forEach(country => {
        result.push({ value: country, label: country })
      })
    }
  })

  // Add any remaining countries not in defined regions
  if (countriesByRegion['Other']) {
    countriesByRegion['Other'].forEach(country => {
      result.push({ value: country, label: country })
    })
  }

  return result
}

/**
 * Helper: Get the region for a given country
 * @param country - Country name
 * @returns WorldRegion or undefined if not found
 */
export function getCountryRegion(country: string): WorldRegion | undefined {
  return COUNTRY_REGIONS[country]
}

/**
 * Helper: Get countries for a specific region
 * @param region - World region
 * @returns Array of country names in that region
 */
export function getCountriesInRegion(region: WorldRegion): string[] {
  return COUNTRIES.filter(country => COUNTRY_REGIONS[country] === region).sort()
}
