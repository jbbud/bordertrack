/**
 * Map Prep View Component
 * Review and enrich travel entries with mapping metadata
 *
 * Every location is entered through PlaceField (saved places + map search).
 * Data is read live from IndexedDB, so edits made elsewhere (e.g. moving a
 * saved place's pin, which rewrites linked trips) show up immediately.
 */

import { useState, useEffect, useMemo } from 'react'
import { Card, Button, Modal } from '../ui'
import { TravelEntry, MappingMetadata, TravelMethod, StayIntentOverride, PlaceFieldKey } from '../../types/travel'
import {
  db,
  getAllMappingMetadata,
  getYearMetadata,
  setYearMetadata,
  clearMappingMetadataForEntries,
  deleteYearMetadata,
} from '../../db/schema'
import { getLocationDisplayName } from '../../utils/locations'
import { formatTimestampForDisplay, isEffectiveOvernightStay } from '../../utils/timeCalc'
import { areSameLocation, buildRouteSegments, coordsAreClose, getAvailableTravelYears, getMappableTravelEntries, isUsableCoord } from '../../utils/routeSegments'
import { applySelectionToMetadata, PlaceSelection } from '../../utils/places'
import { useLiveQuery } from '../../hooks/useLiveQuery'
import { PlacesProvider, usePlaces } from '../places/PlacesContext'
import { PlaceField } from '../places/PlaceField'
import { PlacesManager } from '../places/PlacesManager'

interface MapPrepViewProps {
  entries: TravelEntry[]
}

interface EntryWithMetadata extends TravelEntry {
  metadata?: MappingMetadata
}

const EMPTY_ADDRESS_INPUTS = { origin: '', destination: '', homebase: '' }

/** What a card needs to know about the road trip it belongs to. */
interface RoadTripCardInfo {
  legIndex: number
  legCount: number
  summary: string // e.g. "Ohio → Missouri via Indiana, Illinois"
  /** Typed value the router ignores on this card (entered before trips were grouped) */
  ignoredOrigin?: string
  ignoredDestination?: string
}

