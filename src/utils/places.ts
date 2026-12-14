/**
 * Saved places: pure helpers for linking, ranking, propagating and seeding.
 *
 * Trips keep a copy of each place's coordinates and name (in coords /
 * homebaseCoords / additionalHomebases / addressInputs) plus the place id.
 * The route pipeline only ever reads the copies; these helpers keep the
 * copies in sync when a place changes.
 */

import { v4 as uuidv4 } from 'uuid'
import {
  Location,
  MappingMetadata,
  PlaceFieldKey,
  PlaceKind,
  SavedPlace,
  TravelEntry,
  YearMetadata,
} from '../types/travel'
import { getKnownAirport, parseAirportCode } from './geocoding'
import { getMappableTravelEntries, isUsableCoord } from './routeSegments'

type Coord = [number, number]

/** Pins closer than this are treated as the same place when seeding. */
export const PLACE_MERGE_DISTANCE_METERS = 100
/** Identical typed addresses merge if their pins are at least this close. */
const SAME_NAME_MERGE_DISTANCE_METERS = 1000

/** What a place field resolves to once the user picks something. */
export interface PlaceSelection {
  placeId?: string
  text: string
  coords: Coord
}

/** Context a place field passes to ranking, so suggestions fit the field. */
export interface PlaceContext {
  location?: Location
  preferKind: PlaceKind
}

export function distanceMeters(a: Coord, b: Coord): number {
  const toRadians = Math.PI / 180
  const dLat = (b[0] - a[0]) * toRadians
  const dLng = (b[1] - a[1]) * toRadians
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[0] * toRadians) * Math.cos(b[0] * toRadians) * Math.sin(dLng / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.sqrt(h))
}

export function createPlace(input: {
  name: string
  kind: PlaceKind
  coords: Coord
  address?: string
  location?: Location
}): SavedPlace {
  const now = new Date().toISOString()
  return {
    id: `place-${uuidv4()}`,
    name: input.name.trim(),
    address: input.address?.trim() || undefined,
    kind: input.kind,
    coords: input.coords,
    location: input.location ? { country: input.location.country, state: input.location.state } : undefined,
    createdAt: now,
    updatedAt: now,
  }
}

export function getPlaceKindIcon(kind: PlaceKind): string {
  if (kind === 'AIRPORT') return '✈️'
  if (kind === 'STAY') return '🏠'
  return '📍'
}

// ============ Usage ============

export function countPlaceUsage(
  metadata: MappingMetadata[],
  yearMetadata: YearMetadata[] = []
): Map<string, number> {
  const usage = new Map<string, number>()
  const add = (placeId?: string) => {
    if (placeId) usage.set(placeId, (usage.get(placeId) || 0) + 1)
  }

  for (const item of metadata) {
    add(item.placeRefs?.origin)
    add(item.placeRefs?.destination)
    add(item.placeRefs?.homebase)
    for (const homebase of item.additionalHomebases || []) add(homebase.placeId)
  }
  for (const year of yearMetadata) add(year.startingPlaceId)

  return usage
}

// ============ Linking & propagation ============

/**
 * Maps a linked place id to what the link should become:
 * - a SavedPlace: link to that place and copy its coords/name
 * - null: unlink (the trip keeps its current coordinates)
 * - undefined: leave the link untouched
 */
export type PlaceRewrite = (placeId: string) => SavedPlace | null | undefined

/**
 * Applies a rewrite to every place link in a metadata record.
 * Returns the updated record, or undefined if nothing changed.
 */
export function rewriteMetadataPlaceRefs(
  metadata: MappingMetadata,
  rewrite: PlaceRewrite
): MappingMetadata | undefined {
  let changed = false
  const placeRefs = { ...(metadata.placeRefs || {}) }
  const coords = { ...metadata.coords }
  const addressInputs = {
    origin: metadata.addressInputs?.origin || '',
    destination: metadata.addressInputs?.destination || '',
    homebase: metadata.addressInputs?.homebase || '',
  }
  let homebaseCoords = metadata.homebaseCoords

  for (const field of ['origin', 'destination', 'homebase'] as PlaceFieldKey[]) {
    const placeId = placeRefs[field]
    if (!placeId) continue
    const result = rewrite(placeId)
    if (result === undefined) continue

    changed = true
    if (result === null) {
      delete placeRefs[field]
      continue
    }

    placeRefs[field] = result.id
    addressInputs[field] = result.name
    if (field === 'homebase') {
      homebaseCoords = result.coords
    } else {
      coords[field] = result.coords
    }
  }

  const additionalHomebases = metadata.additionalHomebases?.map(homebase => {
    if (!homebase.placeId) return homebase
    const result = rewrite(homebase.placeId)
    if (result === undefined) return homebase

    changed = true
    if (result === null) {
      const { placeId: _placeId, ...unlinked } = homebase
      return unlinked
    }
    return { ...homebase, placeId: result.id, label: result.name, coords: result.coords }
  })

  if (!changed) return undefined

  const updated: MappingMetadata = {
    ...metadata,
    coords,
    addressInputs,
    additionalHomebases,
    placeRefs,
    lastUpdated: new Date().toISOString(),
  }
  if (homebaseCoords) {
    updated.homebaseCoords = homebaseCoords
  } else {
    delete updated.homebaseCoords
  }
  if (!additionalHomebases) delete updated.additionalHomebases
  return updated
}

