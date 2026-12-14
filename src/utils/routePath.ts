/**
 * Route paths for animation
 *
 * A route's geometry is measured once (simplified, with cumulative distances)
 * so that every animation frame can find the arrow's position and heading with
 * a binary search instead of re-measuring the whole route.
 */

type LatLng = [number, number]

/** Points closer than this to the last kept point are dropped (invisible at animation zooms). */
const SIMPLIFY_MIN_SPACING_METERS = 15
const BEARING_WINDOW_ROUTE_FRACTION = 0.025
const MIN_BEARING_WINDOW_METERS = 50
const MAX_BEARING_WINDOW_METERS = 50000
const EARTH_RADIUS_METERS = 6371008.8
const TO_RADIANS = Math.PI / 180

export interface RoutePath {
  coords: LatLng[] // Stable array: safe to hand to Leaflet without re-projection churn
  cumulative: Float64Array // Meters from the start to each point
  length: number
}

export interface RoutePosition {
  position: LatLng
  index: number // Index of the segment start point the position lies on
  bearing: number // Degrees clockwise from north, smoothed over a short window
}

export function distanceMeters(a: LatLng, b: LatLng): number {
  const dLat = (b[0] - a[0]) * TO_RADIANS
  const dLng = (b[1] - a[1]) * TO_RADIANS
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[0] * TO_RADIANS) * Math.cos(b[0] * TO_RADIANS) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function bearingDegrees(a: LatLng, b: LatLng): number {
  const lat1 = a[0] * TO_RADIANS
  const lat2 = b[0] * TO_RADIANS
  const dLng = (b[1] - a[1]) * TO_RADIANS
  const y = Math.sin(dLng) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng)
  const bearing = Math.atan2(y, x) / TO_RADIANS
  return Number.isFinite(bearing) ? (bearing + 360) % 360 : 0
}

/** Converts GeoJSON (LineString / MultiLineString, [lng, lat]) to a measured path. */
export function buildRoutePath(geometry: unknown): RoutePath {
  const raw = toLatLngs(geometry)
  const coords: LatLng[] = []
  for (let index = 0; index < raw.length; index += 1) {
    const point = raw[index]
    const isLast = index === raw.length - 1
    const previous = coords[coords.length - 1]
    if (!previous || isLast || distanceMeters(previous, point) >= SIMPLIFY_MIN_SPACING_METERS) {
      coords.push(point)
    }
  }

  const cumulative = new Float64Array(coords.length)
  for (let index = 1; index < coords.length; index += 1) {
    cumulative[index] = cumulative[index - 1] + distanceMeters(coords[index - 1], coords[index])
  }

  return { coords, cumulative, length: coords.length ? cumulative[coords.length - 1] : 0 }
}

function toLatLngs(geometry: unknown): LatLng[] {
  const shape = geometry as { type?: string; coordinates?: unknown } | null
  if (!shape) return []
  if (shape.type === 'LineString') {
    return (shape.coordinates as [number, number][]).map(([lng, lat]) => [lat, lng])
  }
  if (shape.type === 'MultiLineString') {
    return (shape.coordinates as [number, number][][]).flat().map(([lng, lat]) => [lat, lng])
  }
  return []
}

/** Point at a distance along the path (binary search). */
export function pointAtDistance(path: RoutePath, distance: number): { position: LatLng; index: number } {
  const { coords, cumulative } = path
  if (coords.length === 0) return { position: [0, 0], index: 0 }
  if (coords.length === 1 || distance <= 0) return { position: coords[0], index: 0 }
  if (distance >= path.length) return { position: coords[coords.length - 1], index: coords.length - 2 }

  let low = 0
  let high = coords.length - 1
  while (high - low > 1) {
    const middle = (low + high) >> 1
    if (cumulative[middle] <= distance) low = middle
    else high = middle
  }

  const segmentLength = cumulative[high] - cumulative[low]
  const t = segmentLength > 0 ? (distance - cumulative[low]) / segmentLength : 0
  const start = coords[low]
  const end = coords[high]
  return { position: [start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t], index: low }
}

/** Arrow position and heading at a 0–1 progress along the path. */
export function positionAtProgress(path: RoutePath, progress: number): RoutePosition {
  const amount = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0))
  const target = path.length * amount
  const { position, index } = pointAtDistance(path, target)

  // Heading over a short window around the arrow, so road wiggles don't spin it.
  const window = Math.min(
    MAX_BEARING_WINDOW_METERS,
    Math.max(MIN_BEARING_WINDOW_METERS, path.length * BEARING_WINDOW_ROUTE_FRACTION)
  )
  let from = Math.max(0, target - window / 2)
  let to = Math.min(path.length, target + window / 2)
  if (to - from < MIN_BEARING_WINDOW_METERS) {
    if (from === 0) to = Math.min(path.length, MIN_BEARING_WINDOW_METERS)
    else from = Math.max(0, path.length - MIN_BEARING_WINDOW_METERS)
  }

  const start = pointAtDistance(path, from).position
  const end = pointAtDistance(path, to).position
  const fallback = path.coords.length > 1
    ? bearingDegrees(path.coords[Math.min(index, path.coords.length - 2)], path.coords[Math.min(index + 1, path.coords.length - 1)])
    : 0
  const bearing = distanceMeters(start, end) >= 1 ? bearingDegrees(start, end) : fallback

  return { position, index, bearing }
}

/** The part of the path already traveled, ending exactly at the arrow. */
export function traveledCoords(path: RoutePath, at: RoutePosition): LatLng[] {
  return [...path.coords.slice(0, at.index + 1), at.position]
}
