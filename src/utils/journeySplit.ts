/**
 * Road-trip splitting
 *
 * A multi-state drive is routed once, then cut where the route actually crosses
 * each logged state line, so every leg ends on the border at the time it was
 * logged. US state outlines come from us-atlas (US Census, public domain) and
 * are loaded only when needed.
 *
 * Crossings that can't be found on the route (outside the US, or the route
 * misses a logged state) are placed by logged time instead, assuming a steady
 * pace between known points.
 */

import * as turf from '@turf/turf'
import type { Feature, MultiPolygon, Polygon } from 'geojson'
import { Location } from '../types/travel'
import { ABBREVIATIONS_TO_STATE } from './locations'

type Coord = [number, number] // [latitude, longitude]

/** Points closer together than this are enough to locate a border. */
const MAX_POINT_SPACING_METERS = 500
const BORDER_BISECTION_STEPS = 24
const DEFAULT_DRIVE_SPEED_MPS = 80000 / 3600 // 80 km/h when the router gives no duration

export interface RegionIndex {
  regionAt: (coord: Coord) => string | undefined
  /**
   * Regions other than the one containing `coord`, closest first, whose
   * boundary is within `radiusMeters`. Distances are to the region's edge.
   */
  regionsNear: (coord: Coord, radiusMeters: number) => { name: string; distanceMeters: number }[]
}

export interface JourneyLegInput {
  toLocation: Location
  arrivedAt: string // ISO timestamp of the logged crossing that ends this leg
}

export interface JourneySplit {
  legLines: Coord[][] // One polyline per leg, end to end
  crossings: { coord: Coord; method: 'BORDER' | 'TIME' }[] // One per leg except the last
  legWarnings: string[][]
}

// ============ Region lookup ============

let usStateIndexPromise: Promise<RegionIndex> | undefined

/** Lazily loads US state outlines (only the Visualize tab needs them). */
export function loadUsStateIndex(): Promise<RegionIndex> {
  usStateIndexPromise ??= (async () => {
    const [{ feature }, atlas] = await Promise.all([
      import('topojson-client'),
      import('us-atlas/states-10m.json'),
    ])
    const topology = (atlas as { default?: unknown }).default ?? atlas
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const collection = feature(topology as any, (topology as any).objects.states) as unknown as {
      features: Feature<Polygon | MultiPolygon, { name: string }>[]
    }
    return createRegionIndex(collection.features.map(state => ({ name: state.properties.name, shape: state })))
  })()
  return usStateIndexPromise
}

export function createRegionIndex(
  regions: { name: string; shape: Feature<Polygon | MultiPolygon> }[]
): RegionIndex {
  const indexed = regions.map(region => ({ ...region, bbox: turf.bbox(region.shape) }))
  let lastHit: (typeof indexed)[number] | undefined

  const contains = (region: (typeof indexed)[number], lat: number, lng: number) => {
    const [minLng, minLat, maxLng, maxLat] = region.bbox
    if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) return false
    return turf.booleanPointInPolygon([lng, lat], region.shape)
  }

  const regionAt = ([lat, lng]: Coord) => {
    // Consecutive route points are almost always in the same state.
    if (lastHit && contains(lastHit, lat, lng)) return lastHit.name
    const hit = indexed.find(region => region !== lastHit && contains(region, lat, lng))
    if (hit) lastHit = hit
    return hit?.name
  }

  return {
    regionAt,
    regionsNear: ([lat, lng], radiusMeters) => {
      const inside = regionAt([lat, lng])
      // Degrees of padding that cover the radius at this latitude (bbox prefilter).
      const padLat = radiusMeters / 111320
      const padLng = radiusMeters / (111320 * Math.max(0.01, Math.cos(lat * Math.PI / 180)))
      return indexed
        .filter(region => {
          if (region.name === inside) return false
          const [minLng, minLat, maxLng, maxLat] = region.bbox
          return lng >= minLng - padLng && lng <= maxLng + padLng && lat >= minLat - padLat && lat <= maxLat + padLat
        })
        .map(region => ({ name: region.name, distanceMeters: distanceToShapeEdge([lat, lng], region.shape) }))
        .filter(region => region.distanceMeters <= radiusMeters)
        .sort((a, b) => a.distanceMeters - b.distanceMeters)
    },
  }
}

/**
 * Shortest distance from a point to a polygon's boundary, in meters. Uses a
 * flat projection centred on the point: accurate to well under 1% at the
 * few-mile scale this is used for.
 */
