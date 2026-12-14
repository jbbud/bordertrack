/**
 * Place Field
 * The single input for every location in map prep.
 *
 * - Focus with nothing typed: suggestions from saved places that fit the field
 *   (places in this state, or airports for flight fields).
 * - Typing filters saved places instantly. The map is searched only on an
 *   explicit action (Enter or the search row), per Nominatim's usage policy,
 *   and the top 3 matches are offered to choose from.
 * - A chosen place shows as a chip. Unsaved picks can be saved as a place in
 *   one step; "Adjust pin" opens a draggable map. Adjusting a saved place's pin
 *   updates every trip linked to it.
 */

import { KeyboardEvent, ReactNode, useId, useMemo, useRef, useState } from 'react'
import { PlaceKind, SavedPlace } from '../../types/travel'
import { savePlace } from '../../db/schema'
import { PlaceCandidate, searchPlaceCandidates } from '../../utils/geocoding'
import {
  createPlace,
  getPlaceKindIcon,
  PlaceContext,
  PlaceSelection,
  rankPlaces,
} from '../../utils/places'
import { isUsableCoord } from '../../utils/routeSegments'
import { getRoughLocationCoords } from '../../utils/centroids'
import { getLocationDisplayName } from '../../utils/locations'
import { usePlaces } from './PlacesContext'
import { PinMapModal } from './PinMapModal'

type Coord = [number, number]

export interface PlaceFieldValue {
  placeId?: string
  text?: string
  coords?: Coord
}

interface PlaceFieldProps {
  label: string
  hint?: string
  placeholder?: string
  value?: PlaceFieldValue
  context: PlaceContext
  onChange: (selection: PlaceSelection | null) => void | Promise<void>
  allowClear?: boolean
}

type SearchState =
  | { status: 'idle' }
  | { status: 'loading'; query: string }
  | { status: 'done'; query: string; results: PlaceCandidate[] }
  | { status: 'error'; query: string }

type Option =
  | { type: 'saved'; place: SavedPlace }
  | { type: 'search' }
  | { type: 'candidate'; candidate: PlaceCandidate }
  | { type: 'pin' }

const KIND_LABELS: Record<PlaceKind, string> = {
  STAY: 'Stay',
  AIRPORT: 'Airport',
  OTHER: 'Other',
}

