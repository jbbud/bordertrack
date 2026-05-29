/**
 * Map Prep View Component
 * Review and enrich travel entries with mapping metadata
 */

import { useState, useEffect, useMemo, useRef } from 'react'
import { Card, Button, Input, Modal } from '../ui'
import { TravelEntry, MappingMetadata, TravelMethod, HomebaseStop, StayIntentOverride } from '../../types/travel'
import { getMappingMetadata, setMappingMetadata, getYearMetadata, setYearMetadata, clearMappingMetadataForEntries, deleteYearMetadata } from '../../db/schema'
import { getLocationDisplayName } from '../../utils/locations'
import { formatTimestampForDisplay, isEffectiveOvernightStay } from '../../utils/timeCalc'
import { geocodeLocation } from '../../utils/geocoding'
import { areSameLocation, coordsAreClose, getAvailableTravelYears, getMappableTravelEntries, isUsableCoord } from '../../utils/routeSegments'

interface MapPrepViewProps {
  entries: TravelEntry[]
}

interface EntryWithMetadata extends TravelEntry {
  metadata?: MappingMetadata
}

type AddressInputs = NonNullable<MappingMetadata['addressInputs']>

function createHomebaseStopId(): string {
  return `homebase-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function MapPrepView({ entries }: MapPrepViewProps) {
  const currentYear = new Date().getFullYear()
  const [selectedYear, setSelectedYear] = useState(currentYear)
  const [entriesWithMetadata, setEntriesWithMetadata] = useState<EntryWithMetadata[]>([])
  const [loading, setLoading] = useState(false)
  const [geocodingInProgress, setGeocodingInProgress] = useState<Record<string, boolean>>({})
  const [startingLocation, setStartingLocation] = useState('')
  const [startingCoords, setStartingCoords] = useState<[number, number] | null>(null)
  const [showResetConfirmation, setShowResetConfirmation] = useState(false)

  // Get available years from entries
  const availableYears = useMemo(() => getAvailableTravelYears(entries), [entries])

  useEffect(() => {
    if (availableYears.length > 0 && !availableYears.includes(selectedYear)) {
      setSelectedYear(availableYears[0])
    }
  }, [availableYears, selectedYear])

  // Filter entries by selected year and exclude duration adjustments
  const yearEntries = useMemo(() => (
    getMappableTravelEntries(entries).filter(entry => {
      const entryYear = new Date(entry.timestamp).getFullYear()
      return entryYear === selectedYear
    })
  ), [entries, selectedYear])

  // Load metadata for entries and year configuration
  useEffect(() => {
    const loadMetadata = async () => {
      setLoading(true)
      try {
        // Load year metadata for starting location
        const yearMeta = await getYearMetadata(selectedYear)
        if (yearMeta) {
          setStartingLocation(yearMeta.startingLocationInput)
          setStartingCoords(yearMeta.startingCoords || null)
        } else {
          setStartingLocation('')
          setStartingCoords(null)
        }

        // Load entry mapping metadata
        const entriesWithMeta: EntryWithMetadata[] = await Promise.all(
          yearEntries.map(async (entry) => {
            const metadata = await getMappingMetadata(entry.id)
            return { ...entry, metadata }
          })
        )
        setEntriesWithMetadata(entriesWithMeta)
      } catch (error) {
        console.error('Failed to load mapping metadata:', error)
      } finally {
        setLoading(false)
      }
    }

    if (yearEntries.length > 0) {
      loadMetadata()
    } else {
      setEntriesWithMetadata([])
    }
  }, [selectedYear, yearEntries])

  const handleTravelMethodChange = async (entryId: string, travelMethod: TravelMethod) => {
    try {
      const existingMetadata = await getMappingMetadata(entryId)
      const metadata: MappingMetadata = {
        ...existingMetadata,
        entryId,
        travelMethod,
        coords: existingMetadata?.coords || {
          origin: [0, 0],
          destination: [0, 0]
        },
        source: 'USER_INPUT',
        lastUpdated: new Date().toISOString(),
      }

      await setMappingMetadata(metadata)

      // Update local state
      setEntriesWithMetadata(prev =>
        prev.map(entry =>
          entry.id === entryId
            ? { ...entry, metadata }
            : entry
        )
      )
    } catch (error) {
      console.error('Failed to update travel method:', error)
    }
  }

  const handleAddressInputsChange = async (entryId: string, inputs: AddressInputs) => {
    try {
      const existingMetadata = await getMappingMetadata(entryId)
      if (!existingMetadata) return

      const updatedMetadata: MappingMetadata = {
        ...existingMetadata,
        addressInputs: inputs,
        lastUpdated: new Date().toISOString()
      }

      await setMappingMetadata(updatedMetadata)

      // Update local state
      setEntriesWithMetadata(prev =>
        prev.map(entry =>
          entry.id === entryId
            ? { ...entry, metadata: updatedMetadata }
            : entry
        )
      )
    } catch (error) {
      console.error('Failed to update address inputs:', error)
    }
  }

  const handleStayIntentOverrideChange = async (entryId: string, stayIntentOverride: StayIntentOverride) => {
    try {
      const existingMetadata = await getMappingMetadata(entryId)
      if (!existingMetadata) return

      const addressInputs = {
        origin: existingMetadata.addressInputs?.origin || '',
        destination: existingMetadata.addressInputs?.destination || '',
        homebase: existingMetadata.addressInputs?.homebase || '',
      }
      const metadataForUpdate: MappingMetadata = { ...existingMetadata }

      if (stayIntentOverride === 'SAME_DAY') {
        delete metadataForUpdate.homebaseCoords
        delete metadataForUpdate.additionalHomebases
        addressInputs.homebase = ''
      }

      const updatedMetadata: MappingMetadata = {
        ...metadataForUpdate,
        stayIntentOverride,
        addressInputs,
        lastUpdated: new Date().toISOString()
      }

      await setMappingMetadata(updatedMetadata)

      setEntriesWithMetadata(prev =>
        prev.map(entry =>
          entry.id === entryId
            ? { ...entry, metadata: updatedMetadata }
            : entry
        )
      )
    } catch (error) {
      console.error('Failed to update stay intent:', error)
    }
  }

  const handleCoordsChange = async (entryId: string, type: 'origin' | 'destination', coords: [number, number]) => {
    try {
      const existingMetadata = await getMappingMetadata(entryId)
      if (!existingMetadata) return

      const updatedMetadata: MappingMetadata = {
        ...existingMetadata,
        coords: {
          ...existingMetadata.coords,
          [type]: coords
        },
        lastUpdated: new Date().toISOString()
      }

      await setMappingMetadata(updatedMetadata)

      // Update local state
      setEntriesWithMetadata(prev =>
        prev.map(entry =>
          entry.id === entryId
            ? { ...entry, metadata: updatedMetadata }
            : entry
        )
      )
    } catch (error) {
      console.error('Failed to update coordinates:', error)
    }
  }

  const handleGeocode = async (entryId: string, type: 'origin' | 'destination', input: string, isAirport: boolean = false) => {
    if (!input.trim()) return

    const key = `${entryId}-${type}`
    setGeocodingInProgress(prev => ({ ...prev, [key]: true }))

    try {
      const coords = await geocodeLocation(input, isAirport)
      if (!coords) {
        alert(`Could not find coordinates for: ${input}`)
        return
      }

      const existingMetadata = await getMappingMetadata(entryId)
      if (!existingMetadata) return

      const updatedMetadata: MappingMetadata = {
        ...existingMetadata,
        coords: {
          ...existingMetadata.coords,
          [type]: coords
        },
        addressInputs: {
          origin: existingMetadata.addressInputs?.origin || '',
          destination: existingMetadata.addressInputs?.destination || '',
          homebase: existingMetadata.addressInputs?.homebase || '',
          [type]: input
        },
        lastUpdated: new Date().toISOString()
      }

      await setMappingMetadata(updatedMetadata)
      setEntriesWithMetadata(prev =>
        prev.map(entry =>
          entry.id === entryId
            ? { ...entry, metadata: updatedMetadata }
            : entry
        )
      )
    } catch (error) {
      console.error('Geocoding failed:', error)
      alert('Geocoding failed. Please try again.')
    } finally {
      setGeocodingInProgress(prev => ({ ...prev, [key]: false }))
    }
  }

  const handleHomebaseGeocode = async (entryId: string, homebase: string) => {
    if (!homebase.trim()) return

    const key = `${entryId}-homebase`
    setGeocodingInProgress(prev => ({ ...prev, [key]: true }))

    try {
      const coords = await geocodeLocation(homebase, false)
      if (!coords) {
        alert(`Could not find coordinates for: ${homebase}`)
        return
      }

      const existingMetadata = await getMappingMetadata(entryId)
      if (!existingMetadata) return

      const updatedMetadata: MappingMetadata = {
        ...existingMetadata,
        homebaseCoords: coords,
        stayIntentOverride: 'OVERNIGHT',
        addressInputs: {
          origin: existingMetadata.addressInputs?.origin || '',
          destination: existingMetadata.addressInputs?.destination || '',
          homebase
        },
        lastUpdated: new Date().toISOString()
      }

      await setMappingMetadata(updatedMetadata)
      setEntriesWithMetadata(prev =>
        prev.map(entry =>
          entry.id === entryId
            ? { ...entry, metadata: updatedMetadata }
            : entry
        )
      )
    } catch (error) {
      console.error('Homebase geocoding failed:', error)
      alert('Geocoding failed. Please try again.')
    } finally {
      setGeocodingInProgress(prev => ({ ...prev, [key]: false }))
    }
  }

  const handleAdditionalHomebaseGeocode = async (entryId: string, label: string) => {
    const trimmedLabel = label.trim()
    if (!trimmedLabel) return

    const key = `${entryId}-additional-homebase`
    setGeocodingInProgress(prev => ({ ...prev, [key]: true }))

    try {
      const coords = await geocodeLocation(trimmedLabel, false)
      if (!coords) {
        alert(`Could not find coordinates for: ${trimmedLabel}`)
        return
      }

      const existingMetadata = await getMappingMetadata(entryId)
      if (!existingMetadata) return

      const newHomebase: HomebaseStop = {
        id: createHomebaseStopId(),
        label: trimmedLabel,
        coords,
      }
      const updatedMetadata: MappingMetadata = {
        ...existingMetadata,
        stayIntentOverride: 'OVERNIGHT',
        additionalHomebases: [
          ...(existingMetadata.additionalHomebases || []),
          newHomebase,
        ],
        lastUpdated: new Date().toISOString()
      }

      await setMappingMetadata(updatedMetadata)
      setEntriesWithMetadata(prev =>
        prev.map(entry =>
          entry.id === entryId
            ? { ...entry, metadata: updatedMetadata }
            : entry
        )
      )
    } catch (error) {
      console.error('Additional homebase geocoding failed:', error)
      alert('Geocoding failed. Please try again.')
    } finally {
      setGeocodingInProgress(prev => ({ ...prev, [key]: false }))
    }
  }

  const handleAdditionalHomebaseRemove = async (entryId: string, homebaseId: string) => {
    try {
      const existingMetadata = await getMappingMetadata(entryId)
      if (!existingMetadata) return

      const updatedMetadata: MappingMetadata = {
        ...existingMetadata,
        additionalHomebases: (existingMetadata.additionalHomebases || [])
          .filter(homebase => homebase.id !== homebaseId),
        lastUpdated: new Date().toISOString()
      }

      await setMappingMetadata(updatedMetadata)
      setEntriesWithMetadata(prev =>
        prev.map(entry =>
          entry.id === entryId
            ? { ...entry, metadata: updatedMetadata }
            : entry
        )
      )
    } catch (error) {
      console.error('Failed to remove additional homebase:', error)
    }
  }

  const handleAdditionalHomebaseMove = async (entryId: string, homebaseId: string, direction: -1 | 1) => {
    try {
      const existingMetadata = await getMappingMetadata(entryId)
      if (!existingMetadata) return

      const additionalHomebases = [...(existingMetadata.additionalHomebases || [])]
      const currentIndex = additionalHomebases.findIndex(homebase => homebase.id === homebaseId)
      const nextIndex = currentIndex + direction
      if (currentIndex < 0 || nextIndex < 0 || nextIndex >= additionalHomebases.length) return

      const [homebase] = additionalHomebases.splice(currentIndex, 1)
      additionalHomebases.splice(nextIndex, 0, homebase)

      const updatedMetadata: MappingMetadata = {
        ...existingMetadata,
        additionalHomebases,
        lastUpdated: new Date().toISOString()
      }

      await setMappingMetadata(updatedMetadata)
      setEntriesWithMetadata(prev =>
        prev.map(entry =>
          entry.id === entryId
            ? { ...entry, metadata: updatedMetadata }
            : entry
        )
      )
    } catch (error) {
      console.error('Failed to reorder additional homebase:', error)
    }
  }

  const handleStartingLocationGeocode = async () => {
    if (!startingLocation.trim()) return

    setGeocodingInProgress(prev => ({ ...prev, 'starting': true }))

    try {
      const coords = await geocodeLocation(startingLocation, false)
      if (coords) {
        setStartingCoords(coords)
        
        // Save to database
        await setYearMetadata({
          year: selectedYear,
          startingLocationInput: startingLocation,
          startingCoords: coords,
          updatedAt: new Date().toISOString()
        })
      } else {
        alert(`Could not find coordinates for: ${startingLocation}`)
      }
    } catch (error) {
      console.error('Geocoding failed:', error)
      alert('Geocoding failed. Please try again.')
    } finally {
      setGeocodingInProgress(prev => ({ ...prev, 'starting': false }))
    }
  }

  const handleResetMapPrepMetadata = async () => {
    setShowResetConfirmation(false)
    setLoading(true)

    try {
      const entryIds = yearEntries.map(entry => entry.id)
      await clearMappingMetadataForEntries(entryIds)
      await deleteYearMetadata(selectedYear)

      setStartingLocation('')
      setStartingCoords(null)
      setEntriesWithMetadata(yearEntries.map(entry => ({ ...entry, metadata: undefined })))
    } catch (error) {
      console.error('Failed to reset map prep metadata:', error)
      alert('Reset failed. Please try again.')
    } finally {
      setLoading(false)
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
        <h3 className="text-lg font-semibold text-gray-900 mb-4">Select Year for Mapping</h3>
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
          Entries from the standard log and stats pages will remain unchanged.
        </p>
      </Modal>

      {/* Starting Location for the Year */}
      <Card>
        <h3 className="text-lg font-semibold text-gray-900 mb-4">Where did you start {selectedYear}?</h3>
        <p className="text-sm text-gray-600 mb-3">
          Enter your starting location for the first border crossing of the year.
        </p>
        <div className="space-y-3">
          <div className="flex gap-2">
            <Input
              type="text"
              placeholder="Enter city, state, or address"
              value={startingLocation}
              onChange={(e) => {
                setStartingLocation(e.target.value)
                // Save text input to database immediately
                setYearMetadata({
                  year: selectedYear,
                  startingLocationInput: e.target.value,
                  startingCoords: startingCoords || undefined,
                  updatedAt: new Date().toISOString()
                }).catch(err => console.error('Failed to save starting location:', err))
              }}
              className="flex-1"
            />
            <Button
              onClick={handleStartingLocationGeocode}
              disabled={!startingLocation.trim() || geocodingInProgress['starting']}
              variant="secondary"
              size="sm"
            >
              {geocodingInProgress['starting'] ? '🔍...' : '🔍 Find'}
            </Button>
          </div>
          {startingCoords && (
            <div className="text-sm text-gray-600 bg-gray-50 p-2 rounded">
              📍 Coordinates: {startingCoords[0].toFixed(4)}, {startingCoords[1].toFixed(4)}
            </div>
          )}
        </div>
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
              onGeocode={handleGeocode}
              onHomebaseGeocode={handleHomebaseGeocode}
              onAdditionalHomebaseGeocode={handleAdditionalHomebaseGeocode}
              onAdditionalHomebaseRemove={handleAdditionalHomebaseRemove}
              onAdditionalHomebaseMove={handleAdditionalHomebaseMove}
              geocodingInProgress={geocodingInProgress}
              onAddressInputsChange={handleAddressInputsChange}
              onStayIntentOverrideChange={handleStayIntentOverrideChange}
            />
          ))}
        </div>
      )}
    </div>
  )
}

interface EntryEnrichmentCardProps {
  entry: EntryWithMetadata
  index: number
  allEntries: EntryWithMetadata[]
  onTravelMethodChange: (entryId: string, method: TravelMethod) => void
  onCoordsChange: (entryId: string, type: 'origin' | 'destination', coords: [number, number]) => void
  onGeocode: (entryId: string, type: 'origin' | 'destination', input: string, isAirport: boolean) => void
  onHomebaseGeocode: (entryId: string, homebase: string) => void
  onAdditionalHomebaseGeocode: (entryId: string, label: string) => void
  onAdditionalHomebaseRemove: (entryId: string, homebaseId: string) => void
  onAdditionalHomebaseMove: (entryId: string, homebaseId: string, direction: -1 | 1) => void
  geocodingInProgress: Record<string, boolean>
  onAddressInputsChange: (entryId: string, inputs: AddressInputs) => void
  onStayIntentOverrideChange: (entryId: string, stayIntentOverride: StayIntentOverride) => void
}

function EntryEnrichmentCard({ entry, index, allEntries, onTravelMethodChange, onCoordsChange, onGeocode, onHomebaseGeocode, onAdditionalHomebaseGeocode, onAdditionalHomebaseRemove, onAdditionalHomebaseMove, geocodingInProgress, onAddressInputsChange, onStayIntentOverrideChange }: EntryEnrichmentCardProps) {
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

      {/* Coordinate Inputs */}
      {entry.metadata?.travelMethod && (
        <CoordinateInputs
          key={`${entry.id}-${entry.metadata.travelMethod}`}
          entryId={entry.id}
          location={entry.location}
          travelMethod={entry.metadata.travelMethod}
          coords={entry.metadata.coords}
          homebaseCoords={entry.metadata.homebaseCoords}
          additionalHomebases={entry.metadata.additionalHomebases || []}
          onCoordsChange={onCoordsChange}
          onGeocode={onGeocode}
          onHomebaseGeocode={onHomebaseGeocode}
          onAdditionalHomebaseGeocode={onAdditionalHomebaseGeocode}
          onAdditionalHomebaseRemove={onAdditionalHomebaseRemove}
          onAdditionalHomebaseMove={onAdditionalHomebaseMove}
          geocodingInProgress={geocodingInProgress}
          addressInputs={entry.metadata.addressInputs}
          onAddressInputsChange={onAddressInputsChange}
          onStayIntentOverrideChange={onStayIntentOverrideChange}
          currentEntry={entry}
          previousEntry={previousEntry}
          nextEntry={index < allEntries.length - 1 ? allEntries[index + 1] : undefined}
          allEntries={allEntries}
          index={index}
        />
      )}
    </Card>
  )
}

interface CoordinateInputsProps {
  entryId: string
  location: { country: string; state?: string }
  travelMethod: TravelMethod
  coords: { origin: [number, number]; destination: [number, number] }
  homebaseCoords?: [number, number]
  additionalHomebases: HomebaseStop[]
  onCoordsChange: (entryId: string, type: 'origin' | 'destination', coords: [number, number]) => void
  onGeocode: (entryId: string, type: 'origin' | 'destination', input: string, isAirport: boolean) => void
  onHomebaseGeocode: (entryId: string, homebase: string) => void
  onAdditionalHomebaseGeocode: (entryId: string, label: string) => void
  onAdditionalHomebaseRemove: (entryId: string, homebaseId: string) => void
  onAdditionalHomebaseMove: (entryId: string, homebaseId: string, direction: -1 | 1) => void
  geocodingInProgress: Record<string, boolean>
  addressInputs?: AddressInputs
  onAddressInputsChange: (entryId: string, inputs: AddressInputs) => void
  onStayIntentOverrideChange: (entryId: string, stayIntentOverride: StayIntentOverride) => void
  currentEntry: EntryWithMetadata
  previousEntry?: EntryWithMetadata
  nextEntry?: EntryWithMetadata
  allEntries: EntryWithMetadata[]
  index: number
}

function CoordinateInputs({
  entryId,
  location,
  travelMethod,
  coords,
  homebaseCoords,
  additionalHomebases,
  onCoordsChange,
  onGeocode,
  onHomebaseGeocode,
  onAdditionalHomebaseGeocode,
  onAdditionalHomebaseRemove,
  onAdditionalHomebaseMove,
  geocodingInProgress,
  addressInputs,
  onAddressInputsChange,
  onStayIntentOverrideChange,
  currentEntry,
  previousEntry,
  nextEntry,
  allEntries,
  index
}: CoordinateInputsProps) {
  const [localAddressInputs, setLocalAddressInputs] = useState(addressInputs || {
    origin: '',
    destination: '',
    homebase: ''
  })
  const [additionalHomebaseInput, setAdditionalHomebaseInput] = useState('')
  const [showHomebase, setShowHomebase] = useState(
    isEffectiveOvernightStay(currentEntry, nextEntry, currentEntry.metadata)
  )
  const [showDriveThroughDestination, setShowDriveThroughDestination] = useState(false)
  const initializedRef = useRef(false)
  const previousPreviousEntry = index > 1 ? allEntries[index - 2] : undefined
  const isCurrentStayOvernight = isEffectiveOvernightStay(currentEntry, nextEntry, currentEntry.metadata)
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

  // Initialize local state only once per component mount/entry
  useEffect(() => {
    if (!initializedRef.current) {
      setLocalAddressInputs(addressInputs || {
        origin: '',
        destination: '',
        homebase: ''
      })
      setShowHomebase(isEffectiveOvernightStay(currentEntry, nextEntry, currentEntry.metadata))
      initializedRef.current = true
    }
  }, []) // Empty dependency array - only run once on mount

  // Sync any metadata address inputs into local state if the fields are currently empty
  useEffect(() => {
    if (!initializedRef.current) return

    setLocalAddressInputs(prev => ({
      origin: prev.origin || addressInputs?.origin || '',
      destination: prev.destination || addressInputs?.destination || '',
      homebase: prev.homebase || addressInputs?.homebase || ''
    }))
  }, [addressInputs?.origin, addressInputs?.destination, addressInputs?.homebase])

  // Update showHomebase when overnight status changes (but not addressInputs)
  useEffect(() => {
    if (initializedRef.current) {
      setShowHomebase(isEffectiveOvernightStay(currentEntry, nextEntry, currentEntry.metadata))
    }
  }, [
    currentEntry,
    nextEntry,
    addressInputs?.homebase,
    currentEntry.metadata?.homebaseCoords,
    currentEntry.metadata?.stayIntentOverride,
    additionalHomebases,
  ])

  // Auto-fill drive origin/destination on mount and when travel method or homebase coords update
  useEffect(() => {
    if (travelMethod !== 'DRIVE') return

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
    isErrandReturn
  ])

  const updateAddressInputs = (updates: Partial<typeof localAddressInputs>) => {
    const newInputs = { ...localAddressInputs, ...updates }
    setLocalAddressInputs(newInputs)
    onAddressInputsChange(entryId, newInputs)
  }

  const handleCoordChange = (type: 'origin' | 'destination', index: 0 | 1, value: string) => {
    const numValue = parseFloat(value) || 0
    const newCoords = [...coords[type]] as [number, number]
    newCoords[index] = numValue
    onCoordsChange(entryId, type, newCoords)
  }

  const handleAddressGeocode = (type: 'origin' | 'destination') => {
    const input = localAddressInputs[type]
    const isAirport = travelMethod === 'FLIGHT'
    onGeocode(entryId, type, input, isAirport)
  }

  const handleHomebaseGeocode = () => {
    if (!localAddressInputs.homebase.trim()) return
    onHomebaseGeocode(entryId, localAddressInputs.homebase)
  }

  const handleAdditionalHomebaseGeocode = () => {
    if (!additionalHomebaseInput.trim() || !homebaseCoords) return
    onAdditionalHomebaseGeocode(entryId, additionalHomebaseInput)
    setAdditionalHomebaseInput('')
  }

  const handleStayIntentOverride = (stayIntentOverride: StayIntentOverride) => {
    setShowHomebase(stayIntentOverride === 'OVERNIGHT')
    if (stayIntentOverride === 'SAME_DAY') {
      setLocalAddressInputs(prev => ({ ...prev, homebase: '' }))
      setAdditionalHomebaseInput('')
    }
    onStayIntentOverrideChange(entryId, stayIntentOverride)
  }

  return (
    <div className="space-y-4">
      {/* Homebase Location Input */}
      {showHomebase ? (
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">
            🏠 Homebase in {location.state || location.country}
          </label>
          <p className="text-xs text-gray-500 mb-2">
            Where did you stay overnight in this location?
          </p>
          <div className="flex gap-2">
            <Input
              type="text"
              placeholder="Enter city, hotel, or address"
              value={localAddressInputs.homebase}
              onChange={(e) => updateAddressInputs({ homebase: e.target.value })}
              className="flex-1"
            />
            <Button
              onClick={handleHomebaseGeocode}
              disabled={!localAddressInputs.homebase.trim()}
              variant="secondary"
              size="sm"
            >
              🔍 Find
            </Button>
          </div>
          {homebaseCoords && (
            <div className="text-sm text-gray-600 bg-gray-50 p-2 rounded mt-2">
              📍 Homebase Coordinates: {homebaseCoords[0].toFixed(4)}, {homebaseCoords[1].toFixed(4)}
            </div>
          )}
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
                        {homebaseIndex + 2}. {homebase.label}
                      </p>
                      <p className="text-xs text-gray-500">
                        {homebase.coords[0].toFixed(4)}, {homebase.coords[1].toFixed(4)}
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

            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                type="text"
                placeholder="Next overnight stop"
                value={additionalHomebaseInput}
                onChange={(e) => setAdditionalHomebaseInput(e.target.value)}
                className="flex-1"
              />
              <Button
                onClick={handleAdditionalHomebaseGeocode}
                disabled={
                  !homebaseCoords ||
                  !additionalHomebaseInput.trim() ||
                  geocodingInProgress[`${entryId}-additional-homebase`]
                }
                variant="secondary"
                size="sm"
              >
                {geocodingInProgress[`${entryId}-additional-homebase`] ? 'Finding...' : 'Find & Add'}
              </Button>
            </div>
            {!homebaseCoords && (
              <p className="mt-2 text-xs text-gray-500">
                Find the primary homebase before adding more overnight stops.
              </p>
            )}
          </div>
          {nextEntry && (
            <Button
              onClick={() => handleStayIntentOverride('SAME_DAY')}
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
            onClick={() => handleStayIntentOverride('OVERNIGHT')}
            variant="secondary"
            size="sm"
            className="mt-2"
          >
            ✓ Actually, there was an overnight stay
          </Button>
        </div>
      )}

      {/* Origin/Destination Inputs */}
      {(() => {
        const isOvernight = isCurrentStayOvernight
        
        // For flights: always show origin/destination (layovers are normal)
        if (travelMethod === 'FLIGHT') {
          return (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Origin */}
              <div className="space-y-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    ✈️ Origin Airport
                  </label>
                  <div className="flex gap-2">
                    <Input
                      type="text"
                      placeholder="Airport code (e.g., ORD)"
                      value={localAddressInputs.origin}
                      onChange={(e) => updateAddressInputs({ origin: e.target.value })}
                      className="flex-1"
                    />
                    <Button
                      onClick={() => handleAddressGeocode('origin')}
                      disabled={!localAddressInputs.origin.trim() || geocodingInProgress[`${entryId}-origin`]}
                      variant="secondary"
                      size="sm"
                    >
                      {geocodingInProgress[`${entryId}-origin`] ? '🔍...' : '🔍'}
                    </Button>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Coordinates (or edit above)
                  </label>
                  <div className="flex gap-2">
                    <Input
                      type="number"
                      step="0.000001"
                      placeholder="Latitude"
                      value={coords.origin[0] || ''}
                      onChange={(e) => handleCoordChange('origin', 0, e.target.value)}
                      className="flex-1"
                    />
                    <Input
                      type="number"
                      step="0.000001"
                      placeholder="Longitude"
                      value={coords.origin[1] || ''}
                      onChange={(e) => handleCoordChange('origin', 1, e.target.value)}
                      className="flex-1"
                    />
                  </div>
                </div>
              </div>

              {/* Destination */}
              <div className="space-y-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    ✈️ Destination Airport
                  </label>
                  <div className="flex gap-2">
                    <Input
                      type="text"
                      placeholder="Airport code (e.g., LHR)"
                      value={localAddressInputs.destination}
                      onChange={(e) => updateAddressInputs({ destination: e.target.value })}
                      className="flex-1"
                    />
                    <Button
                      onClick={() => handleAddressGeocode('destination')}
                      disabled={!localAddressInputs.destination.trim() || geocodingInProgress[`${entryId}-destination`]}
                      variant="secondary"
                      size="sm"
                    >
                      {geocodingInProgress[`${entryId}-destination`] ? '🔍...' : '🔍'}
                    </Button>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Coordinates (or edit above)
                  </label>
                  <div className="flex gap-2">
                    <Input
                      type="number"
                      step="0.000001"
                      placeholder="Latitude"
                      value={coords.destination[0] || ''}
                      onChange={(e) => handleCoordChange('destination', 0, e.target.value)}
                      className="flex-1"
                    />
                    <Input
                      type="number"
                      step="0.000001"
                      placeholder="Longitude"
                      value={coords.destination[1] || ''}
                      onChange={(e) => handleCoordChange('destination', 1, e.target.value)}
                      className="flex-1"
                    />
                  </div>
                </div>
              </div>
            </div>
          )
        }
        
        // For drives: show different behavior based on overnight status or flight travel
        if (travelMethod === 'DRIVE') {
          // Show full inputs if the drive has specific endpoints or is part of an errand.
          if (isOvernight || nextEntry?.metadata?.travelMethod === 'FLIGHT' || isErrandStop || isErrandReturn) {
            return (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Origin */}
                <div className="space-y-3">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      🚗 Starting Point
                    </label>
                    <div className="flex gap-2">
                      <Input
                        type="text"
                        placeholder="Address or city"
                        value={localAddressInputs.origin}
                        onChange={(e) => updateAddressInputs({ origin: e.target.value })}
                        className="flex-1"
                      />
                      <Button
                        onClick={() => handleAddressGeocode('origin')}
                        disabled={!localAddressInputs.origin.trim() || geocodingInProgress[`${entryId}-origin`]}
                        variant="secondary"
                        size="sm"
                      >
                        {geocodingInProgress[`${entryId}-origin`] ? '🔍...' : '🔍'}
                      </Button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Coordinates (or edit above)
                    </label>
                    <div className="flex gap-2">
                      <Input
                        type="number"
                        step="0.000001"
                        placeholder="Latitude"
                        value={coords.origin[0] || ''}
                        onChange={(e) => handleCoordChange('origin', 0, e.target.value)}
                        className="flex-1"
                      />
                      <Input
                        type="number"
                        step="0.000001"
                        placeholder="Longitude"
                        value={coords.origin[1] || ''}
                        onChange={(e) => handleCoordChange('origin', 1, e.target.value)}
                        className="flex-1"
                      />
                    </div>
                  </div>
                </div>

                {/* Destination */}
                <div className="space-y-3">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      🚗 Ending Point
                    </label>
                    <div className="flex gap-2">
                      <Input
                        type="text"
                        placeholder="Address or city"
                        value={localAddressInputs.destination}
                        onChange={(e) => updateAddressInputs({ destination: e.target.value })}
                        className="flex-1"
                      />
                      <Button
                        onClick={() => handleAddressGeocode('destination')}
                        disabled={!localAddressInputs.destination.trim() || geocodingInProgress[`${entryId}-destination`]}
                        variant="secondary"
                        size="sm"
                      >
                        {geocodingInProgress[`${entryId}-destination`] ? '🔍...' : '🔍'}
                      </Button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Coordinates (or edit above)
                    </label>
                    <div className="flex gap-2">
                      <Input
                        type="number"
                        step="0.000001"
                        placeholder="Latitude"
                        value={coords.destination[0] || ''}
                        onChange={(e) => handleCoordChange('destination', 0, e.target.value)}
                        className="flex-1"
                      />
                      <Input
                        type="number"
                        step="0.000001"
                        placeholder="Longitude"
                        value={coords.destination[1] || ''}
                        onChange={(e) => handleCoordChange('destination', 1, e.target.value)}
                        className="flex-1"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )
          } else {
            // True drive-through state: hide inputs by default, show message
            return showDriveThroughDestination ? (
              <div className="space-y-3">
                <div className="bg-blue-50 p-3 rounded border border-blue-200">
                  <p className="text-sm text-blue-700">
                    🚗 Drive-through state - manually set destination
                  </p>
                  <Button
                    onClick={() => setShowDriveThroughDestination(false)}
                    variant="secondary"
                    size="sm"
                    className="mt-2"
                  >
                    ✕ Use auto-destination
                  </Button>
                </div>
                
                {/* Destination Input */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    🚗 Ending Point (override)
                  </label>
                  <div className="flex gap-2">
                    <Input
                      type="text"
                      placeholder="Address or city"
                      value={localAddressInputs.destination}
                      onChange={(e) => updateAddressInputs({ destination: e.target.value })}
                      className="flex-1"
                    />
                    <Button
                      onClick={() => handleAddressGeocode('destination')}
                      disabled={!localAddressInputs.destination.trim() || geocodingInProgress[`${entryId}-destination`]}
                      variant="secondary"
                      size="sm"
                    >
                      {geocodingInProgress[`${entryId}-destination`] ? '🔍...' : '🔍'}
                    </Button>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Coordinates (or edit above)
                  </label>
                  <div className="flex gap-2">
                    <Input
                      type="number"
                      step="0.000001"
                      placeholder="Latitude"
                      value={coords.destination[0] || ''}
                      onChange={(e) => handleCoordChange('destination', 0, e.target.value)}
                      className="flex-1"
                    />
                    <Input
                      type="number"
                      step="0.000001"
                      placeholder="Longitude"
                      value={coords.destination[1] || ''}
                      onChange={(e) => handleCoordChange('destination', 1, e.target.value)}
                      className="flex-1"
                    />
                  </div>
                </div>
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
          }
        }
        
        // For other travel methods: show basic origin/destination
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Origin */}
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Starting Point
                </label>
                <div className="flex gap-2">
                  <Input
                    type="text"
                    placeholder="Address or city"
                    value={localAddressInputs.origin}
                    onChange={(e) => updateAddressInputs({ origin: e.target.value })}
                    className="flex-1"
                  />
                  <Button
                    onClick={() => handleAddressGeocode('origin')}
                    disabled={!localAddressInputs.origin.trim() || geocodingInProgress[`${entryId}-origin`]}
                    variant="secondary"
                    size="sm"
                  >
                    {geocodingInProgress[`${entryId}-origin`] ? '🔍...' : '🔍'}
                  </Button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Coordinates (or edit above)
                </label>
                <div className="flex gap-2">
                  <Input
                    type="number"
                    step="0.000001"
                    placeholder="Latitude"
                    value={coords.origin[0] || ''}
                    onChange={(e) => handleCoordChange('origin', 0, e.target.value)}
                    className="flex-1"
                  />
                  <Input
                    type="number"
                    step="0.000001"
                    placeholder="Longitude"
                    value={coords.origin[1] || ''}
                    onChange={(e) => handleCoordChange('origin', 1, e.target.value)}
                    className="flex-1"
                  />
                </div>
              </div>
            </div>

            {/* Destination */}
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Ending Point
                </label>
                <div className="flex gap-2">
                  <Input
                    type="text"
                    placeholder="Address or city"
                    value={localAddressInputs.destination}
                    onChange={(e) => updateAddressInputs({ destination: e.target.value })}
                    className="flex-1"
                  />
                  <Button
                    onClick={() => handleAddressGeocode('destination')}
                    disabled={!localAddressInputs.destination.trim() || geocodingInProgress[`${entryId}-destination`]}
                    variant="secondary"
                    size="sm"
                  >
                    {geocodingInProgress[`${entryId}-destination`] ? '🔍...' : '🔍'}
                  </Button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Coordinates (or edit above)
                </label>
                <div className="flex gap-2">
                  <Input
                    type="number"
                    step="0.000001"
                    placeholder="Latitude"
                    value={coords.destination[0] || ''}
                    onChange={(e) => handleCoordChange('destination', 0, e.target.value)}
                    className="flex-1"
                  />
                  <Input
                    type="number"
                    step="0.000001"
                    placeholder="Longitude"
                    value={coords.destination[1] || ''}
                    onChange={(e) => handleCoordChange('destination', 1, e.target.value)}
                    className="flex-1"
                  />
                </div>
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}
