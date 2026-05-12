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
  stateStats: LocationStats[]
  countryStats: LocationStats[]
  totalEntries: number
  hasHistory: boolean
}

/**
 * Custom hook that encapsulates all travel tracking logic
 * @param entries - Array of all travel entries from database
 * @returns Object containing computed values and statistics
 */
export function useTravelLogic(entries: TravelEntry[]): UseTravelLogicResult {
  // Determine current location (from most recent BorderCross entry or ManualAdjustment that's not a duration adjustment)
  const currentLocation = useMemo(() => {
    if (entries.length === 0) return null

    // Sort entries by timestamp descending (most recent first)
    const sortedEntries = [...entries].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    )

    // Find the most recent entry that's either a BorderCross or a ManualAdjustment that's not a duration adjustment
    for (const entry of sortedEntries) {
      if (entry.type === 'BorderCross') {
        return entry.location
      }
      if (entry.type === 'ManualAdjustment' && !entry.notes?.includes('Duration adjustment')) {
        return entry.location
      }
    }

    return null
  }, [entries])

  // Calculate elapsed time in current location
  const currentLocationDurationMinutes = useMemo(() => {
    if (entries.length === 0) return 0

    // Sort entries by timestamp descending (most recent first)
    const sortedEntries = [...entries].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    )

    // Find the most recent entry that's either a BorderCross or a ManualAdjustment that's not a duration adjustment
    let currentEntry = null
    for (const entry of sortedEntries) {
      if (entry.type === 'BorderCross' || (entry.type === 'ManualAdjustment' && !entry.notes?.includes('Duration adjustment'))) {
        currentEntry = entry
        break
      }
    }

    if (!currentEntry) return 0
    return getElapsedMinutes(currentEntry.timestamp)
  }, [entries])

  // Calculate aggregated stats per location
  const locationStats = useMemo(() => {
    const statsMap = new Map<string, LocationStats>()

    // Iterate through entries and calculate durations between consecutive crossings
    for (let i = 0; i < entries.length - 1; i++) {
      const currentEntry = entries[i]
      const nextEntry = entries[i + 1]

      // Skip duration adjustment entries in consecutive calculation
      if (currentEntry.type === 'ManualAdjustment' && currentEntry.notes?.includes('Duration adjustment')) {
        continue
      }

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
      // Find the last non-duration-adjustment entry
      let lastEntry = null
      for (let i = entries.length - 1; i >= 0; i--) {
        if (!(entries[i].type === 'ManualAdjustment' && entries[i].notes?.includes('Duration adjustment'))) {
          lastEntry = entries[i]
          break
        }
      }

      if (lastEntry) {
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
    }
    for (const entry of entries) {
      if (entry.type === 'ManualAdjustment' && entry.notes?.includes('Duration adjustment')) {
        // Parse the duration from the notes: "Duration adjustment: Added X hours Y minutes to [state]"
        const notesMatch = entry.notes.match(/Added (\d+) hours (\d+) minutes/)
        if (notesMatch) {
          const hours = parseInt(notesMatch[1]) || 0
          const minutes = parseInt(notesMatch[2]) || 0
          const adjustmentMinutes = hours * 60 + minutes

          const locationKey = getLocationDisplayName(entry.location)

          if (statsMap.has(locationKey)) {
            const stat = statsMap.get(locationKey)!
            stat.totalMinutes += adjustmentMinutes
            // Don't increment count for duration adjustments
          } else {
            statsMap.set(locationKey, {
              location: entry.location,
              totalMinutes: adjustmentMinutes,
              count: 0, // Duration adjustments don't count as entries
            })
          }
        }
      }
    }
    return Array.from(statsMap.values()).sort(
      (a, b) => b.totalMinutes - a.totalMinutes
    )
  }, [entries])

  const stateStats = useMemo(() => {
    return locationStats
      .filter((stat) => stat.location.country === 'United States' && stat.location.state)
      .sort((a, b) => b.totalMinutes - a.totalMinutes)
  }, [locationStats])

  const countryStats = useMemo(() => {
    const countryMap = new Map<string, LocationStats>()

    for (const stat of locationStats) {
      const key = stat.location.country
      const existing = countryMap.get(key)
      if (existing) {
        existing.totalMinutes += stat.totalMinutes
        existing.count += stat.count
      } else {
        countryMap.set(key, {
          location: { country: stat.location.country },
          totalMinutes: stat.totalMinutes,
          count: stat.count,
        })
      }
    }

    return Array.from(countryMap.values()).sort(
      (a, b) => b.totalMinutes - a.totalMinutes
    )
  }, [locationStats])

  return {
    currentLocation,
    currentLocationDurationMinutes,
    allEntries: entries,
    locationStats,
    stateStats,
    countryStats,
    totalEntries: entries.length,
    hasHistory: entries.length > 0,
  }
}