export function rewriteYearPlaceRef(
  year: YearMetadata,
  rewrite: PlaceRewrite
): YearMetadata | undefined {
  if (!year.startingPlaceId) return undefined
  const result = rewrite(year.startingPlaceId)
  if (result === undefined) return undefined

  const updated: YearMetadata = { ...year, updatedAt: new Date().toISOString() }
  if (result === null) {
    delete updated.startingPlaceId
  } else {
    updated.startingPlaceId = result.id
    updated.startingLocationInput = result.name
    updated.startingCoords = result.coords
  }
  return updated
}

/**
 * Sets (or clears, with null) one place field of a metadata record from a selection.
 */
export function applySelectionToMetadata(
  metadata: MappingMetadata,
  field: PlaceFieldKey,
  selection: PlaceSelection | null
): MappingMetadata {
  const placeRefs = { ...(metadata.placeRefs || {}) }
  if (selection?.placeId) {
    placeRefs[field] = selection.placeId
  } else {
    delete placeRefs[field]
  }

  const updated: MappingMetadata = {
    ...metadata,
    placeRefs,
    addressInputs: {
      origin: metadata.addressInputs?.origin || '',
      destination: metadata.addressInputs?.destination || '',
      homebase: metadata.addressInputs?.homebase || '',
      [field]: selection?.text || '',
    },
    lastUpdated: new Date().toISOString(),
  }

  if (field === 'homebase') {
    if (selection) {
      updated.homebaseCoords = selection.coords
      updated.stayIntentOverride = 'OVERNIGHT'
    } else {
      delete updated.homebaseCoords
    }
  } else {
    updated.coords = { ...metadata.coords, [field]: selection ? selection.coords : [0, 0] }
  }

  return updated
}

// ============ Ranking ============

function locationsMatch(a?: Location, b?: Location): boolean {
  if (!a || !b) return false
  return a.country === b.country && (a.state || '') === (b.state || '')
}

/**
 * Ranks saved places for a field.
 * With an empty query, returns context suggestions only: places in the field's
 * state/country, plus airports for airport fields. With a query, matches on
 * name or address anywhere, still ranked by context.
 */
export function rankPlaces(
  places: SavedPlace[],
  usage: Map<string, number>,
  context: PlaceContext,
  query = '',
  limit = 6
): SavedPlace[] {
  const normalizedQuery = query.trim().toLowerCase()

  const score = (place: SavedPlace) => {
    let value = 0
    if (locationsMatch(place.location, context.location)) value += 4
    if (place.kind === context.preferKind) value += 3
    if (normalizedQuery && place.name.toLowerCase().startsWith(normalizedQuery)) value += 2
    return value + Math.log2(1 + (usage.get(place.id) || 0))
  }

  const candidates = places.filter(place => {
    if (normalizedQuery) {
      return (
        place.name.toLowerCase().includes(normalizedQuery) ||
        Boolean(place.address?.toLowerCase().includes(normalizedQuery))
      )
    }
    if (context.preferKind === 'AIRPORT') return place.kind === 'AIRPORT'
    if (!context.location) return place.kind === context.preferKind
    return locationsMatch(place.location, context.location)
  })

  return candidates
    .map(place => ({ place, score: score(place) }))
    .sort((a, b) => b.score - a.score || a.place.name.localeCompare(b.place.name))
    .slice(0, limit)
    .map(item => item.place)
}

// ============ Seeding from existing prep data ============

type ReferenceTarget =
  | { type: 'field'; entryId: string; field: PlaceFieldKey }
  | { type: 'additionalHomebase'; entryId: string; homebaseId: string }
  | { type: 'year'; year: number }

