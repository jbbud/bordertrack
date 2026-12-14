/**
 * Timeline-based animation pacing
 *
 * Every logged entry is a border crossing with one timestamp. From those,
 * plus travel-time estimates, each animated route gets a real departure and
 * arrival time. Playback time is then derived from real time, compressed so
 * a 20-minute errand and a 12-hour flight are both watchable, and stays
 * become pauses (an afternoon is a blink, a month is about two seconds).
 *
 * What the timestamps mean:
 * - Drives: the moment the border was crossed, usually partway along the
 *   route (crossingFraction says where). Departure and arrival are estimated
 *   around it from the router's travel time.
 * - Flights: taken as the landing time.
 * - Road-trip legs: each leg ends exactly at a logged crossing, so leg timing
 *   is real, except the last leg's arrival at the destination.
 * - Connectors: placed around the trips they connect (see ConnectorRole).
 * - Moves between homebases: there are no timestamps for these, so they get
 *   no times. They play as quick hops right after arriving, and the stay's
 *   pause (which is real) follows them.
 */

import { ConnectorRole, Location, RouteSegmentKind, TravelMethod } from '../types/travel'
import { getLocationTimeZone } from './timeCalc'

const HOUR_MS = 3600 * 1000
const MIN_TRAVEL_MS = 5 * 60 * 1000
const FLIGHT_SPEED_KMH = 800
const FLIGHT_OVERHEAD_MS = 45 * 60 * 1000 // taxi, climb, descent
const DRIVE_SPEED_KMH = 70 // when the router gives no estimate
const OTHER_SPEED_KMH = 60

// Playback compression (milliseconds of animation)
const TRAVEL_PLAYBACK_BASE_MS = 700
const TRAVEL_PLAYBACK_PER_DOUBLING_MS = 650
const TRAVEL_PLAYBACK_MIN_MS = 600
const TRAVEL_PLAYBACK_MAX_MS = 3200
const ROAD_TRIP_MIN_LEG_PLAYBACK_MS = 200
const STAY_PAUSE_PER_DOUBLING_MS = 350
const STAY_PAUSE_MAX_MS = 2200
const STAY_PAUSE_MIN_HOURS = 1 // shorter gaps don't pause at all
/** Homebase hops have no real times; fixed, brisk playback. */
const HOMEBASE_HOP_PAUSE_MS = 250
const HOMEBASE_HOP_MAX_TRAVEL_MS = 1200

export interface TimelineRouteInput {
  id: string
  kind: RouteSegmentKind
  travelMethod: TravelMethod
  connector?: ConnectorRole
  journey?: { id: string; legIndex: number; legCount: number }
  /** Logged crossing time of the entry this route leads into (ms since epoch) */
  loggedAt: number
  lengthMeters: number
  /** Router's travel-time estimate for this route, if it was routed */
  routerSeconds?: number
  /** Where along the route the logged crossing happens, 0–1 (drives) */
  crossingFraction?: number
}

export interface TimelineRoute {
  departAt: number
  arriveAt: number
  /** Real time between the previous route's arrival and this departure */
  stayBeforeMs: number
  /** Animation time spent on the stay before this route */
  pauseMs: number
  /** Animation time spent traveling this route */
  travelMs: number
  /**
   * No real time is known (moves between homebases). departAt/arriveAt are
   * pinned to the stay's start so time doesn't advance; stayRange is the
   * stay the move happened in, for display.
   */
  untimed: boolean
  stayRange?: [number, number]
}

export function estimateTravelMs(route: TimelineRouteInput): number {
  const km = route.lengthMeters / 1000
  let ms: number
  if (route.travelMethod === 'FLIGHT' && route.kind === 'TRAVEL') {
    ms = (km / FLIGHT_SPEED_KMH) * HOUR_MS + FLIGHT_OVERHEAD_MS
  } else if (route.routerSeconds && route.routerSeconds > 0) {
    ms = route.routerSeconds * 1000
  } else {
    ms = (km / (route.travelMethod === 'OTHER' ? OTHER_SPEED_KMH : DRIVE_SPEED_KMH)) * HOUR_MS
  }
  return Math.max(MIN_TRAVEL_MS, ms)
}

/** Animation time for a trip that really took `realMs`. */
export function travelPlaybackMs(realMs: number): number {
  const hours = Math.max(0, realMs) / HOUR_MS
  const ms = TRAVEL_PLAYBACK_BASE_MS + TRAVEL_PLAYBACK_PER_DOUBLING_MS * Math.log2(1 + hours)
  return Math.round(Math.min(TRAVEL_PLAYBACK_MAX_MS, Math.max(TRAVEL_PLAYBACK_MIN_MS, ms)))
}

/** Animation pause for a stay that really lasted `realMs`. */
export function stayPauseMs(realMs: number): number {
  const hours = Math.max(0, realMs) / HOUR_MS
  if (hours < STAY_PAUSE_MIN_HOURS) return 0
  return Math.round(Math.min(STAY_PAUSE_MAX_MS, STAY_PAUSE_PER_DOUBLING_MS * Math.log2(1 + hours / 3)))
}

