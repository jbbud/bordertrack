/**
 * Time Calculation Utilities
 * Helper functions for converting, calculating, and formatting time durations
 */

import {
  Location,
  MappingMetadata,
  StayIntentOverride,
  TimeBreakdown,
  TravelEntry,
} from '../types/travel'
import { STATE_ABBREVIATIONS, getStateName } from './locations'

const OVERNIGHT_MINUTES_AFTER_MIDNIGHT = 4 * 60

const US_STATE_TIME_ZONES: Record<string, string> = {
  AL: 'America/Chicago',
  AK: 'America/Anchorage',
  AZ: 'America/Phoenix',
  AR: 'America/Chicago',
  CA: 'America/Los_Angeles',
  CO: 'America/Denver',
  CT: 'America/New_York',
  DE: 'America/New_York',
  FL: 'America/New_York',
  GA: 'America/New_York',
  HI: 'Pacific/Honolulu',
  ID: 'America/Denver',
  IL: 'America/Chicago',
  IN: 'America/New_York',
  IA: 'America/Chicago',
  KS: 'America/Chicago',
  KY: 'America/New_York',
  LA: 'America/Chicago',
  ME: 'America/New_York',
  MD: 'America/New_York',
  MA: 'America/New_York',
  MI: 'America/New_York',
  MN: 'America/Chicago',
  MS: 'America/Chicago',
  MO: 'America/Chicago',
  MT: 'America/Denver',
  NE: 'America/Chicago',
  NV: 'America/Los_Angeles',
  NH: 'America/New_York',
  NJ: 'America/New_York',
  NM: 'America/Denver',
  NY: 'America/New_York',
  NC: 'America/New_York',
  ND: 'America/Chicago',
  OH: 'America/New_York',
  OK: 'America/Chicago',
  OR: 'America/Los_Angeles',
  PA: 'America/New_York',
  RI: 'America/New_York',
  SC: 'America/New_York',
  SD: 'America/Chicago',
  TN: 'America/Chicago',
  TX: 'America/Chicago',
  UT: 'America/Denver',
  VT: 'America/New_York',
  VA: 'America/New_York',
  WA: 'America/Los_Angeles',
  WV: 'America/New_York',
  WI: 'America/Chicago',
  WY: 'America/Denver',
  DC: 'America/New_York',
  PR: 'America/Puerto_Rico',
}

interface ZonedDateTimeParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

function getRuntimeTimeZone(): string | undefined {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

function isUnitedStates(location: Location): boolean {
  const country = location.country.trim().toLowerCase().replace(/\./g, '')
  return (
    country === 'united states' ||
    country === 'united states of america' ||
    country === 'usa' ||
    country === 'us'
  )
}

function getStateAbbreviationForLocation(location: Location): string | undefined {
  const state = location.state?.trim()
  if (!state) return undefined

  if (state.length === 2) {
    const abbreviation = state.toUpperCase()
    return getStateName(abbreviation) ? abbreviation : undefined
  }

  return Object.entries(STATE_ABBREVIATIONS)
    .find(([stateName]) => stateName.toLowerCase() === state.toLowerCase())?.[1]
}

export function getLocationTimeZone(location: Location): string | undefined {
  if (isUnitedStates(location)) {
    const stateAbbreviation = getStateAbbreviationForLocation(location)
    if (stateAbbreviation) {
      return US_STATE_TIME_ZONES[stateAbbreviation] || getRuntimeTimeZone()
    }
  }

  return getRuntimeTimeZone()
}

function getZonedDateTimeParts(date: Date, timeZone?: string): ZonedDateTimeParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })

  const values = Object.fromEntries(
    formatter.formatToParts(date)
      .filter(part => part.type !== 'literal')
      .map(part => [part.type, Number(part.value)])
  )

  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour,
    minute: values.minute,
    second: values.second,
  }
}

