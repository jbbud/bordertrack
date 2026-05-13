import {
  Location,
  MappingMetadata,
  RouteGeometryMode,
  RouteSegment,
  RouteSegmentClassification,
  RouteSegmentQuality,
  TravelEntry,
  TravelMethod,
  YearMetadata,
} from '../types/travel'
import {
  getFallbackLocationCoords,
  getRoughLocationCoords,
  hasSpecificLocationCentroid,
  WORLD_PLACEHOLDER_COORDS,
} from './centroids'
import { getLocationDisplayName } from './locations'
import { isOvernightStay } from './timeCalc'

type Coord = [number, number]
type StayAnchorSource = 'HOMEBASE' | 'AIRPORT' | 'CENTROID' | 'FALLBACK'

interface AnchorCoords {
  coords: Coord
  warning: string
}

interface StayAnchor {
  coords: Coord
  source: StayAnchorSource
}

interface BuildRouteSegmentsOptions {
  entries: TravelEntry[]
  metadata: MappingMetadata[]
  selectedYear?: number
  yearMetadata?: YearMetadata
}

interface RouteEndpoints {
  origin: Coord
  destination: Coord
  warnings: string[]
}

export function isDurationAdjustmentEntry(entry: TravelEntry): boolean {
  return entry.type === 'ManualAdjustment' && entry.notes?.includes('Duration adjustment') === true
}

export function getMappableTravelEntries(entries: TravelEntry[]): TravelEntry[] {
  return entries
    .filter(entry => !isDurationAdjustmentEntry(entry))
    .slice()
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
}

export function getAvailableTravelYears(entries: TravelEntry[]): number[] {
  return Array.from(
    new Set(getMappableTravelEntries(entries).map(entry => new Date(entry.timestamp).getFullYear()))
  ).sort((a, b) => b - a)
}

export function areSameLocation(a: Location, b: Location): boolean {
  return a.country === b.country && (a.state || '') === (b.state || '')
}

export function isUsableCoord(coords?: Coord): coords is Coord {
  if (!coords) return false
  const [lat, lng] = coords
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false
  return !(lat === 0 && lng === 0)
}

export function coordsAreClose(a: Coord, b: Coord, tolerance = 0.001): boolean {
  return Math.abs(a[0] - b[0]) <= tolerance && Math.abs(a[1] - b[1]) <= tolerance
}

