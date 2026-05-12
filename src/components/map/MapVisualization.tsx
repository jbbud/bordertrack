/**
 * Map Visualization Component
 * Interactive world map with travel route visualization and animation
 */

import { useState, useEffect, useRef } from 'react'
import { MapContainer, TileLayer, Polyline, Marker, Popup, useMap } from 'react-leaflet'
import { Card, Button } from '../ui'
import { TravelEntry, MappingMetadata } from '../../types/travel'
import { getAllEntries, getAllMappingMetadata, deleteOrphanMappingMetadata, clearMappingMetadataForEntries, getYearMetadata } from '../../db/schema'
import * as turf from '@turf/turf'
import L from 'leaflet'
import { isOvernightStay } from '../../utils/timeCalc'

// Fix for default markers in react-leaflet
delete (L.Icon.Default.prototype as any)._getIconUrl
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
})

interface MapVisualizationProps {
  selectedYear?: number
}

interface RouteData {
  entry: TravelEntry
  metadata: MappingMetadata
  geometry?: any // GeoJSON geometry
  isGapRoute?: boolean
}

const GAP_COORD_LEEWAY = 0.001

const coordsAreClose = (a: [number, number], b: [number, number], tolerance = GAP_COORD_LEEWAY) => {
  return Math.abs(a[0] - b[0]) <= tolerance && Math.abs(a[1] - b[1]) <= tolerance
}

