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
]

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
