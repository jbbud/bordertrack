import { createContext, ReactNode, useContext, useMemo } from 'react'
import { SavedPlace } from '../../types/travel'
import { db } from '../../db/schema'
import { useLiveQuery } from '../../hooks/useLiveQuery'
import { countPlaceUsage } from '../../utils/places'

interface PlacesContextValue {
  places: SavedPlace[]
  placesById: Map<string, SavedPlace>
  usage: Map<string, number>
  isLoading: boolean
}

const PlacesContext = createContext<PlacesContextValue | undefined>(undefined)

/**
 * One live subscription to saved places and their usage, shared by every
 * PlaceField on the page.
 */
export function PlacesProvider({ children }: { children: ReactNode }) {
  const data = useLiveQuery(async () => {
    const [places, metadata, yearMetadata] = await Promise.all([
      db.places.toArray(),
      db.mappingMetadata.toArray(),
      db.yearMetadata.toArray(),
    ])
    return { places, usage: countPlaceUsage(metadata, yearMetadata) }
  }, [])

  const value = useMemo<PlacesContextValue>(() => {
    const places = data?.places || []
    return {
      places,
      placesById: new Map(places.map(place => [place.id, place])),
      usage: data?.usage || new Map(),
      isLoading: data === undefined,
    }
  }, [data])

  return <PlacesContext.Provider value={value}>{children}</PlacesContext.Provider>
}

export function usePlaces(): PlacesContextValue {
  const context = useContext(PlacesContext)
  if (!context) {
    throw new Error('usePlaces must be used within a PlacesProvider')
  }
  return context
}
