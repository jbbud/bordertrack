/**
 * Travel Logic Custom Hook
 * Core business logic for managing and calculating travel data
 */

import { useMemo } from 'react'
import { TravelEntry, Location, LocationStats } from '../types/travel'
import { calculateDurationMinutes, getElapsedMinutes } from '../utils/timeCalc'
import { getLocationDisplayName } from '../utils/locations'

interface UseTravelLogicResult {
  currentLocation: Location | null
  currentLocationDurationMinutes: number
  allEntries: TravelEntry[]
  locationStats: LocationStats[]
  totalEntries: number
  hasHistory: boolean
}

/**
 * Custom hook that encapsulates all travel tracking logic
 * @param entries - Array of all travel entries from database
 * @returns Object containing computed values and statistics
 */
export function useTravelLogic(entries: TravelEntry[]): UseTravelLogicResult {
  // Determine current location (from most recent entry)
  const currentLocation = useMemo(() => {
    if (entries.length === 0) return null
    const lastEntry = entries[entries.length - 1]
    return lastEntry.location
  }, [entries])

  // Calculate elapsed time in current location
  const currentLocationDurationMinutes = useMemo(() => {
    if (entries.length === 0) return 0
    const lastEntry = entries[entries.length - 1]
    return getElapsedMinutes(lastEntry.timestamp)
  }, [entries])

  // Calculate aggregated stats per location
  const locationStats = useMemo(() => {
    const statsMap = new Map<string, LocationStats>()

    // Iterate through entries and calculate durations between consecutive crossings
    for (let i = 0; i < entries.length - 1; i++) {
      const currentEntry = entries[i]
      const nextEntry = entries[i + 1]

      // Duration spent in current location (until next crossing)
      const durationMinutes = calculateDurationMinutes(
        currentEntry.timestamp,
        nextEntry.timestamp
      )

      const locationKey = getLocationDisplayName(currentEntry.location)

      if (statsMap.has(locationKey)) {
        const stat = statsMap.get(locationKey)!
        stat.totalMinutes += durationMinutes
        stat.count += 1
      } else {
        statsMap.set(locationKey, {
          location: currentEntry.location,
          totalMinutes: durationMinutes,
          count: 1,
        })
      }
    }

    // Add current location (time accumulated since last entry until now)
    if (entries.length > 0) {
      const lastEntry = entries[entries.length - 1]
      const locationKey = getLocationDisplayName(lastEntry.location)
      const currentDuration = getElapsedMinutes(lastEntry.timestamp)

      if (statsMap.has(locationKey)) {
        const stat = statsMap.get(locationKey)!
        stat.totalMinutes += currentDuration
        stat.count += 1
      } else {
        statsMap.set(locationKey, {
          location: lastEntry.location,
          totalMinutes: currentDuration,
          count: 1,
        })
      }
    }

    // Convert map to sorted array (descending by time spent)
    return Array.from(statsMap.values()).sort(
      (a, b) => b.totalMinutes - a.totalMinutes
    )
  }, [entries])

  return {
    currentLocation,
    currentLocationDurationMinutes,
    allEntries: entries,
    locationStats,
    totalEntries: entries.length,
    hasHistory: entries.length > 0,
  }
}