function addOneCalendarDay(parts: ZonedDateTimeParts): Pick<ZonedDateTimeParts, 'year' | 'month' | 'day'> {
  const nextDate = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + 1))
  return {
    year: nextDate.getUTCFullYear(),
    month: nextDate.getUTCMonth() + 1,
    day: nextDate.getUTCDate(),
  }
}

function zonedDateTimeToUtc(parts: ZonedDateTimeParts, timeZone?: string): number {
  if (!timeZone) {
    return new Date(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second
    ).getTime()
  }

  const targetAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  )
  let utc = targetAsUtc

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const actualParts = getZonedDateTimeParts(new Date(utc), timeZone)
    const actualAsUtc = Date.UTC(
      actualParts.year,
      actualParts.month - 1,
      actualParts.day,
      actualParts.hour,
      actualParts.minute,
      actualParts.second
    )
    utc += targetAsUtc - actualAsUtc
  }

  return utc
}

function isUsableStayCoord(coords?: [number, number]): boolean {
  if (!coords) return false
  const [lat, lng] = coords
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  )
}

function hasExplicitHomebaseStay(metadata?: MappingMetadata): boolean {
  return Boolean(
    metadata?.addressInputs?.homebase.trim() ||
    isUsableStayCoord(metadata?.homebaseCoords) ||
    metadata?.additionalHomebases?.some(homebase => isUsableStayCoord(homebase.coords))
  )
}

function resolveStayIntentOverride(override?: StayIntentOverride): boolean | undefined {
  if (override === 'OVERNIGHT') return true
  if (override === 'SAME_DAY') return false
  return undefined
}

/**
 * Determine if a stay at a location was overnight.
 * A stay must cross local midnight and continue long enough after midnight to
 * avoid treating late-night return trips as true overnight stays.
 * @param currentEntry - The entry representing arrival at this location
 * @param nextEntry - The entry representing departure from this location (optional)
 * @returns True if the stay crossed midnight and lasted at least four hours after midnight
 */
export function isOvernightStay(currentEntry: TravelEntry, nextEntry?: TravelEntry): boolean {
  return isLocationTimeOvernightStay(currentEntry, nextEntry)
}

export function isLocationTimeOvernightStay(currentEntry: TravelEntry, nextEntry?: TravelEntry): boolean {
  if (!nextEntry) return true // Assume overnight if no next entry
  
  const currDate = new Date(currentEntry.timestamp)
  const nextDate = new Date(nextEntry.timestamp)
  if (nextDate.getTime() <= currDate.getTime()) return false
  
  const timeZone = getLocationTimeZone(currentEntry.location)
  const currParts = getZonedDateTimeParts(currDate, timeZone)
  const nextParts = getZonedDateTimeParts(nextDate, timeZone)
  const currDay = `${currParts.year}-${currParts.month}-${currParts.day}`
  const nextDay = `${nextParts.year}-${nextParts.month}-${nextParts.day}`
  
  if (currDay === nextDay) return false

  const nextLocalDate = addOneCalendarDay(currParts)
  const firstMidnightAfterArrival = zonedDateTimeToUtc({
    ...nextLocalDate,
    hour: 0,
    minute: 0,
    second: 0,
  }, timeZone)

  const minutesAfterMidnight = Math.floor(
    (nextDate.getTime() - firstMidnightAfterArrival) / (1000 * 60)
  )

  return minutesAfterMidnight >= OVERNIGHT_MINUTES_AFTER_MIDNIGHT
}

export function isEffectiveOvernightStay(
  currentEntry: TravelEntry,
  nextEntry?: TravelEntry,
  metadata?: MappingMetadata
): boolean {
  const overriddenIntent = resolveStayIntentOverride(metadata?.stayIntentOverride)
  if (overriddenIntent !== undefined) return overriddenIntent
  if (hasExplicitHomebaseStay(metadata)) return true
  return isLocationTimeOvernightStay(currentEntry, nextEntry)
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