/**
 * Real departure/arrival times and playback durations for routes in
 * animation order.
 */
export function buildTimeline(routes: TimelineRouteInput[]): TimelineRoute[] {
  const n = routes.length
  const depart = new Array<number>(n).fill(NaN)
  const arrive = new Array<number>(n).fill(NaN)
  const estimate = routes.map(estimateTravelMs)

  // 1. Travel routes, anchored on their logged crossing.
  routes.forEach((route, i) => {
    if (route.kind !== 'TRAVEL') return
    const journey = route.journey
    const previous = i > 0 ? routes[i - 1] : undefined
    const previousIsSameTrip = Boolean(journey && previous?.journey?.id === journey.id)

    if (journey && journey.legIndex < journey.legCount - 1) {
      // Leg ends exactly at its logged crossing.
      arrive[i] = route.loggedAt
      depart[i] = previousIsSameTrip ? routes[i - 1].loggedAt : route.loggedAt - estimate[i]
      return
    }

    const fraction = route.travelMethod === 'FLIGHT'
      ? 1
      : clamp01(route.crossingFraction ?? 0.5)
    if (previousIsSameTrip) {
      // Last leg of a road trip: departure is the previous logged crossing, so
      // the real pace up to this crossing is known; keep it for the remainder.
      depart[i] = routes[i - 1].loggedAt
      const elapsed = route.loggedAt - depart[i]
      arrive[i] = fraction > 0.1 && elapsed > 0
        ? route.loggedAt + elapsed * (1 - fraction) / fraction
        : route.loggedAt + estimate[i] * (1 - fraction)
    } else {
      arrive[i] = route.loggedAt + estimate[i] * (1 - fraction)
      depart[i] = route.loggedAt - estimate[i] * fraction
    }
  })

  // 2. Connectors that lead into what follows: work backwards.
  for (let i = n - 1; i >= 0; i -= 1) {
    const role = routes[i].connector
    if (role !== 'BEFORE' && role !== 'CONTINUITY') continue
    const next = findNext(depart, i)
    const end = next ?? routes[i].loggedAt
    arrive[i] = end
    depart[i] = end - estimate[i]
  }

  // 3. Connectors that follow a trip: work forwards.
  for (let i = 0; i < n; i += 1) {
    if (routes[i].connector !== 'AFTER') continue
    const start = findPrevious(arrive, i) ?? routes[i].loggedAt
    depart[i] = start
    arrive[i] = start + estimate[i]
  }

  // 4. Moves between homebases have no known time: pin them, zero-length, to
  // the start of the stay so the whole stay plays as one pause afterwards.
  const stayRanges = new Map<number, [number, number]>()
  for (let i = 0; i < n; i += 1) {
    if (routes[i].connector !== 'HOMEBASE' || Number.isFinite(depart[i])) continue
    let end = i
    while (end + 1 < n && routes[end + 1].connector === 'HOMEBASE') end += 1
    const stayStart = findPrevious(arrive, i) ?? routes[i].loggedAt
    const stayEnd = findNext(depart, end) ?? stayStart
    for (let k = i; k <= end; k += 1) {
      depart[k] = stayStart
      arrive[k] = stayStart
      stayRanges.set(k, [stayStart, Math.max(stayStart, stayEnd)])
    }
    i = end
  }

  // 5. Keep time moving forward (estimates can overrun logged gaps).
  for (let i = 0; i < n; i += 1) {
    if (!Number.isFinite(depart[i])) depart[i] = routes[i].loggedAt
    if (!Number.isFinite(arrive[i])) arrive[i] = depart[i] + estimate[i]
    if (i > 0 && depart[i] < arrive[i - 1]) depart[i] = arrive[i - 1]
    if (stayRanges.has(i)) arrive[i] = depart[i]
    if (arrive[i] < depart[i]) arrive[i] = depart[i]
  }

  // 6. Playback: stays become pauses; travel is compressed. A road trip is
  // compressed as one drive and shared among its legs by real time.
  const travelMs = routes.map((route, i) => (
    route.connector === 'HOMEBASE'
      ? Math.min(HOMEBASE_HOP_MAX_TRAVEL_MS, travelPlaybackMs(estimate[i]))
      : travelPlaybackMs(arrive[i] - depart[i])
  ))
  const trips = new Map<string, number[]>()
  routes.forEach((route, i) => {
    if (route.journey) trips.set(route.journey.id, [...(trips.get(route.journey.id) || []), i])
  })
  for (const indexes of trips.values()) {
    const first = indexes[0]
    const last = indexes[indexes.length - 1]
    const tripReal = Math.max(1, arrive[last] - depart[first])
    const tripPlayback = travelPlaybackMs(tripReal)
    for (const i of indexes) {
      travelMs[i] = Math.max(ROAD_TRIP_MIN_LEG_PLAYBACK_MS, Math.round(tripPlayback * (arrive[i] - depart[i]) / tripReal))
    }
  }

  return routes.map((_, i) => {
    const stayBeforeMs = i > 0 ? Math.max(0, depart[i] - arrive[i - 1]) : 0
    const untimed = stayRanges.has(i)
    return {
      departAt: depart[i],
      arriveAt: arrive[i],
      stayBeforeMs,
      pauseMs: untimed ? HOMEBASE_HOP_PAUSE_MS : stayPauseMs(stayBeforeMs),
      travelMs: travelMs[i],
      untimed,
      stayRange: stayRanges.get(i),
    }
  })
}