export function MapVisualization({ selectedYear }: MapVisualizationProps) {
  const [routes, setRoutes] = useState<RouteData[]>([])
  const [loading, setLoading] = useState(false)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTimeIndex, setCurrentTimeIndex] = useState(0)
  const [reloadTrigger, setReloadTrigger] = useState(0)
  const animationRef = useRef<NodeJS.Timeout>()

  // Load routes for the selected year
  useEffect(() => {
    const loadRoutes = async () => {
      setLoading(true)
      try {
        const [allEntries, allMetadata] = await Promise.all([
          getAllEntries(),
          getAllMappingMetadata()
        ])

        const entryMap = new Map(allEntries.map((entry) => [entry.id, entry]))
        const metadataMap = new Map(allMetadata.map((metadata) => [metadata.entryId, metadata]))
        const validEntryIds = allEntries.map((entry) => entry.id)

        // Remove any stale mapping metadata that no longer belongs to the current log
        await deleteOrphanMappingMetadata(validEntryIds)

        // Sort entries by timestamp to find next entries
        const sortedEntries = [...allEntries].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
        const nextEntryMap = new Map<string, TravelEntry>()
        for (let i = 0; i < sortedEntries.length - 1; i++) {
          nextEntryMap.set(sortedEntries[i].id, sortedEntries[i + 1])
        }

        const routeData: RouteData[] = []

        for (const metadata of allMetadata) {
          const entry = entryMap.get(metadata.entryId)
          if (!entry) {
            continue
          }

          // Skip true drive-through routes (DRIVE with no overnight stay and next entry not FLIGHT)
          if (metadata.travelMethod === 'DRIVE') {
            const nextEntry = nextEntryMap.get(entry.id)
            const nextMetadata = nextEntry ? metadataMap.get(nextEntry.id) : undefined
            const isOvernight = isOvernightStay(entry, nextEntry)
            const nextIsFlight = nextMetadata?.travelMethod === 'FLIGHT'
            if (!isOvernight && !nextIsFlight) {
              continue // Skip this drive-through route
            }
          }

          try {
            const route: RouteData = {
              entry,
              metadata,
              geometry: await generateRouteGeometry(metadata)
            }

            // Filter by year if specified
            if (selectedYear) {
              const entryYear = new Date(route.entry.timestamp).getFullYear()
              if (entryYear !== selectedYear) continue
            }

            routeData.push(route)
          } catch (error) {
            console.error('Failed to load route for entry:', metadata.entryId, error)
          }
        }

        // Sort by timestamp for animation
        routeData.sort((a, b) => new Date(a.entry.timestamp).getTime() - new Date(b.entry.timestamp).getTime())

        // Insert a start-of-year route from the configured year starting location
        const routeDataWithStart: RouteData[] = [...routeData]
        if (selectedYear) {
          const yearMeta = await getYearMetadata(selectedYear)
          if (yearMeta?.startingCoords && routeDataWithStart.length > 0) {
            const firstRoute = routeDataWithStart[0]
            if (!coordsAreClose(yearMeta.startingCoords, firstRoute.metadata.coords.origin)) {
              const startRoute = await createStartRoute(yearMeta.startingCoords, firstRoute)
              if (startRoute.geometry) {
                routeDataWithStart.unshift(startRoute)
              }
            }
          }
        }

        // Insert synthetic gap routes for any mismatched consecutive origin/destination pairs
        const routedWithGaps: RouteData[] = []
        for (let i = 0; i < routeDataWithStart.length; i += 1) {
          const current = routeDataWithStart[i]
          if (i > 0) {
            const previous = routeDataWithStart[i - 1]
            if (!coordsAreClose(previous.metadata.coords.destination, current.metadata.coords.origin)) {
              const gapRoute = await createGapRoute(previous, current)
              if (gapRoute.geometry) {
                routedWithGaps.push(gapRoute)
              }
            }
          }
          routedWithGaps.push(current)
        }

        setRoutes(routedWithGaps)
      } catch (error) {
        console.error('Failed to load routes:', error)
      } finally {
        setLoading(false)
      }
    }

    loadRoutes()
  }, [selectedYear, reloadTrigger])

  // Generate route geometry using Turf.js or OSRM
  const createStartRoute = async (startingCoords: [number, number], firstRoute: RouteData): Promise<RouteData> => {
    const startEntry: TravelEntry = {
      id: `start-${firstRoute.entry.id}`,
      timestamp: firstRoute.entry.timestamp,
      location: { country: 'Starting location', state: 'Year start' },
      type: 'ManualAdjustment',
      notes: 'Synthetic route from year start location to first route origin'
    }

    const startMetadata: MappingMetadata = {
      entryId: startEntry.id,
      travelMethod: 'DRIVE',
      coords: {
        origin: startingCoords,
        destination: firstRoute.metadata.coords.origin
      },
      confidence: 'LOW',
      source: 'DEFAULT_CENTROID',
      lastUpdated: new Date().toISOString()
    }

    const geometry = await generateRouteGeometry(startMetadata)
    return {
      entry: startEntry,
      metadata: startMetadata,
      geometry,
      isGapRoute: true
    }
  }

  const createGapRoute = async (previous: RouteData, current: RouteData): Promise<RouteData> => {
    const gapEntry: TravelEntry = {
      id: `gap-${previous.entry.id}-${current.entry.id}`,
      timestamp: current.entry.timestamp,
      location: { country: 'Gap Route', state: 'Transition' },
      type: 'ManualAdjustment',
      notes: 'Synthetic route to bridge origin/destination mismatch'
    }

    const gapMetadata: MappingMetadata = {
      entryId: gapEntry.id,
      travelMethod: 'DRIVE',
      coords: {
        origin: previous.metadata.coords.destination,
        destination: current.metadata.coords.origin
      },
      confidence: 'LOW',
      source: 'DEFAULT_CENTROID',
      lastUpdated: new Date().toISOString()
    }

    const geometry = await generateRouteGeometry(gapMetadata)
    return {
      entry: gapEntry,
      metadata: gapMetadata,
      geometry,
      isGapRoute: true
    }
  }

  const generateRouteGeometry = async (metadata: MappingMetadata) => {
    try {
      const { coords } = metadata

      if (metadata.travelMethod === 'FLIGHT') {
        // Create a great circle route for flights
        const origin = turf.point([coords.origin[1], coords.origin[0]]) // [lng, lat]
        const destination = turf.point([coords.destination[1], coords.destination[0]])

        const greatCircle = turf.greatCircle(origin, destination, { npoints: 100 })
        return greatCircle.geometry
      } else if (metadata.travelMethod === 'DRIVE') {
        // Use OSRM to get driving route geometry
        try {
          const response = await fetch(
            `https://router.project-osrm.org/route/v1/driving/${coords.origin[1]},${coords.origin[0]};${coords.destination[1]},${coords.destination[0]}?overview=full&geometries=geojson`
          )

          if (response.ok) {
            const data = await response.json()
            if (data.routes && data.routes[0] && data.routes[0].geometry) {
              return data.routes[0].geometry
            }
          }
        } catch (error) {
          console.warn('OSRM routing failed, falling back to straight line:', error)
        }

        // Fallback to straight line if OSRM fails
        const line = turf.lineString([
          [coords.origin[1], coords.origin[0]],
          [coords.destination[1], coords.destination[0]]
        ])
        return line.geometry



      
      
      } else {
        // For other travel methods, create a simple straight line
        const line = turf.lineString([
          [coords.origin[1], coords.origin[0]],
          [coords.destination[1], coords.destination[0]]
        ])
        return line.geometry
      }
    } catch (error) {
      console.error('Failed to generate route geometry:', error)
      return null
    }
  }

  // Animation controls
  const startAnimation = () => {
    if (routes.length === 0) return

    setIsPlaying(true)
    setCurrentTimeIndex(0)

    animationRef.current = setInterval(() => {
      setCurrentTimeIndex(prev => {
        if (prev >= routes.length - 1) {
          setIsPlaying(false)
          if (animationRef.current) clearInterval(animationRef.current)
          return prev
        }
        return prev + 1
      })
    }, 1000) // 1 second per route
  }

  const stopAnimation = () => {
    setIsPlaying(false)
    if (animationRef.current) {
      clearInterval(animationRef.current)
    }
  }

  const resetAnimation = () => {
    stopAnimation()
    setCurrentTimeIndex(0)
  }

  const handleClearSelectedYearMetadata = async () => {
    if (!selectedYear) return
    const confirmation = window.confirm(
      `Clear mapping metadata for ${selectedYear}? This will remove route metadata for that year and reload the map.`
    )
    if (!confirmation) return

    try {
      setLoading(true)
      const allEntries = await getAllEntries()
      const selectedYearEntryIds = allEntries
        .filter(entry => new Date(entry.timestamp).getFullYear() === selectedYear)
        .map(entry => entry.id)

      await clearMappingMetadataForEntries(selectedYearEntryIds)
      setReloadTrigger(prev => prev + 1)
    } catch (error) {
      console.error('Failed to clear selected year metadata:', error)
      alert('Failed to clear mapping metadata. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  // Routes to display (all or up to current animation index)
  const displayRoutes = isPlaying ? routes.slice(0, currentTimeIndex + 1) : routes

  if (loading) {
    return (
      <Card className="text-center py-8">
        <p className="text-gray-600">Loading map data...</p>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      {/* Animation Controls */}
      <Card>
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold text-gray-900">Travel Animation</h3>
            <p className="text-sm text-gray-600">
              {isPlaying ? `Playing: Route ${currentTimeIndex + 1} of ${routes.length}` : 'Ready to play'}
            </p>
          </div>
          <div className="flex gap-2">
            {!isPlaying ? (
              <Button onClick={startAnimation} disabled={routes.length === 0}>
                ▶️ Play
              </Button>
            ) : (
              <Button onClick={stopAnimation} variant="secondary">
                ⏸️ Pause
              </Button>
            )}
            <Button onClick={resetAnimation} variant="secondary">
              🔄 Reset
            </Button>
            <Button
              onClick={() => {
                setRoutes([])
                setCurrentTimeIndex(0)
                setIsPlaying(false)
                setReloadTrigger(prev => prev + 1)
              }}
              variant="secondary"
              size="sm"
            >
              🔄 Reload Routes
            </Button>
            <Button
              onClick={handleClearSelectedYearMetadata}
              variant="danger"
              size="sm"
            >
              🧹 Clear Year Metadata
            </Button>
          </div>
        </div>
      </Card>

      {/* Map Container */}
      <Card className="p-0 overflow-hidden">
        <div className="h-96 w-full">
          <MapContainer
            center={[20, 0] as [number, number]} // Center of the world
            zoom={2}
            style={{ height: '100%', width: '100%', position: 'relative', zIndex: 0 }}
            className="rounded-lg relative z-0"
          >
            <TileLayer
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            />

            {/* Render Routes */}
            {displayRoutes.map((route, index) => (
              <RouteLayer
                key={route.entry.id}
                route={route}
                isVisible={true}
                isAnimated={isPlaying && index <= currentTimeIndex}
              />
            ))}
          </MapContainer>
        </div>
      </Card>

      {/* Route Summary */}
      {routes.length > 0 && (
        <Card>
          <h4 className="font-medium text-gray-900 mb-2">Routes Summary</h4>
          <div className="text-sm text-gray-600">
            <p>Total routes: {routes.length}</p>
            <p>Flights: {routes.filter(r => r.metadata.travelMethod === 'FLIGHT' && !r.isGapRoute).length}</p>
            <p>Drives: {routes.filter(r => r.metadata.travelMethod === 'DRIVE' && !r.isGapRoute).length}</p>
            <p>Other: {routes.filter(r => r.metadata.travelMethod === 'OTHER').length}</p>
            <p>Gap transitions: {routes.filter(r => r.isGapRoute).length}</p>
          </div>

          {/* Debug: Show route details */}
          <div className="mt-4">
            <h5 className="font-medium text-gray-900 mb-2">Route Details (Debug)</h5>
            <div className="max-h-60 overflow-y-auto space-y-2">
              {routes.map((route, index) => (
                <div key={route.entry.id} className="text-xs bg-gray-50 p-2 rounded">
                  <div className="font-medium">
                    {index + 1}. {route.isGapRoute ? 'Drive gap' : route.metadata.travelMethod} - {new Date(route.entry.timestamp).toLocaleDateString()}
                  </div>
                  <div className="text-gray-500 break-words">
                    Entry ID: {route.entry.id}
                  </div>
                  <div className="text-gray-500">
                    Source: {route.metadata.source}
                  </div>
                  <div>
                    Origin: {route.metadata.coords.origin[0].toFixed(4)}, {route.metadata.coords.origin[1].toFixed(4)}
                  </div>
                  <div>
                    Dest: {route.metadata.coords.destination[0].toFixed(4)}, {route.metadata.coords.destination[1].toFixed(4)}
                  </div>
                  <div className="text-gray-500">
                    {route.entry.location.state || route.entry.location.country}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Card>
      )}
    </div>
  )
}

// Component to render individual routes on the map
interface RouteLayerProps {
  route: RouteData
  isVisible: boolean
  isAnimated: boolean
}

function RouteLayer({ route, isVisible, isAnimated }: RouteLayerProps) {
  const map = useMap()

  if (!isVisible || !route.geometry) return null

  const coordinates = route.geometry.coordinates.map((coord: [number, number]) => [coord[1], coord[0]]) // Convert to [lat, lng]

  // Fit map to show all routes when they change
  useEffect(() => {
    if (coordinates.length > 0) {
      const bounds = L.latLngBounds(coordinates)
      map.fitBounds(bounds, { padding: [20, 20] })
    }
  }, [coordinates, map])

  const routeColor = route.isGapRoute ? '#ad3416' : // Red for gap routes
                     route.metadata.travelMethod === 'FLIGHT' ? '#3b82f6' : // Blue for flights
                     route.metadata.travelMethod === 'DRIVE' ? '#ad3416' :  // Red for drives
                     '#f59e0b' // Amber for other

  return (
    <>
      {/* Route Line */}
      <Polyline
        positions={coordinates}
        pathOptions={{
          color: routeColor,
          weight: route.isGapRoute ? 2 : 3,
          opacity: route.isGapRoute ? 0.6 : (isAnimated ? 1 : 0.7),
        }}
      />

      {/* Origin Marker */}
      <Marker position={coordinates[0]}>
        <Popup>
          <div className="text-sm">
            <strong>Origin</strong><br />
            {route.isGapRoute ? 'Transition start' : route.metadata.travelMethod === 'FLIGHT' ? 'Flight departure' : 'Starting point'}<br />
            {coordinates[0][0].toFixed(4)}, {coordinates[0][1].toFixed(4)}
          </div>
        </Popup>
      </Marker>

      {/* Destination Marker */}
      <Marker position={coordinates[coordinates.length - 1]}>
        <Popup>
          <div className="text-sm">
            <strong>Destination</strong><br />
            {route.isGapRoute ? 'Transition end' : route.metadata.travelMethod === 'FLIGHT' ? 'Flight arrival' : 'Ending point'}<br />
            {coordinates[coordinates.length - 1][0].toFixed(4)}, {coordinates[coordinates.length - 1][1].toFixed(4)}
          </div>
        </Popup>
      </Marker>
    </>
  )
}