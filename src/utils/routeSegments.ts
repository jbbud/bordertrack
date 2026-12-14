import {
  ConnectorRole,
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

  // Road trips: legs of one multi-state drive. Their auto-filled coordinates are
  // not trusted (older map prep wrote the whole trip's endpoints into every leg),
  // so routing sees only what was typed or picked for them.
  const journeyLegs = findDriveJourneyLegs(sortedEntries, metadataByEntryId, classifications)
  const routeMetadataByEntryId = getRouteMetadataForJourneys(sortedEntries, metadataByEntryId, journeyLegs)

  const segments: RouteSegment[] = []

  for (let index = 0; index < sortedEntries.length; index += 1) {
    const toEntry = sortedEntries[index]
    const entryYear = new Date(toEntry.timestamp).getFullYear()

    if (selectedYear && entryYear !== selectedYear) {
      continue
    }

    const fromEntry = index > 0 ? sortedEntries[index - 1] : undefined
    const nextEntry = index < sortedEntries.length - 1 ? sortedEntries[index + 1] : undefined
    const entryMetadata = routeMetadataByEntryId.get(toEntry.id)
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
      nextEntry ? routeMetadataByEntryId.get(nextEntry.id) : undefined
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
      metadataByEntryId: routeMetadataByEntryId,
      entryMetadata,
      classification,
      previousClassification: fromClassification,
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
        connector: 'BEFORE',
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
      metadata: metadataByEntryId.get(toEntry.id), // as stored; routing used entryMetadata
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
        connector: 'AFTER',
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
      metadata: metadataByEntryId.get(toEntry.id), // as stored; routing used entryMetadata
      locationLabel: toLabel,
      fromEntry,
      startsFromYearStart: false,
    }))
  }

  linkDriveJourneys(segments, sortedEntries, journeyLegs)
  return connectExplicitGaps(segments)
}

/** Below this, consecutive routes are treated as meeting. */
const CONTINUITY_TOLERANCE_METERS = 50

function isRoughPoint(coords: Coord, location: Location): boolean {
  const rough = getRoughLocationCoords(location)
  return Boolean(rough && coordsAreClose(coords, rough)) || coordsAreClose(coords, WORLD_PLACEHOLDER_COORDS)
}

/**
 * Where one route ends somewhere other than where the next begins, and both
 * points are real places in the same state/country, the traveler moved between
 * them without logging a crossing (e.g. from an errand address to a different
 * pickup point, or from the arrival gate to a different terminal). Draw that
 * move as an inferred connector instead of letting the marker jump.
 * Rough centroid points are left alone: connecting them would invent travel.
 */
function connectExplicitGaps(segments: RouteSegment[]): RouteSegment[] {
  const result: RouteSegment[] = []

  segments.forEach((segment, index) => {
    const previous = index > 0 ? segments[index - 1] : undefined
    const sameJourney = previous?.journey && segment.journey && previous.journey.id === segment.journey.id
    const from = previous?.coords.destination
    const to = segment.coords.origin

    if (
      previous && from && !sameJourney &&
      areSameLocation(previous.toLocation, segment.fromLocation) &&
      !isRoughPoint(from, previous.toLocation) &&
      !isRoughPoint(to, segment.fromLocation) &&
      distanceBetween(from, to) > CONTINUITY_TOLERANCE_METERS
    ) {
      const place = getLocationDisplayName(segment.fromLocation)
      result.push(createGapSegment({
        id: `gap:continuity:${previous.id}->${segment.id}`,
        connector: 'CONTINUITY',
        fromEntry: segment.fromEntry,
        toEntry: segment.toEntry,
        fromLocation: previous.toLocation,
        toLocation: segment.fromLocation,
        fromLabel: `${previous.toLabel} (end of previous route)`,
        toLabel: `${segment.toLabel} route start`,
        origin: from,
        destination: to,
        startsFromYearStart: false,
        warnings: [`Inferred move within ${place}: the previous route ends at a different place than this one starts.`],
      }))
    }
    result.push(segment)
  })

  return result
}

