/**
 * Region outlines: US states and world countries
 *
 * Used to find which state or country a point is in, how far it is from
 * other ones (one-tap cross), and where a route crosses a border (road trips).
 *
 * Every region has a typed key, `state:<name>` or `country:<name>`, so the US
 * state of Georgia and the country of Georgia never collide. Names match the
 * app's own lists (utils/locations.ts).
 *
 * Sources (both ISC-licensed packages of public-domain data):
 * - us-atlas states-10m: US Census state outlines (~37 KB gzipped)
 * - world-atlas countries-10m: Natural Earth 1:10m countries (~980 KB gzipped).
 *   The coarser 1:50m file was measured at ~1 km median / 3.5 km p95 off the
 *   1:10m borders, too loose for a one-mile rule, so the detailed file is used
 *   and loaded only when a place outside the US is involved.
 */

import * as turf from '@turf/turf'
import type { Feature, MultiPolygon, Polygon } from 'geojson'
import { Location } from '../types/travel'
import { ABBREVIATIONS_TO_STATE, US_STATES } from './locations'

type Coord = [number, number] // [latitude, longitude]

export interface RegionIndex {
  /** Key of the region containing the point (states take priority over countries). */
  regionAt: (coord: Coord) => string | undefined
  /**
   * Regions other than the one containing `coord`, closest first, whose
   * boundary is within `radiusMeters`. Distances are to the region's edge.
   */
  regionsNear: (coord: Coord, radiusMeters: number) => { key: string; distanceMeters: number }[]
  hasRegion: (key: string | undefined) => boolean
}

// ============ Keys ============

const STATE_PREFIX = 'state:'
const COUNTRY_PREFIX = 'country:'
const US_NAMES = ['united states', 'united states of america', 'usa', 'us']

export function isUnitedStates(location: Location): boolean {
  return US_NAMES.includes(location.country.trim().toLowerCase().replace(/\./g, ''))
}

/** `state:Illinois` / `country:Canada`; undefined for "United States" with no state. */
export function regionKeyForLocation(location: Location): string | undefined {
  if (isUnitedStates(location)) {
    const state = location.state?.trim()
    if (!state) return undefined
    return STATE_PREFIX + (state.length === 2 ? ABBREVIATIONS_TO_STATE[state.toUpperCase()] ?? state : state)
  }
  return COUNTRY_PREFIX + location.country.trim()
}

export function locationForRegionKey(key: string): Location {
  return key.startsWith(STATE_PREFIX)
    ? { country: 'United States', state: key.slice(STATE_PREFIX.length) }
    : { country: key.slice(COUNTRY_PREFIX.length) }
}

/** "Illinois", "Canada" */
export function regionLabel(key: string): string {
  return key.startsWith(STATE_PREFIX) ? key.slice(STATE_PREFIX.length) : key.slice(COUNTRY_PREFIX.length)
}

export function isStateKey(key: string): boolean {
  return key.startsWith(STATE_PREFIX)
}

// ============ Country names ============

/**
 * Natural Earth's short names → the app's country names (utils/locations.ts).
 * Names not listed are kept as Natural Earth spells them (territories the
 * app's picker doesn't list, e.g. Greenland, Hong Kong).
 */
const WORLD_NAME_ALIASES: Record<string, string> = {
  'Antigua and Barb.': 'Antigua and Barbuda',
  'Bosnia and Herz.': 'Bosnia and Herzegovina',
  'Cabo Verde': 'Cape Verde',
  'Central African Rep.': 'Central African Republic',
  'Congo': 'Republic of the Congo',
  "Côte d'Ivoire": 'Ivory Coast',
  'Czechia': 'Czech Republic',
  'Dem. Rep. Congo': 'Democratic Republic of the Congo',
  'Dominican Rep.': 'Dominican Republic',
  'Eq. Guinea': 'Equatorial Guinea',
  'eSwatini': 'Eswatini',
  'Macedonia': 'North Macedonia',
  'Marshall Is.': 'Marshall Islands',
  'Micronesia': 'Federated States of Micronesia',
  'S. Sudan': 'South Sudan',
  'São Tomé and Principe': 'São Tomé and Príncipe',
  'Solomon Is.': 'Solomon Islands',
  'St. Kitts and Nevis': 'Saint Kitts and Nevis',
  'St. Vin. and Gren.': 'Saint Vincent and the Grenadines',
  'Timor-Leste': 'East Timor',
  'Vatican': 'Vatican City',
  // Areas Natural Earth splits off, counted as the country you'd say you're in
  'N. Cyprus': 'Cyprus',
  'Cyprus U.N. Buffer Zone': 'Cyprus',
  'Akrotiri': 'Cyprus',
  'Dhekelia': 'Cyprus',
  'Baikonur': 'Kazakhstan',
  'Somaliland': 'Somalia',
  'USNB Guantanamo Bay': 'Cuba',
  'Siachen Glacier': 'India',
  // Abbreviated territory names, spelled out
  'W. Sahara': 'Western Sahara',
  'U.S. Virgin Is.': 'U.S. Virgin Islands',
  'British Virgin Is.': 'British Virgin Islands',
  'Cayman Is.': 'Cayman Islands',
  'Turks and Caicos Is.': 'Turks and Caicos Islands',
  'Faeroe Is.': 'Faroe Islands',
  'Falkland Is.': 'Falkland Islands',
  'Cook Is.': 'Cook Islands',
  'N. Mariana Is.': 'Northern Mariana Islands',
  'Fr. Polynesia': 'French Polynesia',
  'St. Pierre and Miquelon': 'Saint Pierre and Miquelon',
  'St-Martin': 'Saint Martin',
  'St-Barthélemy': 'Saint Barthélemy',
  'Wallis and Futuna Is.': 'Wallis and Futuna',
  'Pitcairn Is.': 'Pitcairn Islands',
}

