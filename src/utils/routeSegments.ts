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
import { isEffectiveOvernightStay } from './timeCalc'

type Coord = [number, number]
type StayAnchorSource = 'HOMEBASE' | 'AIRPORT' | 'CENTROID' | 'FALLBACK'
type StayAnchorRole = 'arrival' | 'departure'

interface AnchorCoords {
  coords: Coord
  warning: string
}

interface StayAnchor {
  coords: Coord
  source: StayAnchorSource
}

interface HomebasePoint {
  id: string
  label: string
  coords: Coord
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
  const classifications = sortedEntries.map((entry, index) => (
    classifyDestinationStop(
      index > 1 ? sortedEntries[index - 2] : undefined,
      index > 0 ? sortedEntries[index - 1] : undefined,
      entry,
      index < sortedEntries.length - 1 ? sortedEntries[index + 1] : undefined,
      metadataByEntryId
    )
  ))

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
    const classification = classifications[index]
    const fromClassification = fromEntry ? classifications[index - 1] : undefined
    const startsFromYearStart =
      Boolean(selectedYear && yearMetadata?.startingCoords && firstEntryForYear?.id === toEntry.id)

    const fromAnchorWarnings: string[] = []
    const toAnchorWarnings: string[] = []
    const fromAnchor = startsFromYearStart
      ? { coords: yearMetadata!.startingCoords!, source: 'HOMEBASE' as const }
      : fromEntry
        ? getStayAnchor(index - 1, sortedEntries, metadataByEntryId, classifications, fromAnchorWarnings, 'departure')
        : getStayAnchor(index, sortedEntries, metadataByEntryId, classifications, fromAnchorWarnings, 'arrival')
    const toAnchor = getStayAnchor(index, sortedEntries, metadataByEntryId, classifications, toAnchorWarnings, 'arrival')

    const travelMethod = entryMetadata?.travelMethod || inferDefaultTravelMethod(toEntry, fromEntry)
    const metadataOriginIsUsable = isUsableCoord(entryMetadata?.coords.origin)
    const metadataDestinationIsUsable = isUsableCoord(entryMetadata?.coords.destination)
    const errandStopDestinationIsExplicit = isExplicitErrandDestination(
      classification,
      entryMetadata,
      metadataDestinationIsUsable,
      fromAnchor.coords,
      toAnchor.coords,
      nextEntry ? metadataByEntryId.get(nextEntry.id) : undefined
    )
    const hasEffectiveDestination =
      classification === 'ERRAND_STOP' ? errandStopDestinationIsExplicit : metadataDestinationIsUsable
    const hasCompleteMetadata = Boolean(entryMetadata && metadataOriginIsUsable && hasEffectiveDestination)
    const hasPartialMetadata = Boolean(entryMetadata && !hasCompleteMetadata)
    const quality = getSegmentQuality(hasCompleteMetadata, hasPartialMetadata)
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
      classification,
      fromAnchor: fromAnchor.coords,
      toAnchor: toAnchor.coords,
      fromAnchorSource: fromAnchor.source,
      toAnchorSource: toAnchor.source,
      metadataOriginIsUsable,
      metadataDestinationIsUsable,
    })

    const canCreatePreGap = Boolean(fromEntry || startsFromYearStart)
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
    if (!hasEffectiveDestination) {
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

    segments.push(...createInternalHomebaseSegments({
      entry: toEntry,
      metadata: entryMetadata,
      locationLabel: toLabel,
      fromEntry,
      startsFromYearStart: false,
    }))
  }

  return segments
}