export function buildRouteSegments({
  entries,
  metadata,
  selectedYear,
  yearMetadata,
}: BuildRouteSegmentsOptions): RouteSegment[] {
  const sortedEntries = getMappableTravelEntries(entries)
  const metadataByEntryId = new Map(metadata.map(item => [item.entryId, item]))
  const firstEntryForYear = selectedYear
    ? sortedEntries.find(entry => new Date(entry.timestamp).getFullYear() === selectedYear)
    : sortedEntries[0]

  const segments: RouteSegment[] = []

  for (let index = 0; index < sortedEntries.length; index += 1) {
    const toEntry = sortedEntries[index]
    const entryYear = new Date(toEntry.timestamp).getFullYear()

    if (selectedYear && entryYear !== selectedYear) {
      continue
    }

    const fromEntry = index > 0 ? sortedEntries[index - 1] : undefined
    const nextEntry = index < sortedEntries.length - 1 ? sortedEntries[index + 1] : undefined
    const entryMetadata = metadataByEntryId.get(toEntry.id)
    const startsFromYearStart =
      Boolean(selectedYear && yearMetadata?.startingCoords && firstEntryForYear?.id === toEntry.id)

    const fromAnchorWarnings: string[] = []
    const toAnchorWarnings: string[] = []
    const fromAnchor = startsFromYearStart
      ? { coords: yearMetadata!.startingCoords!, source: 'HOMEBASE' as const }
      : fromEntry
        ? getStayAnchor(index - 1, sortedEntries, metadataByEntryId, fromAnchorWarnings)
        : getStayAnchor(index, sortedEntries, metadataByEntryId, fromAnchorWarnings)
    const toAnchor = getStayAnchor(index, sortedEntries, metadataByEntryId, toAnchorWarnings)

    const metadataOriginIsUsable = isUsableCoord(entryMetadata?.coords.origin)
    const metadataDestinationIsUsable = isUsableCoord(entryMetadata?.coords.destination)
    const hasCompleteMetadata = Boolean(entryMetadata && metadataOriginIsUsable && metadataDestinationIsUsable)
    const hasPartialMetadata = Boolean(entryMetadata && !hasCompleteMetadata)
    const travelMethod = entryMetadata?.travelMethod || inferDefaultTravelMethod(toEntry, fromEntry)
    const quality = getSegmentQuality(hasCompleteMetadata, hasPartialMetadata)
    const classification = classifyDestinationStop(fromEntry, toEntry, nextEntry)
    const fromLabel = startsFromYearStart
      ? yearMetadata!.startingLocationInput || 'Year start'
      : fromEntry
        ? getLocationDisplayName(fromEntry.location)
        : 'Unknown start'
    const toLabel = getLocationDisplayName(toEntry.location)

    const endpoints = getRouteEndpoints({
      entryIndex: index,
      entries: sortedEntries,
      metadataByEntryId,
      entryMetadata,
      fromAnchor: fromAnchor.coords,
      toAnchor: toAnchor.coords,
      metadataOriginIsUsable,
      metadataDestinationIsUsable,
    })

    const canCreatePreGap = Boolean(fromEntry || startsFromYearStart)
    const fromClassification = fromEntry
      ? classifyDestinationStop(index > 1 ? sortedEntries[index - 2] : undefined, fromEntry, toEntry)
      : undefined
    if (
      canCreatePreGap &&
      shouldCreateConnector(fromAnchor, fromClassification) &&
      !coordsAreClose(fromAnchor.coords, endpoints.origin)
    ) {
      segments.push(createGapSegment({
        id: `gap:before:${createSegmentId(fromEntry, toEntry, startsFromYearStart)}`,
        fromEntry,
        toEntry,
        fromLocation: startsFromYearStart
          ? { country: 'Starting location' }
          : fromEntry?.location || toEntry.location,
        toLocation: toEntry.location,
        fromLabel,
        toLabel: `${toLabel} route start`,
        origin: fromAnchor.coords,
        destination: endpoints.origin,
        startsFromYearStart,
        warnings: [
          ...fromAnchorWarnings,
          'Inferred connector route from the stay/homebase point to the route endpoint.',
        ],
      }))
    }

    const travelWarnings = [...endpoints.warnings]
    if (!metadataOriginIsUsable && !canCreatePreGap) {
      travelWarnings.push(...fromAnchorWarnings)
    }
    if (!metadataDestinationIsUsable) {
      travelWarnings.push(...toAnchorWarnings)
    }
    if (quality === 'ROUGH') {
      travelWarnings.push('Using rough centroid coordinates. Prep this segment to upgrade the route.')
    } else if (quality === 'PARTIAL') {
      travelWarnings.push('Some prep data is incomplete, so missing coordinates are falling back to anchors or centroids.')
    }
    if (entryMetadata?.travelMethod === 'FLIGHT' && (!metadataOriginIsUsable || !metadataDestinationIsUsable)) {
      travelWarnings.push('Flight selected, but one or both airport coordinates are missing.')
    }
    if (!fromEntry && !startsFromYearStart) {
      travelWarnings.push('No previous log entry or year start location; using the destination as the origin.')
    }

    segments.push({
      id: createSegmentId(fromEntry, toEntry, startsFromYearStart),
      kind: 'TRAVEL',
      fromEntry,
      toEntry,
      metadata: entryMetadata,
      fromLocation: startsFromYearStart
        ? { country: 'Starting location' }
        : fromEntry?.location || toEntry.location,
      toLocation: toEntry.location,
      fromLabel,
      toLabel,
      travelMethod,
      coords: {
        origin: endpoints.origin,
        destination: endpoints.destination,
      },
      quality,
      classification,
      geometryMode: getGeometryMode(travelMethod, quality),
      warnings: travelWarnings,
      startsFromYearStart,
    })

    if (
      shouldCreateConnector(toAnchor, classification) &&
      !coordsAreClose(endpoints.destination, toAnchor.coords)
    ) {
      segments.push(createGapSegment({
        id: `gap:after:${createSegmentId(fromEntry, toEntry, startsFromYearStart)}`,
        fromEntry,
        toEntry,
        fromLocation: toEntry.location,
        toLocation: toEntry.location,
        fromLabel: `${toLabel} route end`,
        toLabel,
        origin: endpoints.destination,
        destination: toAnchor.coords,
        startsFromYearStart: false,
        warnings: [
          ...toAnchorWarnings,
          'Inferred connector route from the route endpoint to the stay/homebase point.',
        ],
      }))
    }
  }

  return segments
}