/** Covered by the US state outlines instead. */
const WORLD_NAMES_COVERED_BY_STATES = new Set(['United States of America', 'Puerto Rico'])

export function appCountryName(naturalEarthName: string): string {
  return WORLD_NAME_ALIASES[naturalEarthName] ?? naturalEarthName
}

// ============ Loading ============

type Shape = Feature<Polygon | MultiPolygon, { name: string }>

let stateShapesPromise: Promise<{ key: string; shape: Shape }[]> | undefined
let worldShapesPromise: Promise<{ key: string; shape: Shape }[]> | undefined
let usIndexPromise: Promise<RegionIndex> | undefined
let worldIndexPromise: Promise<RegionIndex> | undefined

async function topologyFeatures(atlasModule: unknown, objectName: string): Promise<Shape[]> {
  const { feature } = await import('topojson-client')
  const topology = (atlasModule as { default?: unknown }).default ?? atlasModule
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const collection = feature(topology as any, (topology as any).objects[objectName]) as unknown as { features: Shape[] }
  return collection.features
}

function loadStateShapes() {
  stateShapesPromise ??= (async () => {
    const features = await topologyFeatures(await import('us-atlas/states-10m.json'), 'states')
    const appStates = new Set<string>(US_STATES)
    // Territories outside the app's state list (Guam, …) come from the world outlines.
    return features
      .filter(state => appStates.has(state.properties.name))
      .map(state => ({ key: STATE_PREFIX + state.properties.name, shape: state }))
  })()
  return stateShapesPromise
}

function loadWorldShapes() {
  worldShapesPromise ??= (async () => {
    const features = await topologyFeatures(await import('world-atlas/countries-10m.json'), 'countries')
    return features
      .filter(country => country.properties?.name && !WORLD_NAMES_COVERED_BY_STATES.has(country.properties.name))
      .map(country => ({ key: COUNTRY_PREFIX + appCountryName(country.properties.name), shape: country }))
  })()
  return worldShapesPromise
}

/** US states only (small; enough for drives within the US). */
export function loadUsStateIndex(): Promise<RegionIndex> {
  usIndexPromise ??= loadStateShapes().then(createRegionIndex)
  return usIndexPromise
}

/** US states plus every other country (~1 MB download the first time). */
export function loadWorldRegionIndex(): Promise<RegionIndex> {
  worldIndexPromise ??= Promise.all([loadStateShapes(), loadWorldShapes()])
    .then(([states, countries]) => createRegionIndex([...states, ...countries]))
  return worldIndexPromise
}

/** The smallest index that covers these locations. */
export function loadRegionIndexFor(locations: Location[]): Promise<RegionIndex> {
  return locations.every(isUnitedStates) ? loadUsStateIndex() : loadWorldRegionIndex()
}

// ============ Index ============

export function createRegionIndex(regions: { key: string; shape: Feature<Polygon | MultiPolygon> }[]): RegionIndex {
  // Several world shapes can share a key (e.g. the parts of Cyprus); each is checked.
  const indexed = regions.map(region => ({ ...region, bbox: turf.bbox(region.shape) }))
  const keys = new Set(indexed.map(region => region.key))
  let lastHit: (typeof indexed)[number] | undefined

  const contains = (region: (typeof indexed)[number], lat: number, lng: number) => {
    const [minLng, minLat, maxLng, maxLat] = region.bbox
    if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) return false
    return turf.booleanPointInPolygon([lng, lat], region.shape)
  }

  const regionAt = ([lat, lng]: Coord) => {
    // Consecutive route points are almost always in the same region.
    if (lastHit && contains(lastHit, lat, lng)) return lastHit.key
    const hit = indexed.find(region => region !== lastHit && contains(region, lat, lng))
    if (hit) lastHit = hit
    return hit?.key
  }

  return {
    regionAt,
    hasRegion: key => Boolean(key && keys.has(key)),
    regionsNear: ([lat, lng], radiusMeters) => {
      const inside = regionAt([lat, lng])
      // Degrees of padding that cover the radius at this latitude (bbox prefilter).
      const padLat = radiusMeters / 111320
      const padLng = radiusMeters / (111320 * Math.max(0.01, Math.cos(lat * Math.PI / 180)))
      const nearest = new Map<string, number>()
      for (const region of indexed) {
        if (region.key === inside) continue
        const [minLng, minLat, maxLng, maxLat] = region.bbox
        if (lng < minLng - padLng || lng > maxLng + padLng || lat < minLat - padLat || lat > maxLat + padLat) continue
        const distance = distanceToShapeEdge([lat, lng], region.shape)
        if (distance <= radiusMeters && distance < (nearest.get(region.key) ?? Infinity)) {
          nearest.set(region.key, distance)
        }
      }
      return [...nearest]
        .map(([key, distanceMeters]) => ({ key, distanceMeters }))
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