interface PlaceReference {
  text: string
  coords: Coord
  isAirportField: boolean
  isStay: boolean
  location?: Location
  target: ReferenceTarget
}

interface SeedPlacesInput {
  entries: TravelEntry[]
  metadata: MappingMetadata[]
  yearMetadata: YearMetadata[]
  existingPlaces?: SavedPlace[]
}

export interface SeedPlacesResult {
  places: SavedPlace[] // Newly created places only
  metadata: MappingMetadata[] // Records that changed
  yearMetadata: YearMetadata[] // Records that changed
}

/**
 * Builds saved places from typed addresses in existing prep data and links the
 * trips to them. Pins within PLACE_MERGE_DISTANCE_METERS become one place, which
 * merges spelling variants of the same address. Airport codes in the built-in
 * table take the table's coordinates, which corrects older bad airport pins.
 * Auto-filled coordinates (no typed text) are not turned into places.
 */
export function seedPlacesFromPrepData({
  entries,
  metadata,
  yearMetadata,
  existingPlaces = [],
}: SeedPlacesInput): SeedPlacesResult {
  const sortedEntries = getMappableTravelEntries(entries)
  const entryIndexById = new Map(sortedEntries.map((entry, index) => [entry.id, index]))
  const references: PlaceReference[] = []

  const addReference = (reference: PlaceReference) => {
    if (reference.text.trim() && isUsableCoord(reference.coords)) {
      references.push({ ...reference, text: reference.text.trim() })
    }
  }

  for (const item of metadata) {
    const entryIndex = entryIndexById.get(item.entryId)
    const entry = entryIndex === undefined ? undefined : sortedEntries[entryIndex]
    const previousEntry = entryIndex ? sortedEntries[entryIndex - 1] : undefined
    const isFlight = item.travelMethod === 'FLIGHT'

    if (!item.placeRefs?.origin) {
      addReference({
        text: item.addressInputs?.origin || '',
        coords: item.coords.origin,
        isAirportField: isFlight,
        isStay: false,
        location: previousEntry?.location,
        target: { type: 'field', entryId: item.entryId, field: 'origin' },
      })
    }
    if (!item.placeRefs?.destination) {
      addReference({
        text: item.addressInputs?.destination || '',
        coords: item.coords.destination,
        isAirportField: isFlight,
        isStay: false,
        location: entry?.location,
        target: { type: 'field', entryId: item.entryId, field: 'destination' },
      })
    }
    if (!item.placeRefs?.homebase && item.homebaseCoords) {
      addReference({
        text: item.addressInputs?.homebase || '',
        coords: item.homebaseCoords,
        isAirportField: false,
        isStay: true,
        location: entry?.location,
        target: { type: 'field', entryId: item.entryId, field: 'homebase' },
      })
    }
    for (const homebase of item.additionalHomebases || []) {
      if (homebase.placeId) continue
      addReference({
        text: homebase.label,
        coords: homebase.coords,
        isAirportField: false,
        isStay: true,
        location: entry?.location,
        target: { type: 'additionalHomebase', entryId: item.entryId, homebaseId: homebase.id },
      })
    }
  }

  for (const year of yearMetadata) {
    if (year.startingPlaceId || !year.startingCoords) continue
    addReference({
      text: year.startingLocationInput,
      coords: year.startingCoords,
      isAirportField: false,
      isStay: true,
      target: { type: 'year', year: year.year },
    })
  }

  // Link to existing places first, then cluster the rest.
  const placeIdByReference = new Map<PlaceReference, string>()
  const clusters: PlaceReference[][] = []

  for (const reference of references) {
    const existing = existingPlaces.find(place => (
      distanceMeters(place.coords, reference.coords) <= PLACE_MERGE_DISTANCE_METERS
    ))
    if (existing) {
      placeIdByReference.set(reference, existing.id)
      continue
    }

    const airportCode = parseAirportCode(reference.text)
    const cluster = clusters.find(candidate => (
      (airportCode && candidate.some(other => parseAirportCode(other.text) === airportCode)) ||
      distanceMeters(candidate[0].coords, reference.coords) <= PLACE_MERGE_DISTANCE_METERS
    ))
    if (cluster) {
      cluster.push(reference)
    } else {
      clusters.push([reference])
    }
  }

  // Same typed address with slightly different pins (re-geocoded on different
  // days) is still one place, as long as the pins are reasonably close.
  for (let index = clusters.length - 1; index > 0; index -= 1) {
    const name = normalizePlaceText(pickPlaceName(clusters[index].map(reference => reference.text)))
    const target = clusters.slice(0, index).find(candidate => (
      normalizePlaceText(pickPlaceName(candidate.map(reference => reference.text))) === name &&
      distanceMeters(candidate[0].coords, clusters[index][0].coords) <= SAME_NAME_MERGE_DISTANCE_METERS
    ))
    if (target) {
      target.push(...clusters[index])
      clusters.splice(index, 1)
    }
  }

  const newPlaces = clusters.map(cluster => {
    const place = buildPlaceFromCluster(cluster)
    for (const reference of cluster) placeIdByReference.set(reference, place.id)
    return place
  })

  // Write the links, then copy each place's canonical name/coords onto its trips.
  const placesById = new Map([...existingPlaces, ...newPlaces].map(place => [place.id, place]))
  const linkedMetadata = new Map<string, MappingMetadata>()
  const linkedYears = new Map<number, YearMetadata>()
  const metadataByEntryId = new Map(metadata.map(item => [item.entryId, item]))
  const yearsByYear = new Map(yearMetadata.map(year => [year.year, year]))

  for (const [reference, placeId] of placeIdByReference) {
    const { target } = reference
    if (target.type === 'year') {
      const year = linkedYears.get(target.year) || { ...yearsByYear.get(target.year)! }
      year.startingPlaceId = placeId
      linkedYears.set(target.year, year)
      continue
    }

    const item = linkedMetadata.get(target.entryId) || { ...metadataByEntryId.get(target.entryId)! }
    if (target.type === 'field') {
      item.placeRefs = { ...(item.placeRefs || {}), [target.field]: placeId }
    } else {
      item.additionalHomebases = (item.additionalHomebases || []).map(homebase => (
        homebase.id === target.homebaseId ? { ...homebase, placeId } : homebase
      ))
    }
    linkedMetadata.set(target.entryId, item)
  }

  const applyPlace: PlaceRewrite = placeId => placesById.get(placeId)

  return {
    places: newPlaces,
    metadata: Array.from(linkedMetadata.values()).map(item => (
      rewriteMetadataPlaceRefs(item, applyPlace) || item
    )),
    yearMetadata: Array.from(linkedYears.values()).map(year => (
      rewriteYearPlaceRef(year, applyPlace) || year
    )),
  }
}

