/**
 * Places Manager
 * Rename, re-type, re-pin, merge, and delete saved places.
 * Every change is copied onto the trips linked to the place.
 */

import { useMemo, useState } from 'react'
import { PlaceKind, SavedPlace } from '../../types/travel'
import { deletePlace, mergePlaces, savePlace } from '../../db/schema'
import { getPlaceKindIcon } from '../../utils/places'
import { getRoughLocationCoords } from '../../utils/centroids'
import { getLocationDisplayName } from '../../utils/locations'
import { Modal } from '../ui'
import { usePlaces } from './PlacesContext'
import { PinMapModal } from './PinMapModal'

const KIND_ORDER: PlaceKind[] = ['STAY', 'AIRPORT', 'OTHER']
const KIND_HEADINGS: Record<PlaceKind, string> = {
  STAY: 'Stays',
  AIRPORT: 'Airports',
  OTHER: 'Other places',
}

interface PlacesManagerProps {
  isOpen: boolean
  onClose: () => void
}

export function PlacesManager({ isOpen, onClose }: PlacesManagerProps) {
  const { places, usage } = usePlaces()
  const [filter, setFilter] = useState('')
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const grouped = useMemo(() => {
    const normalizedFilter = filter.trim().toLowerCase()
    const visible = places
      .filter(place => (
        !normalizedFilter ||
        place.name.toLowerCase().includes(normalizedFilter) ||
        place.address?.toLowerCase().includes(normalizedFilter) ||
        (place.location && getLocationDisplayName(place.location).toLowerCase().includes(normalizedFilter))
      ))
      .sort((a, b) => (usage.get(b.id) || 0) - (usage.get(a.id) || 0) || a.name.localeCompare(b.name))
    return KIND_ORDER
      .map(kind => ({ kind, places: visible.filter(place => place.kind === kind) }))
      .filter(group => group.places.length > 0)
  }, [places, usage, filter])

  return (
    <Modal isOpen={isOpen} title={`Saved places (${places.length})`} onClose={onClose} cancelText="Done" size="lg">
      <input
        type="search"
        value={filter}
        onChange={event => setFilter(event.target.value)}
        placeholder="Filter by name, address, or state"
        className="mb-3 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
      />
      {places.length === 0 && (
        <p className="text-sm text-gray-500">
          No saved places yet. Pick a location in any map prep field and tap “Save as a place”.
        </p>
      )}
      <div className="space-y-4">
        {grouped.map(group => (
          <section key={group.kind}>
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
              {KIND_HEADINGS[group.kind]}
            </h3>
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
              {group.places.map(place => (
                <PlaceRow
                  key={place.id}
                  place={place}
                  usageCount={usage.get(place.id) || 0}
                  otherPlaces={places.filter(other => other.id !== place.id)}
                  isExpanded={expandedId === place.id}
                  onToggle={() => setExpandedId(expandedId === place.id ? null : place.id)}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  )
}

interface PlaceRowProps {
  place: SavedPlace
  usageCount: number
  otherPlaces: SavedPlace[]
  isExpanded: boolean
  onToggle: () => void
}

function PlaceRow({ place, usageCount, otherPlaces, isExpanded, onToggle }: PlaceRowProps) {
  const [name, setName] = useState(place.name)
  const [address, setAddress] = useState(place.address || '')
  const [kind, setKind] = useState<PlaceKind>(place.kind)
  const [mergeTargetId, setMergeTargetId] = useState('')
  const [showPin, setShowPin] = useState(false)
  const [isWorking, setIsWorking] = useState(false)

  const isDirty = name.trim() !== place.name || address.trim() !== (place.address || '') || kind !== place.kind
  const tripsLabel = `${usageCount} trip${usageCount === 1 ? '' : 's'}`

  // Same kind and same state first: the likeliest duplicates.
  const mergeOptions = useMemo(() => [...otherPlaces].sort((a, b) => {
    const score = (other: SavedPlace) =>
      (other.kind === place.kind ? 2 : 0) +
      (other.location && place.location && getLocationDisplayName(other.location) === getLocationDisplayName(place.location) ? 1 : 0)
    return score(b) - score(a) || a.name.localeCompare(b.name)
  }), [otherPlaces, place])

  const run = async (action: () => Promise<unknown>) => {
    setIsWorking(true)
    try {
      await action()
    } catch (error) {
      console.error('Place update failed:', error)
      alert('Could not update the place. Please try again.')
    } finally {
      setIsWorking(false)
    }
  }

  const handleSave = () => run(() => savePlace({
    ...place,
    name: name.trim() || place.name,
    address: address.trim() || undefined,
    kind,
  }))

  const handleMerge = () => {
    const target = otherPlaces.find(other => other.id === mergeTargetId)
    if (!target) return
    const confirmed = window.confirm(
      `Merge “${place.name}” into “${target.name}”?\n\n${tripsLabel} will move to “${target.name}” and use its pin. “${place.name}” will be deleted.`
    )
    if (confirmed) void run(() => mergePlaces(place.id, target.id))
  }

  const handleDelete = () => {
    const confirmed = window.confirm(
      usageCount > 0
        ? `Delete “${place.name}”?\n\n${tripsLabel} use it. They keep their current pins but will no longer be linked.`
        : `Delete “${place.name}”?`
    )
    if (confirmed) void run(() => deletePlace(place.id))
  }

  return (
    <li>
      <button type="button" onClick={onToggle} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-gray-50">
        <span aria-hidden>{getPlaceKindIcon(place.kind)}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-gray-900">{place.name}</span>
          <span className="block truncate text-xs text-gray-500">
            {[place.location && getLocationDisplayName(place.location), place.address].filter(Boolean).join(' · ') || 'No location'}
          </span>
        </span>
        <span className="shrink-0 text-xs text-gray-400">{usageCount}×</span>
      </button>

      {isExpanded && (
        <div className="space-y-3 bg-gray-50 px-3 py-3">
          <label className="block text-xs text-gray-600">
            Name
            <input value={name} onChange={event => setName(event.target.value)}
              className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1 text-sm" />
          </label>
          <label className="block text-xs text-gray-600">
            Address / description
            <input value={address} onChange={event => setAddress(event.target.value)}
              className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1 text-sm" />
          </label>
          <div className="flex flex-wrap gap-1">
            {KIND_ORDER.map(option => (
              <button key={option} type="button" onClick={() => setKind(option)}
                className={`rounded-md border px-2 py-1 text-xs ${
                  kind === option ? 'border-blue-400 bg-white font-medium text-blue-700' : 'border-gray-200 text-gray-600'
                }`}>
                {getPlaceKindIcon(option)} {KIND_HEADINGS[option].replace(/s$/, '').replace('Other place', 'Other')}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void handleSave()} disabled={!isDirty || isWorking}
              className="rounded-md bg-blue-600 px-3 py-1 text-xs font-medium text-white disabled:opacity-40">
              Save changes
            </button>
            <button type="button" onClick={() => setShowPin(true)}
              className="rounded-md border border-gray-300 bg-white px-3 py-1 text-xs text-gray-700">
              Adjust pin
            </button>
            <button type="button" onClick={handleDelete} disabled={isWorking}
              className="rounded-md border border-red-200 bg-white px-3 py-1 text-xs text-red-700">
              Delete
            </button>
          </div>
          {usageCount > 0 && (
            <p className="text-xs text-gray-500">Changes here update the {tripsLabel} linked to this place.</p>
          )}
          <div className="flex gap-2">
            <select value={mergeTargetId} onChange={event => setMergeTargetId(event.target.value)}
              className="min-w-0 flex-1 rounded-md border border-gray-300 bg-white px-2 py-1 text-xs">
              <option value="">Merge into another place…</option>
              {mergeOptions.map(other => (
                <option key={other.id} value={other.id}>
                  {getPlaceKindIcon(other.kind)} {other.name}
                  {other.location ? ` (${getLocationDisplayName(other.location)})` : ''}
                </option>
              ))}
            </select>
            <button type="button" onClick={handleMerge} disabled={!mergeTargetId || isWorking}
              className="rounded-md border border-gray-300 bg-white px-3 py-1 text-xs text-gray-700 disabled:opacity-40">
              Merge
            </button>
          </div>
        </div>
      )}

      <PinMapModal
        isOpen={showPin}
        title={`Adjust pin: ${place.name}`}
        initialCoords={place.coords}
        fallbackCenter={place.location ? getRoughLocationCoords(place.location) || undefined : undefined}
        note={usageCount > 0 ? `Moving this pin updates the ${tripsLabel} that use “${place.name}”.` : undefined}
        onSave={coords => run(() => savePlace({ ...place, coords }))}
        onClose={() => setShowPin(false)}
      />
    </li>
  )
}
