import { MappingMetadata, RouteSegment, TravelEntry } from '../types/travel'
import { buildRouteSegments } from './routeSegments'

const newYorkHomebase: [number, number] = [40.7649849, -73.9811048]
const newJerseyErrand: [number, number] = [40.8928076, -73.9734301]

const nyNjErrandEntries: TravelEntry[] = [
  {
    id: 'ny-homebase-arrival',
    timestamp: '2026-05-12T15:00:00.000Z',
    location: { country: 'United States', state: 'New York' },
    type: 'BorderCross',
  },
  {
    id: 'nj-errand-arrival',
    timestamp: '2026-05-12T19:59:00.000Z',
    location: { country: 'United States', state: 'New Jersey' },
    type: 'BorderCross',
  },
  {
    id: 'ny-return-arrival',
    timestamp: '2026-05-13T01:09:00.000Z',
    location: { country: 'United States', state: 'New York' },
    type: 'BorderCross',
  },
]

const nyNjErrandMetadata: MappingMetadata[] = [
  {
    entryId: 'ny-homebase-arrival',
    travelMethod: 'FLIGHT',
    coords: {
      origin: [41.9786, -87.9048],
      destination: [40.7769, -73.874],
    },
    homebaseCoords: newYorkHomebase,
    addressInputs: {
      origin: 'ORD',
      destination: 'LGA',
      homebase: '200 W 56th St New York',
    },
    source: 'USER_INPUT',
    lastUpdated: '2026-05-13T00:00:00.000Z',
  },
  {
    entryId: 'nj-errand-arrival',
    travelMethod: 'DRIVE',
    coords: {
      origin: newYorkHomebase,
      destination: newJerseyErrand,
    },
    addressInputs: {
      origin: '',
      destination: '52 E Palisade Ave',
      homebase: '',
    },
    source: 'USER_INPUT',
    lastUpdated: '2026-05-13T00:00:00.000Z',
  },
  {
    entryId: 'ny-return-arrival',
    travelMethod: 'DRIVE',
    coords: {
      origin: newJerseyErrand,
      destination: newYorkHomebase,
    },
    addressInputs: {
      origin: '52 E Palisade Ave',
      destination: '200 W 56th St New York',
      homebase: '',
    },
    source: 'USER_INPUT',
    lastUpdated: '2026-05-13T00:00:00.000Z',
  },
]

export function buildNyNjErrandSanitySegments(): RouteSegment[] {
  return buildRouteSegments({
    entries: nyNjErrandEntries,
    metadata: nyNjErrandMetadata,
  })
}

export function assertNyNjErrandSanity(): void {
  const routes = buildNyNjErrandSanitySegments()
  const errandStop = routes.find(route => route.id === 'segment:ny-homebase-arrival:nj-errand-arrival')
  const errandReturn = routes.find(route => route.id === 'segment:nj-errand-arrival:ny-return-arrival')
  const unwantedConnector = routes.find(route => (
    route.id === 'gap:after:segment:ny-homebase-arrival:nj-errand-arrival'
  ))

  if (errandStop?.classification !== 'ERRAND_STOP') {
    throw new Error(`Expected New Jersey to classify as ERRAND_STOP, got ${errandStop?.classification || 'missing'}.`)
  }

  if (errandReturn?.classification !== 'ERRAND_RETURN') {
    throw new Error(`Expected New York return to classify as ERRAND_RETURN, got ${errandReturn?.classification || 'missing'}.`)
  }

  if (unwantedConnector) {
    throw new Error('Expected no inferred connector from New Jersey route end to a New Jersey stay anchor.')
  }
}