function mostCommon<T>(values: T[], key: (value: T) => string): T | undefined {
  const counts = new Map<string, { value: T; count: number }>()
  for (const value of values) {
    const k = key(value)
    const existing = counts.get(k)
    if (existing) {
      existing.count += 1
    } else {
      counts.set(k, { value, count: 1 })
    }
  }
  let best: { value: T; count: number } | undefined
  for (const candidate of counts.values()) {
    if (!best || candidate.count > best.count) best = candidate
  }
  return best?.value
}

function countUppercase(text: string): number {
  return (text.match(/[A-Z]/g) || []).length
}

/**
 * Picks the most-used spelling, preferring the better-capitalized variant
 * ("50 Revere Ct Deerfield" over "50 revere ct Deerfield").
 */
function normalizePlaceText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim()
}

function pickPlaceName(texts: string[]): string {
  const winningGroup = normalizePlaceText(mostCommon(texts, normalizePlaceText) || texts[0])
  return texts
    .filter(text => normalizePlaceText(text) === winningGroup)
    .sort((a, b) => countUppercase(b) - countUppercase(a))[0]
}

function buildPlaceFromCluster(cluster: PlaceReference[]): SavedPlace {
  const airportCodes = cluster
    .map(reference => parseAirportCode(reference.text))
    .filter((code): code is string => Boolean(code))
  const airportCode = mostCommon(airportCodes, code => code)
  const knownAirport = airportCode ? getKnownAirport(airportCode) : undefined
  const isAirport = Boolean(airportCode) || cluster.some(reference => reference.isAirportField)

  const kind: PlaceKind = isAirport
    ? 'AIRPORT'
    : cluster.some(reference => reference.isStay) ? 'STAY' : 'OTHER'
  const name = airportCode || pickPlaceName(cluster.map(reference => reference.text))
  const coords = knownAirport?.coords ||
    mostCommon(cluster, reference => reference.coords.map(value => value.toFixed(5)).join(','))!.coords
  const location = mostCommon(
    cluster.filter(reference => reference.location).map(reference => reference.location!),
    value => `${value.country}|${value.state || ''}`
  )

  return createPlace({ name, kind, coords, address: knownAirport?.address, location })
}