function createHomebaseStopId(): string {
  return `homebase-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * Read-modify-write one metadata record inside a transaction, so overlapping
 * updates to the same trip (e.g. auto-filling origin and destination) queue up
 * instead of overwriting each other.
 */
async function updateMetadata(
  entryId: string,
  update: (existing: MappingMetadata) => MappingMetadata | undefined
): Promise<void> {
  try {
    await db.transaction('rw', db.mappingMetadata, async () => {
      const existing = await db.mappingMetadata.get(entryId)
      if (!existing) return
      const updated = update(existing)
      if (updated) await db.mappingMetadata.put(updated)
    })
  } catch (error) {
    console.error('Failed to update mapping metadata:', error)
  }
}

export function MapPrepView(props: MapPrepViewProps) {
  return (
    <PlacesProvider>
      <MapPrepContent {...props} />
    </PlacesProvider>
  )
}

function MapPrepContent({ entries }: MapPrepViewProps) {
  const currentYear = new Date().getFullYear()
  const [selectedYear, setSelectedYear] = useState(currentYear)
  const [showResetConfirmation, setShowResetConfirmation] = useState(false)
  const [showPlacesManager, setShowPlacesManager] = useState(false)
  const [isResetting, setIsResetting] = useState(false)
  const { places } = usePlaces()

  const availableYears = useMemo(() => getAvailableTravelYears(entries), [entries])

  useEffect(() => {
    if (availableYears.length > 0 && !availableYears.includes(selectedYear)) {
      setSelectedYear(availableYears[0])
    }
  }, [availableYears, selectedYear])

  const mappableEntries = useMemo(() => getMappableTravelEntries(entries), [entries])

  // Filter entries by selected year (duration adjustments already excluded)
  const yearEntries = useMemo(() => (
    mappableEntries.filter(entry => new Date(entry.timestamp).getFullYear() === selectedYear)
  ), [mappableEntries, selectedYear])

  // Where you were before the year's first crossing: the context for "where did you start"
  const yearStartLocation = useMemo(() => {
    const firstIndex = mappableEntries.findIndex(entry => entry.id === yearEntries[0]?.id)
    return firstIndex > 0 ? mappableEntries[firstIndex - 1].location : undefined
  }, [mappableEntries, yearEntries])

  const allMetadata = useLiveQuery(() => getAllMappingMetadata(), [])
  const yearMeta = useLiveQuery(
    async () => (await getYearMetadata(selectedYear)) || null,
    [selectedYear]
  )

  const entriesWithMetadata = useMemo<EntryWithMetadata[]>(() => {
    const metadataByEntryId = new Map((allMetadata || []).map(item => [item.entryId, item]))
    return yearEntries.map(entry => ({ ...entry, metadata: metadataByEntryId.get(entry.id) }))
  }, [allMetadata, yearEntries])

  const loading = allMetadata === undefined || isResetting

  // Road trips as the map will draw them, so cards can show the same grouping.
  const roadTripByEntryId = useMemo(() => {
    const result = new Map<string, RoadTripCardInfo>()
    if (!allMetadata) return result

    const segments = buildRouteSegments({
      entries,
      metadata: allMetadata,
      selectedYear,
      yearMetadata: yearMeta || undefined,
    }).filter(segment => segment.kind === 'TRAVEL' && segment.journey)

    const trips = new Map<string, typeof segments>()
    for (const segment of segments) {
      trips.set(segment.journey!.id, [...(trips.get(segment.journey!.id) || []), segment])
    }

    for (const legs of trips.values()) {
      const states = legs.map(leg => leg.toLabel)
      const via = states.slice(0, -1)
      const summary = `${legs[0].fromLabel} → ${states[states.length - 1]}${via.length ? ` via ${via.join(', ')}` : ''}`
      for (const leg of legs) {
        const { legIndex, legCount, stop } = leg.journey!
        const typed = { ...EMPTY_ADDRESS_INPUTS, ...leg.metadata?.addressInputs }
        result.set(leg.toEntry.id, {
          legIndex,
          legCount,
          summary,
          ignoredOrigin: legIndex > 0 && typed.origin.trim() ? typed.origin : undefined,
          ignoredDestination: legIndex < legCount - 1 && typed.destination.trim() && !stop ? typed.destination : undefined,
        })
      }
    }
    return result
  }, [entries, allMetadata, selectedYear, yearMeta])

  const handleTravelMethodChange = async (entryId: string, travelMethod: TravelMethod) => {
    try {
      await db.transaction('rw', db.mappingMetadata, async () => {
        const existingMetadata = await db.mappingMetadata.get(entryId)
        await db.mappingMetadata.put({
          ...existingMetadata,
          entryId,
          travelMethod,
          coords: existingMetadata?.coords || {
            origin: [0, 0],
            destination: [0, 0],
          },
          source: 'USER_INPUT',
          lastUpdated: new Date().toISOString(),
        })
      })
    } catch (error) {
      console.error('Failed to update travel method:', error)
    }
  }

  const handlePlaceChange = (entryId: string, field: PlaceFieldKey, selection: PlaceSelection | null) => (
    updateMetadata(entryId, existing => applySelectionToMetadata(existing, field, selection))
  )

  const handleStayIntentOverrideChange = (entryId: string, stayIntentOverride: StayIntentOverride) => (
    updateMetadata(entryId, existing => {
      const updated: MappingMetadata = {
        ...existing,
        stayIntentOverride,
        addressInputs: { ...EMPTY_ADDRESS_INPUTS, ...existing.addressInputs },
        lastUpdated: new Date().toISOString(),
      }
      if (stayIntentOverride === 'SAME_DAY') {
        delete updated.homebaseCoords
        delete updated.additionalHomebases
        updated.addressInputs!.homebase = ''
        if (updated.placeRefs) {
          const { homebase: _homebase, ...otherRefs } = updated.placeRefs
          updated.placeRefs = otherRefs
        }
      }
      return updated
    })
  )

  const handleCoordsChange = (entryId: string, type: 'origin' | 'destination', coords: [number, number]) => (
    updateMetadata(entryId, existing => ({
      ...existing,
      coords: { ...existing.coords, [type]: coords },
      lastUpdated: new Date().toISOString(),
    }))
  )

  const handleAdditionalHomebaseAdd = (entryId: string, selection: PlaceSelection | null) => {
    if (!selection) return
    return updateMetadata(entryId, existing => ({
      ...existing,
      stayIntentOverride: 'OVERNIGHT',
      additionalHomebases: [
        ...(existing.additionalHomebases || []),
        {
          id: createHomebaseStopId(),
          label: selection.text,
          coords: selection.coords,
          placeId: selection.placeId,
        },
      ],
      lastUpdated: new Date().toISOString(),
    }))
  }

  const handleAdditionalHomebaseRemove = (entryId: string, homebaseId: string) => (
    updateMetadata(entryId, existing => ({
      ...existing,
      additionalHomebases: (existing.additionalHomebases || []).filter(homebase => homebase.id !== homebaseId),
      lastUpdated: new Date().toISOString(),
    }))
  )

  const handleAdditionalHomebaseMove = (entryId: string, homebaseId: string, direction: -1 | 1) => (
    updateMetadata(entryId, existing => {
      const additionalHomebases = [...(existing.additionalHomebases || [])]
      const currentIndex = additionalHomebases.findIndex(homebase => homebase.id === homebaseId)
      const nextIndex = currentIndex + direction
      if (currentIndex < 0 || nextIndex < 0 || nextIndex >= additionalHomebases.length) return undefined

      const [homebase] = additionalHomebases.splice(currentIndex, 1)
      additionalHomebases.splice(nextIndex, 0, homebase)
      return { ...existing, additionalHomebases, lastUpdated: new Date().toISOString() }
    })
  )

  const handleStartingPlaceChange = async (selection: PlaceSelection | null) => {
    try {
      await setYearMetadata({
        year: selectedYear,
        startingLocationInput: selection?.text || '',
        startingCoords: selection?.coords,
        startingPlaceId: selection?.placeId,
        updatedAt: new Date().toISOString(),
      })
    } catch (error) {
      console.error('Failed to save starting location:', error)
    }
  }

  const handleResetMapPrepMetadata = async () => {
    setShowResetConfirmation(false)
    setIsResetting(true)

    try {
      await clearMappingMetadataForEntries(yearEntries.map(entry => entry.id))
      await deleteYearMetadata(selectedYear)
    } catch (error) {
      console.error('Failed to reset map prep metadata:', error)
      alert('Reset failed. Please try again.')
    } finally {
      setIsResetting(false)
    }
  }

  if (availableYears.length === 0) {
    return (
      <Card className="text-center text-gray-500">
        <p>No travel entries found. Start logging your border crossings!</p>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      {/* Year Selection */}
      <Card>
        <div className="mb-4 flex items-center justify-between gap-2">
          <h3 className="text-lg font-semibold text-gray-900">Select Year for Mapping</h3>
          <Button variant="secondary" size="sm" onClick={() => setShowPlacesManager(true)}>
            📍 Places ({places.length})
          </Button>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(parseInt(e.target.value))}
            className="flex-1 px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {availableYears.map(year => (
              <option key={year} value={year}>{year}</option>
            ))}
          </select>
          <Button
            variant="danger"
            onClick={() => setShowResetConfirmation(true)}
            disabled={yearEntries.length === 0 || loading}
            size="sm"
          >
            Reset Map Prep Metadata
          </Button>
        </div>
        <p className="text-sm text-gray-600 mt-2">
          Found {yearEntries.length} entries for {selectedYear}
        </p>
      </Card>

      <PlacesManager isOpen={showPlacesManager} onClose={() => setShowPlacesManager(false)} />

      <Modal
        isOpen={showResetConfirmation}
        title="Reset Map Prep Metadata"
        onClose={() => setShowResetConfirmation(false)}
        onConfirm={handleResetMapPrepMetadata}
        confirmText="Reset"
        cancelText="Cancel"
        isConfirming={loading}
      >
        <p className="text-sm text-gray-700">
          This will remove all metadata stored for the Map Prep view for {selectedYear}, including imported path metadata and the starting location for the year.
        </p>
        <p className="text-sm text-red-600 mt-4">
          Entries from the standard log and stats pages will remain unchanged. Saved places are kept.
        </p>
      </Modal>

      {/* Starting Location for the Year */}
      <Card>
        <h3 className="text-lg font-semibold text-gray-900 mb-1">Where did you start {selectedYear}?</h3>
        <PlaceField
          label="Starting location"
          hint="Where you were before the first border crossing of the year."
          value={yearMeta ? {
            placeId: yearMeta.startingPlaceId,
            text: yearMeta.startingLocationInput,
            coords: yearMeta.startingCoords,
          } : undefined}
          context={{ location: yearStartLocation, preferKind: 'STAY' }}
          onChange={handleStartingPlaceChange}
        />
      </Card>

      {/* Entry Enrichment List */}
      {loading ? (
        <Card className="text-center py-8">
          <p className="text-gray-600">Loading mapping data...</p>
        </Card>
      ) : entriesWithMetadata.length === 0 ? (
        <Card className="text-center text-gray-500">
          <p>No entries found for {selectedYear}</p>
        </Card>
      ) : (
        <div className="space-y-3">
          {entriesWithMetadata.map((entry, index) => (
            <EntryEnrichmentCard
              key={entry.id}
              entry={entry}
              index={index}
              allEntries={entriesWithMetadata}
              onTravelMethodChange={handleTravelMethodChange}
              onCoordsChange={handleCoordsChange}
              onPlaceChange={handlePlaceChange}
              onAdditionalHomebaseAdd={handleAdditionalHomebaseAdd}
              onAdditionalHomebaseRemove={handleAdditionalHomebaseRemove}
              onAdditionalHomebaseMove={handleAdditionalHomebaseMove}
              onStayIntentOverrideChange={handleStayIntentOverrideChange}
              roadTrip={roadTripByEntryId.get(entry.id)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

interface EntryHandlers {
  onTravelMethodChange: (entryId: string, method: TravelMethod) => void
  onCoordsChange: (entryId: string, type: 'origin' | 'destination', coords: [number, number]) => void
  onPlaceChange: (entryId: string, field: PlaceFieldKey, selection: PlaceSelection | null) => Promise<void>
  onAdditionalHomebaseAdd: (entryId: string, selection: PlaceSelection | null) => Promise<void> | undefined
  onAdditionalHomebaseRemove: (entryId: string, homebaseId: string) => void
  onAdditionalHomebaseMove: (entryId: string, homebaseId: string, direction: -1 | 1) => void
  onStayIntentOverrideChange: (entryId: string, stayIntentOverride: StayIntentOverride) => void
}

interface EntryEnrichmentCardProps extends EntryHandlers {
  entry: EntryWithMetadata
  index: number
  allEntries: EntryWithMetadata[]
  roadTrip?: RoadTripCardInfo
}

function EntryEnrichmentCard({ entry, index, allEntries, roadTrip, onTravelMethodChange, ...handlers }: EntryEnrichmentCardProps) {
  const locationName = getLocationDisplayName(entry.location)
  const previousEntry = index > 0 ? allEntries[index - 1] : undefined
  const previousLocationName = previousEntry ? getLocationDisplayName(previousEntry.location) : 'Year start'
  const timestamp = formatTimestampForDisplay(entry.timestamp)

  return (
    <Card className="p-4">
      <div className="flex justify-between items-start mb-3">
        <div>
          <h4 className="font-medium text-gray-900">{previousLocationName} to {locationName}</h4>
          <p className="text-sm text-gray-600">Arrival: {timestamp}</p>
        </div>
      </div>

      {/* Travel Method Selection */}
      <div className="mb-3">
        <label className="block text-sm font-medium text-gray-700 mb-2">
          How did you travel here?
        </label>
        <div className="flex gap-2">
          {(['FLIGHT', 'DRIVE', 'OTHER'] as TravelMethod[]).map((method) => (
            <button
              key={method}
              onClick={() => onTravelMethodChange(entry.id, method)}
              className={`px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                entry.metadata?.travelMethod === method
                  ? 'bg-blue-100 text-blue-700 border-2 border-blue-300'
                  : 'bg-gray-100 text-gray-700 border-2 border-transparent hover:bg-gray-200'
              }`}
            >
              {method === 'FLIGHT' ? '✈️ Flight' :
               method === 'DRIVE' ? '🚗 Drive' : '🚢 Other'}
            </button>
          ))}
        </div>
      </div>

      {entry.metadata?.travelMethod && (
        <CoordinateInputs
          {...handlers}
          entryId={entry.id}
          travelMethod={entry.metadata.travelMethod}
          coords={entry.metadata.coords}
          currentEntry={entry}
          previousEntry={previousEntry}
          nextEntry={index < allEntries.length - 1 ? allEntries[index + 1] : undefined}
          allEntries={allEntries}
          index={index}
          roadTrip={roadTrip}
        />
      )}
    </Card>
  )
}

interface CoordinateInputsProps extends Omit<EntryHandlers, 'onTravelMethodChange'> {
  entryId: string
  travelMethod: TravelMethod
  coords: { origin: [number, number]; destination: [number, number] }
  currentEntry: EntryWithMetadata
  previousEntry?: EntryWithMetadata
  nextEntry?: EntryWithMetadata
  allEntries: EntryWithMetadata[]
  index: number
  roadTrip?: RoadTripCardInfo
}

function CoordinateInputs({
  entryId,
  travelMethod,
  coords,
  onCoordsChange,
  onPlaceChange,
  onAdditionalHomebaseAdd,
  onAdditionalHomebaseRemove,
  onAdditionalHomebaseMove,
  onStayIntentOverrideChange,
  currentEntry,
  previousEntry,
  nextEntry,
  allEntries,
  index,
  roadTrip
}: CoordinateInputsProps) {
  const metadata = currentEntry.metadata
  const location = currentEntry.location
  const locationName = location.state || location.country
  const localAddressInputs = { ...EMPTY_ADDRESS_INPUTS, ...metadata?.addressInputs }
  const placeRefs = metadata?.placeRefs || {}
  const homebaseCoords = metadata?.homebaseCoords
  const additionalHomebases = metadata?.additionalHomebases || []
  const [showDriveThroughDestination, setShowDriveThroughDestination] = useState(
    Boolean(localAddressInputs.destination.trim())
  )
  const previousPreviousEntry = index > 1 ? allEntries[index - 2] : undefined
  const isCurrentStayOvernight = isEffectiveOvernightStay(currentEntry, nextEntry, currentEntry.metadata)
  const showHomebase = isCurrentStayOvernight

  const isErrandStop = Boolean(
    previousEntry &&
    nextEntry &&
    !isCurrentStayOvernight &&
    areSameLocation(previousEntry.location, nextEntry.location)
  )
  const isErrandReturn = Boolean(
    previousPreviousEntry &&
    previousEntry &&
    !isEffectiveOvernightStay(previousEntry, currentEntry, previousEntry.metadata) &&
    areSameLocation(previousPreviousEntry.location, currentEntry.location)
  )

  const getPrimaryHomebaseCoords = (entry?: EntryWithMetadata): [number, number] | undefined => (
    isUsableCoord(entry?.metadata?.homebaseCoords) ? entry.metadata.homebaseCoords : undefined
  )

  const getLastHomebaseCoords = (entry?: EntryWithMetadata): [number, number] | undefined => {
    const primaryHomebaseCoords = getPrimaryHomebaseCoords(entry)
    const usableAdditionalHomebases = (entry?.metadata?.additionalHomebases || [])
      .filter(homebase => isUsableCoord(homebase.coords))
    return usableAdditionalHomebases[usableAdditionalHomebases.length - 1]?.coords || primaryHomebaseCoords
  }

  const findPreviousFlightArrivalCoords = (): [number, number] | undefined => {
    if (
      previousEntry?.metadata?.travelMethod === 'FLIGHT' &&
      isUsableCoord(previousEntry.metadata.coords.destination)
    ) {
      return previousEntry.metadata.coords.destination
    }
    return undefined
  }

  const findNextFlightOriginCoords = (): [number, number] | undefined => {
    if (
      nextEntry?.metadata?.travelMethod === 'FLIGHT' &&
      isUsableCoord(nextEntry.metadata.coords.origin)
    ) {
      return nextEntry.metadata.coords.origin
    }
    return undefined
  }

  const isCoordsEmpty = (coords: [number, number]) => coords[0] === 0 && coords[1] === 0

  // Auto-fill drive origin/destination on mount and when travel method or homebase coords update
  useEffect(() => {
    if (travelMethod !== 'DRIVE') return
    // Road-trip legs are routed as one trip; copying the trip's endpoints into
    // each leg is what made every pass-through state span the whole drive.
    if (roadTrip) return

    // Only auto-fill same-day pass-throughs, errands, and same-day drives to/from airports.
    if (isCurrentStayOvernight) return

    const previousArrivalCoords = findPreviousFlightArrivalCoords()
    const nextDepartureAirportCoords = findNextFlightOriginCoords()
    const previousHomebaseCoords = getLastHomebaseCoords(previousEntry)
    const currentHomebaseCoords = getPrimaryHomebaseCoords(currentEntry)
    const nextHomebaseCoords = getPrimaryHomebaseCoords(nextEntry)
    const linkedErrandHomebaseCoords = getPrimaryHomebaseCoords(previousPreviousEntry)

    if (isErrandStop) {
      const originAutoFillCoords = previousHomebaseCoords

      if (
        originAutoFillCoords &&
        !localAddressInputs.origin &&
        (isCoordsEmpty(coords.origin) || !coordsAreClose(coords.origin, originAutoFillCoords))
      ) {
        onCoordsChange(entryId, 'origin', originAutoFillCoords)
      }

      return
    }

    if (isErrandReturn) {
      const previousErrandDestinationCoords = previousEntry?.metadata?.coords.destination
      const destinationHomebaseCoords =
        currentHomebaseCoords ||
        linkedErrandHomebaseCoords
      const previousErrandDestinationLooksSpecific = Boolean(
        previousEntry?.metadata?.addressInputs?.destination?.trim() &&
        isUsableCoord(previousErrandDestinationCoords) &&
        (!destinationHomebaseCoords || !coordsAreClose(previousErrandDestinationCoords, destinationHomebaseCoords))
      )

      if (
        previousErrandDestinationLooksSpecific &&
        previousErrandDestinationCoords &&
        !localAddressInputs.origin &&
        (isCoordsEmpty(coords.origin) || !coordsAreClose(coords.origin, previousErrandDestinationCoords))
      ) {
        onCoordsChange(entryId, 'origin', previousErrandDestinationCoords)
      }

      if (
        destinationHomebaseCoords &&
        !localAddressInputs.destination &&
        (isCoordsEmpty(coords.destination) || !coordsAreClose(coords.destination, destinationHomebaseCoords))
      ) {
        onCoordsChange(entryId, 'destination', destinationHomebaseCoords)
      }

      return
    }

    const destinationHomebaseCoords =
      currentHomebaseCoords ||
      nextDepartureAirportCoords ||
      nextHomebaseCoords

    const originAutoFillCoords = previousArrivalCoords || previousHomebaseCoords

    if (
      originAutoFillCoords &&
      !localAddressInputs.origin &&
      (isCoordsEmpty(coords.origin) || !coordsAreClose(coords.origin, originAutoFillCoords))
    ) {
      onCoordsChange(entryId, 'origin', originAutoFillCoords)
    }

    if (
      destinationHomebaseCoords &&
      !localAddressInputs.destination &&
      (isCoordsEmpty(coords.destination) || !coordsAreClose(coords.destination, destinationHomebaseCoords))
    ) {
      onCoordsChange(entryId, 'destination', destinationHomebaseCoords)
    }
  }, [
    travelMethod,
    currentEntry.metadata?.homebaseCoords,
    allEntries,
    entryId,
    coords.origin,
    coords.destination,
    localAddressInputs.origin,
    localAddressInputs.destination,
    onCoordsChange,
    currentEntry,
    nextEntry,
    previousEntry,
    isCurrentStayOvernight,
    isErrandStop,
    isErrandReturn,
    roadTrip
  ])

  const fieldValue = (field: 'origin' | 'destination') => ({
    placeId: placeRefs[field],
    text: localAddressInputs[field],
    coords: coords[field],
  })
  const onFieldChange = (field: PlaceFieldKey) => (selection: PlaceSelection | null) => (
    onPlaceChange(entryId, field, selection)
  )

  const isFlight = travelMethod === 'FLIGHT'
  const originField = (
    <PlaceField
      label={isFlight ? '✈️ Origin airport' : travelMethod === 'DRIVE' ? '🚗 Starting point' : 'Starting point'}
      placeholder={isFlight ? 'Airport code (e.g. ORD) or saved airport' : undefined}
      value={fieldValue('origin')}
      context={{ location: previousEntry?.location, preferKind: isFlight ? 'AIRPORT' : 'STAY' }}
      onChange={onFieldChange('origin')}
    />
  )
  const destinationField = (label?: string) => (
    <PlaceField
      label={label || (isFlight ? '✈️ Destination airport' : travelMethod === 'DRIVE' ? '🚗 Ending point' : 'Ending point')}
      placeholder={isFlight ? 'Airport code (e.g. LHR) or saved airport' : undefined}
      value={fieldValue('destination')}
      context={{ location, preferKind: isFlight ? 'AIRPORT' : isErrandStop ? 'OTHER' : 'STAY' }}
      onChange={onFieldChange('destination')}
    />
  )

  return (
    <div className="space-y-4">
      {roadTrip && travelMethod === 'DRIVE' && (
        <div className="rounded border border-blue-200 bg-blue-50 p-3">
          <p className="text-sm font-medium text-blue-900">
            🚗 Road trip · leg {roadTrip.legIndex + 1} of {roadTrip.legCount}
          </p>
          <p className="text-sm text-blue-800">{roadTrip.summary}</p>
          <p className="mt-1 text-xs text-blue-700">
            The whole trip is routed once and split where it crosses each state line.
          </p>
        </div>
      )}

      {/* Homebase Location Input */}
      {showHomebase ? (
        <div>
          <PlaceField
            label={`🏠 Homebase in ${locationName}`}
            hint="Where did you stay overnight in this location?"
            placeholder="Saved place, city, hotel, or address"
            value={{ placeId: placeRefs.homebase, text: localAddressInputs.homebase, coords: homebaseCoords }}
            context={{ location, preferKind: 'STAY' }}
            onChange={onFieldChange('homebase')}
          />
          <div className="mt-4 rounded border border-gray-200 bg-gray-50 p-3">
            <div className="mb-3">
              <p className="text-sm font-medium text-gray-800">Additional overnight homebases</p>
              <p className="text-xs text-gray-500">
                Add overnight stops in the order you stayed there. The map will infer drive routes between them.
              </p>
            </div>

            {additionalHomebases.length > 0 && (
              <div className="mb-3 space-y-2">
                {additionalHomebases.map((homebase, homebaseIndex) => (
                  <div
                    key={homebase.id}
                    className="flex flex-col gap-2 rounded border border-gray-200 bg-white p-2 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-gray-900">
                        {homebaseIndex + 2}. {homebase.placeId ? '🏠 ' : ''}{homebase.label}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <Button
                        onClick={() => onAdditionalHomebaseMove(entryId, homebase.id, -1)}
                        disabled={homebaseIndex === 0}
                        variant="secondary"
                        size="sm"
                      >
                        Up
                      </Button>
                      <Button
                        onClick={() => onAdditionalHomebaseMove(entryId, homebase.id, 1)}
                        disabled={homebaseIndex === additionalHomebases.length - 1}
                        variant="secondary"
                        size="sm"
                      >
                        Down
                      </Button>
                      <Button
                        onClick={() => onAdditionalHomebaseRemove(entryId, homebase.id)}
                        variant="danger"
                        size="sm"
                      >
                        Remove
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {isUsableCoord(homebaseCoords) ? (
              <PlaceField
                label="Add the next overnight stop"
                placeholder="Saved place, hotel, or address"
                context={{ location, preferKind: 'STAY' }}
                onChange={selection => onAdditionalHomebaseAdd(entryId, selection)}
              />
            ) : (
              <p className="mt-2 text-xs text-gray-500">
                Set the primary homebase before adding more overnight stops.
              </p>
            )}
          </div>
          {nextEntry && (
            <Button
              onClick={() => onStayIntentOverrideChange(entryId, 'SAME_DAY')}
              variant="secondary"
              size="sm"
              className="mt-2"
            >
              ✕ No overnight stay
            </Button>
          )}
        </div>
      ) : (
        <div className="bg-gray-50 p-3 rounded border border-gray-200">
          <p className="text-sm text-gray-600">
            ⏱️ This appears to be a same-day visit
          </p>
          <Button
            onClick={() => onStayIntentOverrideChange(entryId, 'OVERNIGHT')}
            variant="secondary"
            size="sm"
            className="mt-2"
          >
            ✓ Actually, there was an overnight stay
          </Button>
        </div>
      )}

      {/* Origin/Destination Inputs */}
      {roadTrip && travelMethod === 'DRIVE' && (() => {
        const isFirst = roadTrip.legIndex === 0
        const isLast = roadTrip.legIndex === roadTrip.legCount - 1
        const previousStayName = previousEntry ? getLocationDisplayName(previousEntry.location) : 'your last stay'
        return (
          <div className="space-y-3">
            {isFirst && (
              <PlaceField
                label="🚗 Trip start"
                hint={`Leave empty to start from where you stayed in ${previousStayName}.`}
                value={fieldValue('origin')}
                context={{ location: previousEntry?.location, preferKind: 'STAY' }}
                onChange={onFieldChange('origin')}
              />
            )}
            {roadTrip.ignoredOrigin && (
              <IgnoredValueNote
                text={`“${roadTrip.ignoredOrigin}” was entered as this leg's starting point. It's ignored now: the trip starts on its first card.`}
                onRemove={() => void onPlaceChange(entryId, 'origin', null)}
              />
            )}

            {isLast ? (
              <PlaceField
                label="🏁 Trip end"
                hint={showHomebase ? 'Leave empty to end at your homebase.' : undefined}
                value={fieldValue('destination')}
                context={{ location, preferKind: 'STAY' }}
                onChange={onFieldChange('destination')}
              />
            ) : roadTrip.ignoredDestination ? (
              <IgnoredValueNote
                text={`“${roadTrip.ignoredDestination}” is where the trip ends, so it's ignored on this pass-through leg.`}
                onRemove={() => void onPlaceChange(entryId, 'destination', null)}
              />
            ) : (
              <PlaceField
                label={`📍 Stop in ${locationName} (optional)`}
                hint={`Only if you stopped somewhere in ${locationName}; the route will pass through it.`}
                value={fieldValue('destination')}
                context={{ location, preferKind: 'OTHER' }}
                onChange={onFieldChange('destination')}
              />
            )}
          </div>
        )
      })()}

      {!(roadTrip && travelMethod === 'DRIVE') && (() => {
        // Flights always show both airports (layovers are normal).
        // Drives with specific endpoints (overnights, airport runs, errands) do too.
        const showBothEndpoints =
          travelMethod !== 'DRIVE' ||
          isCurrentStayOvernight ||
          nextEntry?.metadata?.travelMethod === 'FLIGHT' ||
          isErrandStop ||
          isErrandReturn

        if (showBothEndpoints) {
          return (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {originField}
              {destinationField()}
            </div>
          )
        }

        // True drive-through state: endpoints come from adjacent homebases unless overridden
        return showDriveThroughDestination ? (
          <div className="space-y-3">
            <div className="bg-blue-50 p-3 rounded border border-blue-200">
              <p className="text-sm text-blue-700">
                🚗 Drive-through state - manually set destination
              </p>
              <Button
                onClick={() => {
                  setShowDriveThroughDestination(false)
                  void onPlaceChange(entryId, 'destination', null)
                }}
                variant="secondary"
                size="sm"
                className="mt-2"
              >
                ✕ Use auto-destination
              </Button>
            </div>
            {destinationField('🚗 Ending point (override)')}
          </div>
        ) : (
          <div className="bg-gray-50 p-3 rounded border border-gray-200">
            <p className="text-sm text-gray-600">
              🚗 Drive-through state - origin and destination auto-filled from adjacent homebases
            </p>
            <Button
              onClick={() => setShowDriveThroughDestination(true)}
              variant="secondary"
              size="sm"
              className="mt-2"
            >
              ✏️ Set custom destination
            </Button>
          </div>
        )
      })()}
    </div>
  )
}

function IgnoredValueNote({ text, onRemove }: { text: string; onRemove: () => void }) {
  return (
    <div className="flex items-start gap-2 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
      <span className="flex-1">{text}</span>
      <button type="button" onClick={onRemove} className="shrink-0 font-medium underline">
        Remove
      </button>
    </div>
  )
}