export function PlaceField({
  label,
  hint,
  placeholder = 'Search saved places or the map',
  value,
  context,
  onChange,
  allowClear = true,
}: PlaceFieldProps) {
  const { places, placesById, usage } = usePlaces()
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)

  const [isEditing, setIsEditing] = useState(false)
  const [query, setQuery] = useState('')
  const [highlighted, setHighlighted] = useState(-1)
  const [search, setSearch] = useState<SearchState>({ status: 'idle' })
  const [pinModal, setPinModal] = useState<'adjust' | 'drop' | null>(null)
  const [saveForm, setSaveForm] = useState<{ name: string; kind: PlaceKind } | null>(null)
  const [lastAddress, setLastAddress] = useState<string | undefined>()
  const [isWorking, setIsWorking] = useState(false)

  const linkedPlace = value?.placeId ? placesById.get(value.placeId) : undefined
  const hasValue = Boolean(isUsableCoord(value?.coords) && (value?.text?.trim() || linkedPlace))
  const showInput = isEditing || !hasValue

  const savedMatches = useMemo(
    () => rankPlaces(places, usage, context, query),
    [places, usage, context, query]
  )
  const trimmedQuery = query.trim()
  const searchResults = search.status === 'done' && search.query === trimmedQuery ? search.results : []

  const options: Option[] = [
    ...savedMatches.map(place => ({ type: 'saved' as const, place })),
    ...searchResults.map(candidate => ({ type: 'candidate' as const, candidate })),
    ...(trimmedQuery && !searchResults.length ? [{ type: 'search' as const }] : []),
    { type: 'pin' as const },
  ]

  const contextLabel = context.location ? getLocationDisplayName(context.location) : undefined
  const fallbackCenter = (context.location && getRoughLocationCoords(context.location)) || undefined

  const closeEditor = () => {
    setIsEditing(false)
    setQuery('')
    setHighlighted(-1)
    setSearch({ status: 'idle' })
  }

  const commit = async (selection: PlaceSelection | null, address?: string) => {
    setIsWorking(true)
    try {
      await onChange(selection)
      setLastAddress(address)
      setSaveForm(null)
      closeEditor()
      inputRef.current?.blur()
    } finally {
      setIsWorking(false)
    }
  }

  const runSearch = async () => {
    if (!trimmedQuery) return
    setSearch({ status: 'loading', query: trimmedQuery })
    try {
      const results = await searchPlaceCandidates(trimmedQuery, {
        preferAirport: context.preferKind === 'AIRPORT',
        limit: 3,
      })
      setSearch({ status: 'done', query: trimmedQuery, results })
      setHighlighted(savedMatches.length)
    } catch (error) {
      console.error('Place search failed:', error)
      setSearch({ status: 'error', query: trimmedQuery })
    }
  }

  const choose = (option: Option) => {
    if (option.type === 'saved') {
      void commit({ placeId: option.place.id, text: option.place.name, coords: option.place.coords })
    } else if (option.type === 'candidate') {
      void commit(
        { text: option.candidate.name, coords: option.candidate.coords },
        option.candidate.address
      )
    } else if (option.type === 'search') {
      void runSearch()
    } else {
      setPinModal('drop')
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setHighlighted(index => Math.min(index + 1, options.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setHighlighted(index => Math.max(index - 1, -1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (highlighted >= 0 && options[highlighted]) {
        choose(options[highlighted])
      } else if (trimmedQuery) {
        void runSearch()
      }
    } else if (event.key === 'Escape') {
      closeEditor()
      inputRef.current?.blur()
    }
  }

  const handleSavePlace = async () => {
    if (!saveForm || !value?.coords || !saveForm.name.trim()) return
    const place = createPlace({
      name: saveForm.name,
      kind: saveForm.kind,
      coords: value.coords,
      address: lastAddress || (value.text !== saveForm.name ? value.text : undefined),
      location: context.location,
    })
    setIsWorking(true)
    try {
      await savePlace(place)
      await onChange({ placeId: place.id, text: place.name, coords: place.coords })
      setSaveForm(null)
    } finally {
      setIsWorking(false)
    }
  }

  const handlePinSave = async (coords: Coord) => {
    if (pinModal === 'adjust' && linkedPlace) {
      await savePlace({ ...linkedPlace, coords })
      return
    }
    const text = pinModal === 'adjust'
      ? value?.text || 'Dropped pin'
      : trimmedQuery || (contextLabel ? `Pin in ${contextLabel}` : 'Dropped pin')
    await commit({ text, coords })
  }

  const linkedUsage = linkedPlace ? usage.get(linkedPlace.id) || 0 : 0

  return (
    <div className="min-w-0">
      <label htmlFor={inputId} className="mb-1 block text-sm font-medium text-gray-700">
        {label}
      </label>
      {hint && <p className="mb-2 text-xs text-gray-500">{hint}</p>}

      {!showInput && value?.coords && (
        <div className="rounded-lg border border-gray-300 bg-white p-2">
          <div className="flex items-start gap-2">
            <span className="text-lg leading-6" aria-hidden>
              {linkedPlace ? getPlaceKindIcon(linkedPlace.kind) : '📌'}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-gray-900">
                {linkedPlace?.name || value.text}
              </p>
              <p className="truncate text-xs text-gray-500">
                {linkedPlace
                  ? [linkedPlace.address, `used ${linkedUsage}×`].filter(Boolean).join(' · ')
                  : lastAddress || 'Not saved as a place'}
              </p>
            </div>
            <div className="flex shrink-0 gap-1">
              <button
                type="button"
                onClick={() => {
                  setIsEditing(true)
                  requestAnimationFrame(() => inputRef.current?.focus())
                }}
                className="rounded px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50"
              >
                Change
              </button>
              {allowClear && (
                <button
                  type="button"
                  onClick={() => void commit(null)}
                  aria-label={`Clear ${label}`}
                  className="rounded px-2 py-1 text-xs text-gray-500 hover:bg-gray-100"
                >
                  ✕
                </button>
              )}
            </div>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 pl-7 text-xs">
            <button type="button" onClick={() => setPinModal('adjust')} className="text-gray-600 underline">
              Adjust pin
            </button>
            {!linkedPlace && !saveForm && (
              <button
                type="button"
                onClick={() => setSaveForm({
                  name: value.text || '',
                  kind: context.preferKind,
                })}
                className="font-medium text-blue-700"
              >
                ☆ Save as a place
              </button>
            )}
          </div>

          {saveForm && (
            <div className="mt-2 space-y-2 rounded bg-blue-50 p-2">
              <input
                type="text"
                value={saveForm.name}
                onChange={event => setSaveForm({ ...saveForm, name: event.target.value })}
                placeholder="Name, e.g. Parents' house"
                className="w-full rounded-md border border-gray-300 px-2 py-1 text-sm"
                autoFocus
              />
              <div className="flex flex-wrap items-center gap-1">
                {(Object.keys(KIND_LABELS) as PlaceKind[]).map(kind => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setSaveForm({ ...saveForm, kind })}
                    className={`rounded-md border px-2 py-1 text-xs ${
                      saveForm.kind === kind
                        ? 'border-blue-400 bg-white font-medium text-blue-700'
                        : 'border-transparent text-gray-600'
                    }`}
                  >
                    {getPlaceKindIcon(kind)} {KIND_LABELS[kind]}
                  </button>
                ))}
                <span className="flex-1" />
                <button type="button" onClick={() => setSaveForm(null)} className="px-2 py-1 text-xs text-gray-600">
                  Not now
                </button>
                <button
                  type="button"
                  onClick={() => void handleSavePlace()}
                  disabled={!saveForm.name.trim() || isWorking}
                  className="rounded-md bg-blue-600 px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
                >
                  Save place
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {showInput && (
        <div className="relative">
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            role="combobox"
            aria-expanded={isEditing}
            aria-autocomplete="list"
            value={query}
            placeholder={placeholder}
            onFocus={() => {
              setIsEditing(true)
              // Lift the field toward the top so the suggestion list isn't hidden
              // behind the bottom tab bar or the on-screen keyboard.
              requestAnimationFrame(() => inputRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
            }}
            onBlur={() => {
              if (!pinModal) closeEditor()
            }}
            onChange={event => {
              setQuery(event.target.value)
              setHighlighted(-1)
            }}
            onKeyDown={handleKeyDown}
            className="w-full scroll-mt-24 rounded-lg border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />

          {isEditing && (
            <div
              // Keep focus in the input while tapping options (also on mobile).
              onPointerDown={event => event.preventDefault()}
              onMouseDown={event => event.preventDefault()}
              className="absolute z-30 mt-1 max-h-80 w-full overflow-y-auto rounded-lg border border-gray-300 bg-white text-sm shadow-lg"
              role="listbox"
            >
              {savedMatches.length > 0 && (
                <SectionHeading>
                  {trimmedQuery
                    ? 'Saved places'
                    : context.preferKind === 'AIRPORT'
                      ? 'Your airports'
                      : contextLabel ? `Saved in ${contextLabel}` : 'Your places'}
                </SectionHeading>
              )}
              {savedMatches.length === 0 && !trimmedQuery && (
                <p className="px-3 py-2 text-xs text-gray-500">
                  No saved places{contextLabel ? ` in ${contextLabel}` : ''} yet. Type an address, hotel, or airport code.
                </p>
              )}

              {options.map((option, index) => {
                const isHighlighted = index === highlighted
                const rowClass = `flex w-full items-start gap-2 px-3 py-2 text-left ${
                  isHighlighted ? 'bg-blue-50' : 'hover:bg-gray-50'
                }`

                if (option.type === 'saved') {
                  const count = usage.get(option.place.id) || 0
                  return (
                    <button key={option.place.id} type="button" role="option" aria-selected={isHighlighted}
                      className={rowClass} onClick={() => choose(option)} onMouseEnter={() => setHighlighted(index)}>
                      <span aria-hidden>{getPlaceKindIcon(option.place.kind)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-gray-900">{option.place.name}</span>
                        {option.place.address && (
                          <span className="block truncate text-xs text-gray-500">{option.place.address}</span>
                        )}
                      </span>
                      {count > 0 && <span className="shrink-0 text-xs text-gray-400">{count}×</span>}
                    </button>
                  )
                }

                if (option.type === 'candidate') {
                  const isFirstCandidate = index === savedMatches.length
                  return (
                    <div key={`${option.candidate.coords.join(',')}-${index}`}>
                      {isFirstCandidate && <SectionHeading>On the map</SectionHeading>}
                      <button type="button" role="option" aria-selected={isHighlighted}
                        className={rowClass} onClick={() => choose(option)} onMouseEnter={() => setHighlighted(index)}>
                        <span aria-hidden>🔍</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-gray-900">{option.candidate.name}</span>
                          <span className="block text-xs text-gray-500">{option.candidate.address}</span>
                        </span>
                      </button>
                    </div>
                  )
                }

                if (option.type === 'search') {
                  return (
                    <button key="search" type="button" role="option" aria-selected={isHighlighted}
                      className={`${rowClass} border-t border-gray-100`} onClick={() => choose(option)}
                      onMouseEnter={() => setHighlighted(index)}>
                      <span aria-hidden>🔍</span>
                      <span className="flex-1 text-blue-700">
                        {search.status === 'loading' && search.query === trimmedQuery
                          ? 'Searching the map…'
                          : search.status === 'error' && search.query === trimmedQuery
                            ? 'Search failed (offline?). Tap to retry.'
                            : search.status === 'done' && search.query === trimmedQuery
                              ? `No map results for “${trimmedQuery}”. Try adding a city.`
                              : `Search the map for “${trimmedQuery}”`}
                      </span>
                      <span className="text-xs text-gray-400">Enter</span>
                    </button>
                  )
                }

                return (
                  <button key="pin" type="button" role="option" aria-selected={isHighlighted}
                    className={`${rowClass} border-t border-gray-100 text-gray-600`} onClick={() => choose(option)}
                    onMouseEnter={() => setHighlighted(index)}>
                    <span aria-hidden>📌</span>
                    <span className="flex-1">Drop a pin on the map instead</span>
                  </button>
                )
              })}

              {hasValue && (
                <button type="button" onClick={closeEditor}
                  className="w-full border-t border-gray-100 px-3 py-2 text-left text-xs text-gray-500 hover:bg-gray-50">
                  Keep {linkedPlace?.name || value?.text}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <PinMapModal
        isOpen={pinModal !== null}
        title={pinModal === 'adjust' ? `Adjust pin: ${linkedPlace?.name || value?.text || label}` : 'Drop a pin'}
        initialCoords={pinModal === 'adjust' && isUsableCoord(value?.coords) ? value!.coords : undefined}
        fallbackCenter={fallbackCenter}
        note={pinModal === 'adjust' && linkedPlace && linkedUsage > 1
          ? `This is the saved place “${linkedPlace.name}”. Moving its pin updates all ${linkedUsage} trips that use it.`
          : undefined}
        onSave={handlePinSave}
        onClose={() => {
          setPinModal(null)
          closeEditor()
        }}
      />
    </div>
  )
}

function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <p className="bg-gray-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
      {children}
    </p>
  )
}