function distanceBetween(a: Coord, b: Coord): number {
  const toRadians = Math.PI / 180
  const h =
    Math.sin(((b[0] - a[0]) * toRadians) / 2) ** 2 +
    Math.cos(a[0] * toRadians) * Math.cos(b[0] * toRadians) * Math.sin(((b[1] - a[1]) * toRadians) / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.sqrt(h))
}

// ============ Road trips (drive journeys) ============

interface JourneyLegInfo {
  journeyId: string
  legIndex: number
  legCount: number
}

function hasTypedInput(metadata: MappingMetadata | undefined, field: 'origin' | 'destination'): boolean {
  return Boolean(metadata?.addressInputs?.[field]?.trim())
}

/**
 * Finds multi-state road trips: maximal runs of consecutive DRIVE legs where
 * every intermediate arrival is a same-day pass-through. Keyed by entry index
 * of the leg's arrival entry.
 */
export function findDriveJourneyLegs(
  entries: TravelEntry[],
  metadataByEntryId: Map<string, MappingMetadata>,
  classifications: RouteSegmentClassification[]
): Map<number, JourneyLegInfo> {
  const legs = new Map<number, JourneyLegInfo>()
  const isDriveLeg = (index: number) => (
    index > 0 && metadataByEntryId.get(entries[index].id)?.travelMethod === 'DRIVE'
  )

  let index = 1
  while (index < entries.length) {
    if (!isDriveLeg(index)) {
      index += 1
      continue
    }

    let end = index
    while (
      end + 1 < entries.length &&
      classifications[end] === 'DRIVE_THROUGH' &&
      isDriveLeg(end + 1)
    ) {
      end += 1
    }

    if (end > index) {
      const journeyId = `journey:${entries[index].id}`
      for (let legIndex = index; legIndex <= end; legIndex += 1) {
        legs.set(legIndex, { journeyId, legIndex: legIndex - index, legCount: end - index + 1 })
      }
    }
    index = end + 1
  }

  return legs
}

/**
 * Metadata as routing should see it for road-trip legs: only the first leg's
 * typed origin, and typed destinations, are kept. Everything else becomes
 * unset so the normal anchor logic (stays, homebases, airports) applies.
 */
function getRouteMetadataForJourneys(
  entries: TravelEntry[],
  metadataByEntryId: Map<string, MappingMetadata>,
  journeyLegs: Map<number, JourneyLegInfo>
): Map<string, MappingMetadata> {
  if (journeyLegs.size === 0) return metadataByEntryId

  const routeMetadata = new Map(metadataByEntryId)
  for (const [entryIndex, leg] of journeyLegs) {
    const metadata = metadataByEntryId.get(entries[entryIndex].id)
    if (!metadata) continue

    const keepOrigin = leg.legIndex === 0 && hasTypedInput(metadata, 'origin')
    const keepDestination = hasTypedInput(metadata, 'destination')
    routeMetadata.set(metadata.entryId, {
      ...metadata,
      coords: {
        origin: keepOrigin ? metadata.coords.origin : [0, 0],
        destination: keepDestination ? metadata.coords.destination : [0, 0],
      },
      addressInputs: {
        origin: keepOrigin ? metadata.addressInputs?.origin || '' : '',
        destination: keepDestination ? metadata.addressInputs?.destination || '' : '',
        homebase: metadata.addressInputs?.homebase || '',
      },
    })
  }
  return routeMetadata
}

/**
 * Chains road-trip legs end to end and records the whole trip on each leg.
 * Until the visualization splits the real route at the borders, an
 * intermediate leg ends at its pinned stop or its state's rough anchor.
 * A typed intermediate destination at the trip's end is treated as the trip's
 * end (a common prep mistake), not as a stop.
 */