function distanceToShapeEdge([lat, lng]: Coord, shape: Feature<Polygon | MultiPolygon>): number {
  const metersPerDegLat = 111320
  const metersPerDegLng = 111320 * Math.cos(lat * Math.PI / 180)
  const polygons = shape.geometry.type === 'Polygon' ? [shape.geometry.coordinates] : shape.geometry.coordinates
  let best = Infinity
  for (const polygon of polygons) {
    for (const ring of polygon) {
      for (let i = 1; i < ring.length; i += 1) {
        const ax = (ring[i - 1][0] - lng) * metersPerDegLng
        const ay = (ring[i - 1][1] - lat) * metersPerDegLat
        const bx = (ring[i][0] - lng) * metersPerDegLng
        const by = (ring[i][1] - lat) * metersPerDegLat
        const dx = bx - ax
        const dy = by - ay
        const lengthSquared = dx * dx + dy * dy
        const t = lengthSquared > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared)) : 0
        const distance = Math.hypot(ax + t * dx, ay + t * dy)
        if (distance < best) best = distance
      }
    }
  }
  return best
}

/** The us-atlas region name for a location, if it is a US state. */
export function getUsStateRegionName(location: Location): string | undefined {
  const country = location.country.trim().toLowerCase().replace(/\./g, '')
  if (!['united states', 'united states of america', 'usa', 'us'].includes(country)) return undefined
  const state = location.state?.trim()
  if (!state) return undefined
  return state.length === 2 ? ABBREVIATIONS_TO_STATE[state.toUpperCase()] : state
}

// ============ Geometry helpers ============

function distanceMeters(a: Coord, b: Coord): number {
  return turf.distance([a[1], a[0]], [b[1], b[0]], { units: 'meters' })
}