function getRouteEndpoints({
  entryIndex,
  entries,
  metadataByEntryId,
  entryMetadata,
  fromAnchor,
  toAnchor,
  metadataOriginIsUsable,
  metadataDestinationIsUsable,
}: {
  entryIndex: number
  entries: TravelEntry[]
  metadataByEntryId: Map<string, MappingMetadata>
  entryMetadata?: MappingMetadata
  fromAnchor: Coord
  toAnchor: Coord
  metadataOriginIsUsable: boolean
  metadataDestinationIsUsable: boolean
}): RouteEndpoints {
  const entry = entries[entryIndex]
  const previousEntry = entryIndex > 0 ? entries[entryIndex - 1] : undefined
  const nextEntry = entryIndex < entries.length - 1 ? entries[entryIndex + 1] : undefined
  const previousMetadata = previousEntry ? metadataByEntryId.get(previousEntry.id) : undefined
  const nextMetadata = nextEntry ? metadataByEntryId.get(nextEntry.id) : undefined
  const warnings: string[] = []
  let origin = metadataOriginIsUsable ? entryMetadata!.coords.origin : fromAnchor
  let destination = metadataDestinationIsUsable ? entryMetadata!.coords.destination : toAnchor
  const hasCustomOriginInput = Boolean(entryMetadata?.addressInputs?.origin?.trim())
  const hasCustomDestinationInput = Boolean(entryMetadata?.addressInputs?.destination?.trim())

  if (entryMetadata?.travelMethod === 'DRIVE') {
    if (
      previousEntry &&
      !hasCustomOriginInput &&
      !isOvernightStay(previousEntry, entry) &&
      previousMetadata?.travelMethod === 'FLIGHT' &&
      isUsableCoord(previousMetadata.coords.destination)
    ) {
      if (!coordsAreClose(origin, previousMetadata.coords.destination)) {
        warnings.push(`Using ${getLocationDisplayName(previousEntry.location)}'s arrival airport as the drive origin.`)
      }
      origin = previousMetadata.coords.destination
    }

    if (
      nextEntry &&
      !hasCustomDestinationInput &&
      !isOvernightStay(entry, nextEntry) &&
      nextMetadata?.travelMethod === 'FLIGHT' &&
      isUsableCoord(nextMetadata.coords.origin)
    ) {
      if (!coordsAreClose(destination, nextMetadata.coords.origin)) {
        warnings.push(`Using ${getLocationDisplayName(entry.location)}'s departure airport as the drive destination.`)
      }
      destination = nextMetadata.coords.origin
    }
  }

  return { origin, destination, warnings }
}

function createGapSegment({
  id,
  fromEntry,
  toEntry,
  fromLocation,
  toLocation,
  fromLabel,
  toLabel,
  origin,
  destination,
  startsFromYearStart,
  warnings,
}: {
  id: string
  fromEntry?: TravelEntry
  toEntry: TravelEntry
  fromLocation: Location
  toLocation: Location
  fromLabel: string
  toLabel: string
  origin: Coord
  destination: Coord
  startsFromYearStart: boolean
  warnings: string[]
}): RouteSegment {
  return {
    id,
    kind: 'GAP',
    fromEntry,
    toEntry,
    fromLocation,
    toLocation,
    fromLabel,
    toLabel,
    travelMethod: 'DRIVE',
    coords: { origin, destination },
    quality: 'PARTIAL',
    classification: 'SAME_DAY_STOP',
    geometryMode: 'DRIVING',
    warnings,
    startsFromYearStart,
  }
}

function shouldCreateConnector(
  anchor: StayAnchor,
  classification: RouteSegmentClassification | undefined
): boolean {
  const isTransientStop = classification === 'DRIVE_THROUGH' || classification === 'ERRAND_STOP'
  if (!isTransientStop) return true

  return anchor.source === 'HOMEBASE' || anchor.source === 'AIRPORT'
}