function getRouteEndpoints({
  entryIndex,
  entries,
  metadataByEntryId,
  entryMetadata,
  classification,
  fromAnchor,
  toAnchor,
  fromAnchorSource,
  toAnchorSource,
  metadataOriginIsUsable,
  metadataDestinationIsUsable,
}: {
  entryIndex: number
  entries: TravelEntry[]
  metadataByEntryId: Map<string, MappingMetadata>
  entryMetadata?: MappingMetadata
  classification: RouteSegmentClassification
  fromAnchor: Coord
  toAnchor: Coord
  fromAnchorSource: StayAnchorSource
  toAnchorSource: StayAnchorSource
  metadataOriginIsUsable: boolean
  metadataDestinationIsUsable: boolean
}): RouteEndpoints {
  const entry = entries[entryIndex]
  const previousEntry = entryIndex > 0 ? entries[entryIndex - 1] : undefined
  const nextEntry = entryIndex < entries.length - 1 ? entries[entryIndex + 1] : undefined
  const previousMetadata = previousEntry ? metadataByEntryId.get(previousEntry.id) : undefined
  const nextMetadata = nextEntry ? metadataByEntryId.get(nextEntry.id) : undefined
  const previousErrandDestinationIsExplicit = hasSpecificErrandDestination(previousMetadata)
  const warnings: string[] = []
  let origin = metadataOriginIsUsable ? entryMetadata!.coords.origin : fromAnchor
  let destination = metadataDestinationIsUsable ? entryMetadata!.coords.destination : toAnchor
  const hasCustomOriginInput = Boolean(entryMetadata?.addressInputs?.origin?.trim())
  const hasCustomDestinationInput = Boolean(entryMetadata?.addressInputs?.destination?.trim())

  if (entryMetadata?.travelMethod === 'DRIVE') {
    if (classification === 'ERRAND_STOP') {
      if (!hasCustomOriginInput && !coordsAreClose(origin, fromAnchor)) {
        warnings.push('Using the prior stay/homebase point as the errand origin.')
        origin = fromAnchor
      }

      if (
        !isExplicitErrandDestination(
          classification,
          entryMetadata,
          metadataDestinationIsUsable,
          fromAnchor,
          toAnchor,
          nextMetadata
        )
      ) {
        if (!coordsAreClose(destination, origin)) {
          warnings.push('Errand destination needs a specific pin before this route can be mapped precisely.')
        }
        destination = origin
      }

      return { origin, destination, warnings }
    }

    if (classification === 'ERRAND_RETURN') {
      if (!hasCustomOriginInput && previousErrandDestinationIsExplicit) {
        if (!coordsAreClose(origin, previousMetadata!.coords.destination)) {
          warnings.push(`Using ${getLocationDisplayName(previousEntry!.location)}'s errand destination as the return origin.`)
        }
        origin = previousMetadata!.coords.destination
      } else if (!hasCustomOriginInput) {
        warnings.push('Errand return needs the previous errand destination pin before this route can be mapped precisely.')
      }

      if (!hasCustomDestinationInput && !coordsAreClose(destination, toAnchor)) {
        warnings.push('Using the homebase/stay point as the errand return destination.')
        destination = toAnchor
      }

      if (!hasCustomOriginInput && !previousErrandDestinationIsExplicit) {
        origin = destination
      }

      return { origin, destination, warnings }
    }

    if (!hasCustomOriginInput && fromAnchorSource === 'HOMEBASE' && !coordsAreClose(origin, fromAnchor)) {
      warnings.push('Using the prior stay/homebase point as the drive origin.')
      origin = fromAnchor
    }

    if (
      previousEntry &&
      !hasCustomOriginInput &&
      !isEffectiveOvernightStay(previousEntry, entry, previousMetadata) &&
      previousMetadata?.travelMethod === 'FLIGHT' &&
      isUsableCoord(previousMetadata.coords.destination)
    ) {
      if (!coordsAreClose(origin, previousMetadata.coords.destination)) {
        warnings.push(`Using ${getLocationDisplayName(previousEntry.location)}'s arrival airport as the drive origin.`)
      }
      origin = previousMetadata.coords.destination
    }

    if (!hasCustomDestinationInput && toAnchorSource === 'HOMEBASE' && !coordsAreClose(destination, toAnchor)) {
      warnings.push('Using the first stay/homebase point as the drive destination.')
      destination = toAnchor
    }

    if (
      nextEntry &&
      !hasCustomDestinationInput &&
      !isEffectiveOvernightStay(entry, nextEntry, entryMetadata) &&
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

function createInternalHomebaseSegments({
  entry,
  metadata,
  locationLabel,
  fromEntry,
  startsFromYearStart,
}: {
  entry: TravelEntry
  metadata?: MappingMetadata
  locationLabel: string
  fromEntry?: TravelEntry
  startsFromYearStart: boolean
}): RouteSegment[] {
  const homebases = getHomebasePoints(metadata, locationLabel)
  if (homebases.length < 2) return []

  const segments: RouteSegment[] = []
  for (let index = 1; index < homebases.length; index += 1) {
    const previousHomebase = homebases[index - 1]
    const nextHomebase = homebases[index]

    if (coordsAreClose(previousHomebase.coords, nextHomebase.coords)) continue

    segments.push(createGapSegment({
      id: `gap:homebase:${entry.id}:${previousHomebase.id}:${nextHomebase.id}:${index}`,
      fromEntry,
      toEntry: entry,
      fromLocation: entry.location,
      toLocation: entry.location,
      fromLabel: previousHomebase.label,
      toLabel: nextHomebase.label,
      origin: previousHomebase.coords,
      destination: nextHomebase.coords,
      startsFromYearStart,
      warnings: [
        `Inferred in-location drive route between overnight homebases in ${locationLabel}.`,
      ],
    }))
  }

  return segments
}

function shouldCreateConnector(
  anchor: StayAnchor,
  classification: RouteSegmentClassification | undefined
): boolean {
  if (
    classification === 'DRIVE_THROUGH' ||
    classification === 'ERRAND_STOP' ||
    classification === 'ERRAND_RETURN'
  ) {
    return false
  }

  return anchor.source === 'HOMEBASE' || anchor.source === 'AIRPORT'
}

function isExplicitErrandDestination(
  classification: RouteSegmentClassification,
  entryMetadata: MappingMetadata | undefined,
  metadataDestinationIsUsable: boolean,
  fromAnchor: Coord,
  toAnchor: Coord,
  nextMetadata?: MappingMetadata
): boolean {
  if (classification !== 'ERRAND_STOP') return metadataDestinationIsUsable
  if (!metadataDestinationIsUsable || !entryMetadata) return false
  if (entryMetadata.addressInputs?.destination?.trim()) return true

  const destination = entryMetadata.coords.destination
  if (!hasSpecificErrandDestination(entryMetadata)) return false
  if (coordsAreClose(destination, fromAnchor) || coordsAreClose(destination, toAnchor)) return false
  if (isUsableCoord(nextMetadata?.coords.origin) && coordsAreClose(destination, nextMetadata.coords.origin)) return false

  return true
}

function hasSpecificErrandDestination(metadata: MappingMetadata | undefined): boolean {
  if (!isUsableCoord(metadata?.coords.destination)) return false
  return Boolean(metadata.addressInputs?.destination?.trim())
}

function getHomebasePoints(metadata: MappingMetadata | undefined, locationLabel: string): HomebasePoint[] {
  const homebases: HomebasePoint[] = []

  if (isUsableCoord(metadata?.homebaseCoords)) {
    homebases.push({
      id: 'primary',
      label: metadata.addressInputs?.homebase?.trim() || `${locationLabel} homebase`,
      coords: metadata.homebaseCoords,
    })
  }

  for (const homebase of metadata?.additionalHomebases || []) {
    if (!isUsableCoord(homebase.coords)) continue
    homebases.push({
      id: homebase.id,
      label: homebase.label.trim() || `${locationLabel} homebase ${homebases.length + 1}`,
      coords: homebase.coords,
    })
  }

  return homebases
}

function getHomebaseAnchor(
  metadata: MappingMetadata | undefined,
  role: StayAnchorRole,
  locationLabel: string
): HomebasePoint | undefined {
  const homebases = getHomebasePoints(metadata, locationLabel)
  if (homebases.length === 0) return undefined
  return role === 'departure' ? homebases[homebases.length - 1] : homebases[0]
}

function getStayAnchor(
  entryIndex: number,
  entries: TravelEntry[],
  metadataByEntryId: Map<string, MappingMetadata>,
  classifications: RouteSegmentClassification[],
  warnings: string[],
  role: StayAnchorRole = 'arrival'
): StayAnchor {
  const entry = entries[entryIndex]
  const metadata = metadataByEntryId.get(entry.id)
  const classification = classifications[entryIndex]
  const homebaseAnchor = getHomebaseAnchor(metadata, role, getLocationDisplayName(entry.location))

  if (homebaseAnchor) {
    return {
      coords: homebaseAnchor.coords,
      source: 'HOMEBASE',
    }
  }

  const linkedErrandHomebase = classification === 'ERRAND_RETURN'
    ? getLinkedErrandHomebase(entryIndex, entries, metadataByEntryId)
    : undefined
  if (linkedErrandHomebase) {
    return {
      coords: linkedErrandHomebase,
      source: 'HOMEBASE',
    }
  }

  if (classification === 'OVERNIGHT_STAY' || classification === 'TERMINAL_STAY') {
    const knownHomebase = getKnownHomebaseForLocation(entryIndex, entries, metadataByEntryId, role)
    if (knownHomebase) {
      return {
        coords: knownHomebase,
        source: 'HOMEBASE',
      }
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

function getKnownHomebaseForLocation(
  entryIndex: number,
  entries: TravelEntry[],
  metadataByEntryId: Map<string, MappingMetadata>,
  role: StayAnchorRole
): Coord | undefined {
  const entry = entries[entryIndex]
  const locationLabel = getLocationDisplayName(entry.location)

  for (let index = entryIndex - 1; index >= 0; index -= 1) {
    const metadata = metadataByEntryId.get(entries[index].id)
    const homebaseAnchor = getHomebaseAnchor(metadata, role, locationLabel)
    if (areSameLocation(entries[index].location, entry.location) && homebaseAnchor) {
      return homebaseAnchor.coords
    }
  }

  for (let index = entryIndex + 1; index < entries.length; index += 1) {
    const metadata = metadataByEntryId.get(entries[index].id)
    const homebaseAnchor = getHomebaseAnchor(metadata, role, locationLabel)
    if (areSameLocation(entries[index].location, entry.location) && homebaseAnchor) {
      return homebaseAnchor.coords
    }
  }

  return undefined
}

function getLinkedErrandHomebase(
  entryIndex: number,
  entries: TravelEntry[],
  metadataByEntryId: Map<string, MappingMetadata>
): Coord | undefined {
  if (entryIndex < 2) return undefined

  const currentEntry = entries[entryIndex]
  const linkedStayEntry = entries[entryIndex - 2]
  const linkedStayMetadata = metadataByEntryId.get(linkedStayEntry.id)
  const linkedStayHomebase = getHomebaseAnchor(
    linkedStayMetadata,
    'arrival',
    getLocationDisplayName(linkedStayEntry.location)
  )

  if (
    areSameLocation(currentEntry.location, linkedStayEntry.location) &&
    linkedStayHomebase
  ) {
    return linkedStayHomebase.coords
  }

  return undefined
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
    !isEffectiveOvernightStay(entry, nextEntry, metadata) &&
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
  previousPreviousEntry: TravelEntry | undefined,
  previousEntry: TravelEntry | undefined,
  currentEntry: TravelEntry,
  nextEntry: TravelEntry | undefined,
  metadataByEntryId: Map<string, MappingMetadata>
): RouteSegmentClassification {
  const previousStayIsOvernight = previousEntry
    ? isEffectiveOvernightStay(
      previousEntry,
      currentEntry,
      metadataByEntryId.get(previousEntry.id)
    )
    : false

  if (
    previousPreviousEntry &&
    previousEntry &&
    areSameLocation(previousPreviousEntry.location, currentEntry.location) &&
    !previousStayIsOvernight
  ) {
    return 'ERRAND_RETURN'
  }

  if (!nextEntry) return 'TERMINAL_STAY'

  const currentStayIsOvernight = isEffectiveOvernightStay(
    currentEntry,
    nextEntry,
    metadataByEntryId.get(currentEntry.id)
  )

  if (
    previousEntry &&
    areSameLocation(previousEntry.location, nextEntry.location) &&
    !currentStayIsOvernight
  ) {
    return 'ERRAND_STOP'
  }

  if (currentStayIsOvernight) {
    return 'OVERNIGHT_STAY'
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