function linkDriveJourneys(
  segments: RouteSegment[],
  entries: TravelEntry[],
  journeyLegs: Map<number, JourneyLegInfo>
): void {
  if (journeyLegs.size === 0) return

  const infoByEntryId = new Map<string, JourneyLegInfo>()
  for (const [entryIndex, info] of journeyLegs) {
    infoByEntryId.set(entries[entryIndex].id, info)
  }

  const legsByJourney = new Map<string, { info: JourneyLegInfo; segment: RouteSegment }[]>()
  for (const segment of segments) {
    const info = segment.kind === 'TRAVEL' ? infoByEntryId.get(segment.toEntry.id) : undefined
    if (!info) continue
    const legs = legsByJourney.get(info.journeyId) || []
    legs.push({ info, segment })
    legsByJourney.set(info.journeyId, legs)
  }

  for (const [journeyId, legs] of legsByJourney) {
    legs.sort((a, b) => a.info.legIndex - b.info.legIndex)
    const first = legs[0].segment
    const last = legs[legs.length - 1].segment
    const origin = first.coords.origin
    const destination = last.coords.destination
    const isComplete = legs.length === legs[0].info.legCount
    // A trip is as good as its two ends: real places (stay, airport, typed
    // address) rather than a state's rough centre.
    const roughEnds = Number(isRoughPoint(origin, first.fromLocation)) + Number(isRoughPoint(destination, last.toLocation))
    const quality: RouteSegmentQuality = roughEnds === 0 ? 'PREPPED' : roughEnds === 1 ? 'PARTIAL' : 'ROUGH'

    legs.forEach(({ info, segment }, position) => {
      const isLast = position === legs.length - 1
      const typedDestination = !isLast && hasTypedInput(segment.metadata, 'destination') &&
        isUsableCoord(segment.metadata?.coords.destination)
        ? segment.metadata!.coords.destination
        : undefined
      const stop = typedDestination && !coordsAreClose(typedDestination, destination, 0.01)
        ? typedDestination
        : undefined

      if (position > 0) {
        segment.coords = { ...segment.coords, origin: legs[position - 1].segment.coords.destination }
      }
      if (!isLast && typedDestination && !stop) {
        segment.coords = {
          ...segment.coords,
          destination: getRoughLocationCoords(segment.toLocation) || segment.coords.destination,
        }
      }

      segment.geometryMode = 'DRIVING'
      segment.quality = quality
      segment.journey = { id: journeyId, legIndex: info.legIndex, legCount: info.legCount, origin, destination, stop }
      // Leg-level prep warnings no longer apply: the trip is routed as a whole.
      segment.warnings = segment.warnings.filter(warning => (
        !warning.startsWith('Some prep data is incomplete') &&
        !warning.startsWith('Using rough centroid')
      ))
      if (!isComplete) {
        segment.warnings.push('Part of a road trip that crosses into another year; the route is not split at borders.')
      }
    })
  }
}

function getRouteEndpoints({
  entryIndex,
  entries,
  metadataByEntryId,
  entryMetadata,
  classification,
  previousClassification,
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
  previousClassification?: RouteSegmentClassification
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

    if (!hasCustomOriginInput && previousClassification === 'ERRAND_STOP' && previousErrandDestinationIsExplicit) {
      if (!coordsAreClose(origin, previousMetadata!.coords.destination)) {
        warnings.push(`Using ${getLocationDisplayName(previousEntry!.location)}'s errand destination as the drive origin.`)
      }
      origin = previousMetadata!.coords.destination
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
  connector,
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
  connector: ConnectorRole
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
    connector,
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
      connector: 'HOMEBASE',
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
  // Pass-throughs and errand destinations never get inferred connectors.
  // Errand returns do when the stay point is a real place (homebase/airport):
  // e.g. back at the homebase, then driving to the airport for a flight.
  if (classification === 'DRIVE_THROUGH' || classification === 'ERRAND_STOP') {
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

  // Coming back from an errand is an errand return, unless the user said they
  // stayed the night here afterwards.
  const explicitlyOvernight =
    Boolean(nextEntry) && metadataByEntryId.get(currentEntry.id)?.stayIntentOverride === 'OVERNIGHT'
  if (
    !explicitlyOvernight &&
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