function getStayAnchor(
  entryIndex: number,
  entries: TravelEntry[],
  metadataByEntryId: Map<string, MappingMetadata>,
  warnings: string[]
): StayAnchor {
  const entry = entries[entryIndex]
  const metadata = metadataByEntryId.get(entry.id)

  if (isUsableCoord(metadata?.homebaseCoords)) {
    return {
      coords: metadata.homebaseCoords,
      source: 'HOMEBASE',
    }
  }

  const airportAnchor = getAirportStayAnchor(entryIndex, entries, metadataByEntryId)
  if (airportAnchor) {
    warnings.push(airportAnchor.warning)
    return {
      coords: airportAnchor.coords,
      source: 'AIRPORT',
    }
  }

  return getCoordsWithWarning(entry.location, warnings)
}

function getCoordsWithWarning(location: Location, warnings: string[]): StayAnchor {
  const roughCoords = getRoughLocationCoords(location)
  if (roughCoords) {
    if (!hasSpecificLocationCentroid(location)) {
      warnings.push(
        `Using a regional fallback centroid for ${getLocationDisplayName(location)}.`
      )
    }
    return {
      coords: roughCoords,
      source: 'CENTROID',
    }
  }

  warnings.push(
    `No centroid is configured for ${getLocationDisplayName(location)}; using a world placeholder.`
  )
  return {
    coords: getFallbackLocationCoords(location) || WORLD_PLACEHOLDER_COORDS,
    source: 'FALLBACK',
  }
}

function getAirportStayAnchor(
  entryIndex: number,
  entries: TravelEntry[],
  metadataByEntryId: Map<string, MappingMetadata>
): AnchorCoords | undefined {
  const entry = entries[entryIndex]
  const nextEntry = entries[entryIndex + 1]
  const metadata = metadataByEntryId.get(entry.id)
  const nextMetadata = nextEntry ? metadataByEntryId.get(nextEntry.id) : undefined

  if (
    nextEntry &&
    !isOvernightStay(entry, nextEntry) &&
    nextMetadata?.travelMethod === 'FLIGHT' &&
    isUsableCoord(nextMetadata.coords.origin)
  ) {
    return {
      coords: nextMetadata.coords.origin,
      warning: `Using ${getLocationDisplayName(entry.location)}'s departure airport as a temporary stay anchor.`,
    }
  }

  if (metadata?.travelMethod === 'FLIGHT' && isUsableCoord(metadata.coords.destination)) {
    return {
      coords: metadata.coords.destination,
      warning: `Using ${getLocationDisplayName(entry.location)}'s arrival airport as a temporary stay anchor.`,
    }
  }

  return undefined
}

function inferDefaultTravelMethod(_toEntry: TravelEntry, _fromEntry?: TravelEntry): TravelMethod {
  return 'OTHER'
}

function getSegmentQuality(hasCompleteMetadata: boolean, hasPartialMetadata: boolean): RouteSegmentQuality {
  if (hasCompleteMetadata) return 'PREPPED'
  if (hasPartialMetadata) return 'PARTIAL'
  return 'ROUGH'
}

function getGeometryMode(travelMethod: TravelMethod, quality: RouteSegmentQuality): RouteGeometryMode {
  if (travelMethod === 'FLIGHT' && quality === 'PREPPED') return 'GREAT_CIRCLE'
  if (travelMethod === 'DRIVE' && quality !== 'ROUGH') return 'DRIVING'
  return 'STRAIGHT'
}

function classifyDestinationStop(
  previousEntry: TravelEntry | undefined,
  currentEntry: TravelEntry,
  nextEntry: TravelEntry | undefined
): RouteSegmentClassification {
  if (!nextEntry) return 'TERMINAL_STAY'

  if (isOvernightStay(currentEntry, nextEntry)) {
    return 'OVERNIGHT_STAY'
  }

  if (previousEntry && areSameLocation(previousEntry.location, nextEntry.location)) {
    return 'ERRAND_STOP'
  }

  if (previousEntry && nextEntry) {
    return 'DRIVE_THROUGH'
  }

  return 'SAME_DAY_STOP'
}

function createSegmentId(
  fromEntry: TravelEntry | undefined,
  toEntry: TravelEntry,
  startsFromYearStart: boolean
): string {
  if (startsFromYearStart) {
    return `segment:year-start:${toEntry.id}`
  }

  return `segment:${fromEntry?.id || 'unknown-start'}:${toEntry.id}`
}