function findNext(values: number[], index: number): number | undefined {
  for (let i = index + 1; i < values.length; i += 1) {
    if (Number.isFinite(values[i])) return values[i]
  }
  return undefined
}

function findPrevious(values: number[], index: number): number | undefined {
  for (let i = index - 1; i >= 0; i -= 1) {
    if (Number.isFinite(values[i])) return values[i]
  }
  return undefined
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0.5))
}

/** "5 hours", "3 days", "2 weeks" */
export function formatStayDuration(ms: number): string {
  const hours = ms / HOUR_MS
  if (hours < 1) return `${Math.max(1, Math.round(ms / 60000))} min`
  if (hours < 20) return `${Math.round(hours)} hour${Math.round(hours) === 1 ? '' : 's'}`
  const days = Math.round(hours / 24)
  if (days < 14) return `${days} day${days === 1 ? '' : 's'}`
  const weeks = Math.round(days / 7)
  return `${weeks} weeks`
}

// ============ Clock display ============

/**
 * Time zones for showing local time outside the US (display only; overnight
 * detection still uses timeCalc's rules). Countries spanning several zones use
 * their most populous one.
 */
const COUNTRY_TIME_ZONES: Record<string, string> = {
  'Canada': 'America/Toronto', 'Mexico': 'America/Mexico_City', 'United Kingdom': 'Europe/London',
  'Ireland': 'Europe/Dublin', 'France': 'Europe/Paris', 'Spain': 'Europe/Madrid', 'Portugal': 'Europe/Lisbon',
  'Germany': 'Europe/Berlin', 'Italy': 'Europe/Rome', 'Netherlands': 'Europe/Amsterdam', 'Belgium': 'Europe/Brussels',
  'Switzerland': 'Europe/Zurich', 'Austria': 'Europe/Vienna', 'Poland': 'Europe/Warsaw', 'Czech Republic': 'Europe/Prague',
  'Czechia': 'Europe/Prague', 'Hungary': 'Europe/Budapest', 'Greece': 'Europe/Athens', 'Sweden': 'Europe/Stockholm',
  'Norway': 'Europe/Oslo', 'Denmark': 'Europe/Copenhagen', 'Finland': 'Europe/Helsinki', 'Iceland': 'Atlantic/Reykjavik',
  'Turkey': 'Europe/Istanbul', 'Israel': 'Asia/Jerusalem', 'Jordan': 'Asia/Amman', 'Egypt': 'Africa/Cairo',
  'United Arab Emirates': 'Asia/Dubai', 'Morocco': 'Africa/Casablanca', 'South Africa': 'Africa/Johannesburg',
  'India': 'Asia/Kolkata', 'Thailand': 'Asia/Bangkok', 'Singapore': 'Asia/Singapore', 'China': 'Asia/Shanghai',
  'Hong Kong': 'Asia/Hong_Kong', 'Japan': 'Asia/Tokyo', 'South Korea': 'Asia/Seoul', 'Australia': 'Australia/Sydney',
  'New Zealand': 'Pacific/Auckland', 'Brazil': 'America/Sao_Paulo', 'Argentina': 'America/Argentina/Buenos_Aires',
  'Chile': 'America/Santiago', 'Colombia': 'America/Bogota', 'Peru': 'America/Lima', 'Costa Rica': 'America/Costa_Rica',
  'Honduras': 'America/Tegucigalpa', 'Guatemala': 'America/Guatemala', 'Dominican Republic': 'America/Santo_Domingo',
  'Jamaica': 'America/Jamaica', 'Bahamas': 'America/Nassau', 'Puerto Rico': 'America/Puerto_Rico',
}

/** Local time zone for the clock, or undefined when unknown (the clock then shows device time). */
export function getDisplayTimeZone(location: Location | undefined): string | undefined {
  if (!location) return undefined
  const country = location.country.trim().toLowerCase().replace(/\./g, '')
  if (['united states', 'united states of america', 'usa', 'us'].includes(country)) {
    return location.state ? getLocationTimeZone(location) : undefined
  }
  return COUNTRY_TIME_ZONES[location.country]
}

/** "Sun, Feb 8, 2026" and "2:14 PM CST", in the given zone (device zone if unknown). */
export function formatClock(time: number, timeZone?: string): { date: string; time: string; zoneKnown: boolean } {
  const options = { timeZone } as const
  const date = new Intl.DateTimeFormat('en-US', { ...options, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(time)
  const clock = new Intl.DateTimeFormat('en-US', { ...options, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(time)
  return { date, time: clock, zoneKnown: Boolean(timeZone) }
}