function lerp(a: Coord, b: Coord, t: number): Coord {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

/** Adds points so no two consecutive points are far apart (needed for straight-line fallbacks). */
function densify(line: Coord[]): Coord[] {
  const result: Coord[] = []
  for (let index = 0; index < line.length - 1; index += 1) {
    const start = line[index]
    const end = line[index + 1]
    const steps = Math.max(1, Math.ceil(distanceMeters(start, end) / MAX_POINT_SPACING_METERS))
    for (let step = 0; step < steps; step += 1) result.push(lerp(start, end, step / steps))
  }
  if (line.length > 0) result.push(line[line.length - 1])
  return result
}

interface MeasuredLine {
  points: Coord[]
  cumulative: number[] // meters from the start, per point
  length: number
}

function measure(points: Coord[]): MeasuredLine {
  const cumulative = [0]
  for (let index = 1; index < points.length; index += 1) {
    cumulative.push(cumulative[index - 1] + distanceMeters(points[index - 1], points[index]))
  }
  return { points, cumulative, length: cumulative[cumulative.length - 1] || 0 }
}

function pointAtDistance(line: MeasuredLine, distance: number): { coord: Coord; index: number } {
  const clamped = Math.min(Math.max(distance, 0), line.length)
  let index = 1
  while (index < line.points.length - 1 && line.cumulative[index] < clamped) index += 1
  const segmentStart = line.cumulative[index - 1]
  const segmentLength = line.cumulative[index] - segmentStart
  const t = segmentLength > 0 ? (clamped - segmentStart) / segmentLength : 0
  return { coord: lerp(line.points[index - 1], line.points[index], t), index }
}

/** Slice of the line between two distances, including the exact cut points. */
function sliceLine(line: MeasuredLine, from: number, to: number): Coord[] {
  const start = pointAtDistance(line, from)
  const end = pointAtDistance(line, to)
  const slice: Coord[] = [start.coord]
  for (let index = start.index; index < end.index; index += 1) {
    if (line.cumulative[index] > from && line.cumulative[index] < to) slice.push(line.points[index])
  }
  slice.push(end.coord)
  return slice
}

// ============ Splitting ============

/**
 * Cuts a road-trip route into one polyline per leg.
 * @param route The whole trip's route, origin to destination.
 * @param legs Legs in order; every leg but the last ends at a logged crossing.
 * @param regions Region lookup used to find state lines on the route.
 * @param routeDurationSeconds Router's travel-time estimate, for time-based placement.
 */
export function splitJourneyRoute(
  route: Coord[],
  legs: JourneyLegInput[],
  regions: RegionIndex,
  routeDurationSeconds?: number
): JourneySplit {
  const line = measure(densify(route))
  const labels = line.points.map(point => regions.regionAt(point))
  const crossingCount = Math.max(0, legs.length - 1)
  const times = legs.map(leg => new Date(leg.arrivedAt).getTime())
  const legWarnings: string[][] = legs.map(() => [])

  // 1. Find each logged border on the route, in order.
  const positions: (number | undefined)[] = []
  let searchFrom = 0
  for (let crossing = 0; crossing < crossingCount; crossing += 1) {
    const target = getUsStateRegionName(legs[crossing].toLocation)
    let found: number | undefined
    if (target) {
      for (let index = Math.max(1, searchFrom); index < line.points.length; index += 1) {
        if (labels[index] === target && labels[index - 1] !== target) {
          found = refineBorder(line, index, target, regions)
          searchFrom = index
          break
        }
      }
    }
    positions.push(found)
  }

  // 2. Place the rest by logged time at a steady pace between known points.
  const speed = routeDurationSeconds && routeDurationSeconds > 0
    ? line.length / routeDurationSeconds
    : DEFAULT_DRIVE_SPEED_MPS
  const resolved = positions
    .map((distance, crossing) => (distance === undefined ? undefined : { crossing, distance }))
    .filter((item): item is { crossing: number; distance: number } => Boolean(item))

  const finalPositions = positions.map((distance, crossing) => {
    if (distance !== undefined) return distance
    const before = [...resolved].reverse().find(item => item.crossing < crossing)
    const after = resolved.find(item => item.crossing > crossing)
    const elapsed = (from: number) => (times[crossing] - times[from]) / 1000

    let estimate: number
    if (before && after) {
      const span = times[after.crossing] - times[before.crossing]
      const fraction = span > 0 ? (times[crossing] - times[before.crossing]) / span : 0.5
      estimate = before.distance + (after.distance - before.distance) * fraction
    } else if (before) {
      estimate = before.distance + speed * elapsed(before.crossing)
    } else if (after) {
      estimate = after.distance + speed * elapsed(after.crossing)
    } else {
      // Nothing known: centre the logged crossings on the route at a steady pace.
      const loggedSpan = crossingCount > 1 ? (times[crossingCount - 1] - times[0]) / 1000 : 0
      const firstAt = (line.length - Math.min(line.length, speed * loggedSpan)) / 2
      estimate = firstAt + speed * elapsed(0)
    }

    const target = getUsStateRegionName(legs[crossing].toLocation)
    const place = target || [legs[crossing].toLocation.state, legs[crossing].toLocation.country].filter(Boolean).join(', ')
    legWarnings[crossing].push(target
      ? `The route doesn't cross into ${place} where expected; the crossing is placed by logged time.`
      : `Crossing into ${place} is placed by logged time (border data covers US states only).`)
    return estimate
  })

  // Keep crossings in order and on the line.
  for (let crossing = 0; crossing < finalPositions.length; crossing += 1) {
    const previous = crossing > 0 ? finalPositions[crossing - 1] : 0
    finalPositions[crossing] = Math.min(Math.max(finalPositions[crossing], previous), line.length)
  }

  // 3. Cut.
  const cuts = [0, ...finalPositions, line.length]
  const legLines = legs.map((_, leg) => {
    const slice = sliceLine(line, cuts[leg], cuts[leg + 1])
    return slice.length >= 2 ? slice : [slice[0], slice[0]]
  })

  return {
    legLines,
    crossings: finalPositions.map((distance, crossing) => ({
      coord: pointAtDistance(line, distance).coord,
      method: positions[crossing] === undefined ? 'TIME' : 'BORDER',
    })),
    legWarnings,
  }
}

/** Narrows a border crossing between two route points down to a few meters. */
function refineBorder(line: MeasuredLine, index: number, target: string, regions: RegionIndex): number {
  let low = line.cumulative[index - 1] // outside target
  let high = line.cumulative[index] // inside target
  for (let step = 0; step < BORDER_BISECTION_STEPS && high - low > 1; step += 1) {
    const middle = (low + high) / 2
    if (regions.regionAt(pointAtDistance(line, middle).coord) === target) {
      high = middle
    } else {
      low = middle
    }
  }
  return high
}

/**
 * How far along a route (0–1) it crosses into `toLocation`, using the same
 * border search as road trips. Undefined when the crossing can't be found on
 * the route (non-US, or the route never enters that state).
 */
export function findCrossingFraction(
  route: Coord[],
  toLocation: Location,
  regions: RegionIndex
): number | undefined {
  if (route.length < 2 || !getUsStateRegionName(toLocation)) return undefined
  const leg = { toLocation, arrivedAt: new Date(0).toISOString() }
  const split = splitJourneyRoute(route, [leg, leg], regions)
  if (split.crossings[0]?.method !== 'BORDER') return undefined
  const before = measure(split.legLines[0]).length
  const after = measure(split.legLines[1]).length
  return before + after > 0 ? before / (before + after) : undefined
}
