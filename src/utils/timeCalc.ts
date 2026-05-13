/**
 * Time Calculation Utilities
 * Helper functions for converting, calculating, and formatting time durations
 */

import { TimeBreakdown, TravelEntry } from '../types/travel'

const OVERNIGHT_MINUTES_AFTER_MIDNIGHT = 4 * 60

/**
 * Determine if a stay at a location was overnight.
 * A stay must cross local midnight and continue long enough after midnight to
 * avoid treating late-night return trips as true overnight stays.
 * @param currentEntry - The entry representing arrival at this location
 * @param nextEntry - The entry representing departure from this location (optional)
 * @returns True if the stay crossed midnight and lasted at least four hours after midnight
 */
export function isOvernightStay(currentEntry: TravelEntry, nextEntry?: TravelEntry): boolean {
  if (!nextEntry) return true // Assume overnight if no next entry
  
  const currDate = new Date(currentEntry.timestamp)
  const nextDate = new Date(nextEntry.timestamp)
  if (nextDate.getTime() <= currDate.getTime()) return false
  
  // Get the local calendar date for each timestamp
  const currDay = currDate.toLocaleDateString()
  const nextDay = nextDate.toLocaleDateString()
  
  if (currDay === nextDay) return false

  const firstMidnightAfterArrival = new Date(currDate)
  firstMidnightAfterArrival.setHours(24, 0, 0, 0)

  const minutesAfterMidnight = Math.floor(
    (nextDate.getTime() - firstMidnightAfterArrival.getTime()) / (1000 * 60)
  )

  return minutesAfterMidnight >= OVERNIGHT_MINUTES_AFTER_MIDNIGHT
}

/**
 * Convert minutes to a TimeBreakdown object
 * @param minutes - Total minutes to convert
 * @returns TimeBreakdown with days, hours, minutes, seconds
 */
export function minutesToBreakdown(minutes: number): TimeBreakdown {
  const totalSeconds = Math.floor(minutes * 60)
  
  const days = Math.floor(totalSeconds / (24 * 60 * 60))
  const remainingAfterDays = totalSeconds % (24 * 60 * 60)
  
  const hours = Math.floor(remainingAfterDays / (60 * 60))
  const remainingAfterHours = remainingAfterDays % (60 * 60)
  
  const mins = Math.floor(remainingAfterHours / 60)
  const secs = remainingAfterHours % 60

  return {
    days,
    hours,
    minutes: mins,
    seconds: secs,
  }
}

/**
 * Format a TimeBreakdown into a human-readable string
 * Examples: "2d 4h 21m", "3h 15m", "45m 30s"
 * @param breakdown - TimeBreakdown object
 * @returns Formatted string
 */
export function formatTimeBreakdown(breakdown: TimeBreakdown): string {
  const parts: string[] = []

  if (breakdown.days >= 730) { // Approximately 2 years (365.25 * 2)
    const years = Math.floor(breakdown.days / 365.25)
    const remainingDays = Math.floor(breakdown.days % 365.25)
    parts.push(`${years}y`)
    if (remainingDays > 0) parts.push(`${remainingDays}d`)
  } else if (breakdown.days > 0) {
    parts.push(`${breakdown.days}d`)
  }
  if (breakdown.hours > 0) {
    parts.push(`${breakdown.hours}h`)
  }
  if (breakdown.minutes > 0) {
    parts.push(`${breakdown.minutes}m`)
  }
  if (breakdown.seconds > 0 && breakdown.days === 0 && breakdown.hours === 0) {
    // Only show seconds if less than 1 hour
    parts.push(`${breakdown.seconds}s`)
  }

  return parts.join(' ') || '0m'
}

/**
 * Format minutes directly into a human-readable string
 * Convenience wrapper around minutesToBreakdown + formatTimeBreakdown
 * @param minutes - Total minutes
 * @returns Formatted string (e.g., "2d 4h 21m")
 */
export function formatMinutes(minutes: number): string {
  const breakdown = minutesToBreakdown(minutes)
  return formatTimeBreakdown(breakdown)
}

/**
 * Calculate duration in minutes between two ISO 8601 timestamps
 * @param startISO - Start timestamp (ISO 8601 UTC)
 * @param endISO - End timestamp (ISO 8601 UTC)
 * @returns Duration in minutes (rounded down)
 */
export function calculateDurationMinutes(startISO: string, endISO: string): number {
  const start = new Date(startISO).getTime()
  const end = new Date(endISO).getTime()
  const durationMs = end - start
  return Math.floor(durationMs / (1000 * 60))
}

/**
 * Get current timestamp in ISO 8601 UTC format
 * @returns ISO 8601 UTC timestamp string
 */
export function getCurrentTimestampUTC(): string {
  return new Date().toISOString()
}

/**
 * Convert a Date object to ISO 8601 UTC string
 * @param date - Date object
 * @returns ISO 8601 UTC timestamp string
 */
export function dateToISO(date: Date): string {
  return date.toISOString()
}

/**
 * Parse an ISO 8601 timestamp and return a Date object
 * @param iso - ISO 8601 UTC timestamp string
 * @returns Date object
 */
export function isoToDate(iso: string): Date {
  return new Date(iso)
}

/**
 * Format a timestamp for display (local timezone)
 * Example: "Apr 27, 2026 2:45 PM"
 * @param iso - ISO 8601 UTC timestamp
 * @returns Formatted date/time string in local timezone
 */
export function formatTimestampForDisplay(iso: string): string {
  const date = new Date(iso)
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
}

/**
 * Format a timestamp for display (just date)
 * Example: "Apr 27, 2026"
 * @param iso - ISO 8601 UTC timestamp
 * @returns Formatted date string in local timezone
 */
export function formatDateOnly(iso: string): string {
  const date = new Date(iso)
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

/**
 * Get elapsed time in minutes since a given timestamp
 * @param sinceISO - ISO 8601 UTC timestamp
 * @returns Elapsed minutes since that timestamp (to now)
 */
export function getElapsedMinutes(sinceISO: string): number {
  const now = new Date().getTime()
  const then = new Date(sinceISO).getTime()
  const elapsedMs = now - then
  return Math.floor(elapsedMs / (1000 * 60))
}
