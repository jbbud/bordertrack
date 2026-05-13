/**
 * Map Visualization Component
 * Interactive world map with derived route segments and animation
 */

import { useEffect, useRef, useState } from 'react'
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from 'react-leaflet'
import { Card, Button } from '../ui'
import { RouteSegment, TravelEntry } from '../../types/travel'
import {
  clearMappingMetadataForEntries,
  deleteOrphanMappingMetadata,
  getAllMappingMetadata,
  getYearMetadata,
} from '../../db/schema'
import { buildRouteSegments } from '../../utils/routeSegments'
import * as turf from '@turf/turf'
import L from 'leaflet'

// Fix for default markers in react-leaflet
delete (L.Icon.Default.prototype as any)._getIconUrl
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
})

interface MapVisualizationProps {
  selectedYear?: number
  entries: TravelEntry[]
}

interface RenderedRouteSegment extends RouteSegment {
  geometry?: any
}

export function MapVisualization({ selectedYear, entries }: MapVisualizationProps) {
  const [routes, setRoutes] = useState<RenderedRouteSegment[]>([])
  const [loading, setLoading] = useState(false)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTimeIndex, setCurrentTimeIndex] = useState(0)
  const [reloadTrigger, setReloadTrigger] = useState(0)
  const animationRef = useRef<ReturnType<typeof setInterval>>()

  useEffect(() => {
    let cancelled = false

    const loadRoutes = async () => {
      setLoading(true)
      try {
        const validEntryIds = entries.map(entry => entry.id)
        const [mappingMetadata, yearMetadata] = await Promise.all([
          getAllMappingMetadata(),
          selectedYear ? getYearMetadata(selectedYear) : Promise.resolve(undefined),
        ])

        await deleteOrphanMappingMetadata(validEntryIds)

        const segments = buildRouteSegments({
          entries,
          metadata: mappingMetadata,
          selectedYear,
          yearMetadata,
        })

        const renderedRoutes = await Promise.all(
          segments.map(async segment => ({
            ...segment,
            geometry: await generateRouteGeometry(segment),
          }))
        )

        if (!cancelled) {
          setRoutes(renderedRoutes.filter(route => route.geometry))
          setCurrentTimeIndex(0)
          setIsPlaying(false)
        }
      } catch (error) {
        console.error('Failed to load routes:', error)
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    loadRoutes()

    return () => {
      cancelled = true
    }
  }, [entries, selectedYear, reloadTrigger])

  useEffect(() => {
    return () => {
      if (animationRef.current) {
        clearInterval(animationRef.current)
      }
    }
  }, [])

  const startAnimation = () => {
    if (routes.length === 0) return

    if (animationRef.current) {
      clearInterval(animationRef.current)
    }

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
    }, 1000)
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
      `Clear mapping metadata for ${selectedYear}? This will remove route prep for that year and reload the map.`
    )
    if (!confirmation) return

    try {
      setLoading(true)
      const selectedYearEntryIds = entries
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
      <Card>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-lg font-semibold text-gray-900">Travel Animation</h3>
            <p className="text-sm text-gray-600">
              {routes.length === 0
                ? 'No route segments for this year yet'
                : isPlaying
                  ? `Playing route ${currentTimeIndex + 1} of ${routes.length}`
                  : `${routes.length} derived route segments ready`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!isPlaying ? (
              <Button onClick={startAnimation} disabled={routes.length === 0}>
                Play
              </Button>
            ) : (
              <Button onClick={stopAnimation} variant="secondary">
                Pause
              </Button>
            )}
            <Button onClick={resetAnimation} variant="secondary">
              Reset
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
              Reload
            </Button>
            <Button
              onClick={handleClearSelectedYearMetadata}
              variant="danger"
              size="sm"
              disabled={!selectedYear}
            >
              Clear Prep
            </Button>
          </div>
        </div>
      </Card>

      <Card className="p-0 overflow-hidden">
        <div className="h-96 w-full">
          <MapContainer
            center={[20, 0] as [number, number]}
            zoom={2}
            style={{ height: '100%', width: '100%', position: 'relative', zIndex: 0 }}
            className="rounded-lg relative z-0"
          >
            <TileLayer
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            />

            <FitMapToRoutes routes={displayRoutes} />

            {displayRoutes.map(route => (
              <RouteLayer
                key={route.id}
                route={route}
                isAnimated={isPlaying}
              />
            ))}
          </MapContainer>
        </div>
      </Card>

      {routes.length > 0 && (
        <Card>
          <h4 className="font-medium text-gray-900 mb-2">Route Summary</h4>
          <div className="grid grid-cols-2 gap-2 text-sm text-gray-600 sm:grid-cols-4">
            <p>Total: {routes.length}</p>
            <p>Prepped: {routes.filter(route => route.quality === 'PREPPED').length}</p>
            <p>Rough: {routes.filter(route => route.quality === 'ROUGH').length}</p>
            <p>Partial: {routes.filter(route => route.quality === 'PARTIAL').length}</p>
            <p>Flights: {routes.filter(route => route.travelMethod === 'FLIGHT').length}</p>
            <p>Drives: {routes.filter(route => route.travelMethod === 'DRIVE').length}</p>
            <p>Connectors: {routes.filter(route => route.kind === 'GAP').length}</p>
            <p>Errands: {routes.filter(route => route.classification === 'ERRAND_STOP').length}</p>
            <p>Pass-throughs: {routes.filter(route => route.classification === 'DRIVE_THROUGH').length}</p>
          </div>

          <div className="mt-4 max-h-72 space-y-2 overflow-y-auto">
            {routes.map((route, index) => (
              <div key={route.id} className="rounded border border-gray-200 bg-gray-50 p-2 text-xs">
                <div className="font-medium text-gray-900">
                  {index + 1}. {route.fromLabel} to {route.toLabel}
                </div>
                <div className="text-gray-600">
                  {formatTravelMethod(route.travelMethod)} · {formatQuality(route.quality)} · {formatClassification(route.classification)}
                </div>
                {route.warnings.length > 0 && (
                  <div className="mt-1 text-yellow-700">
                    {route.warnings.join(' ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}

async function generateRouteGeometry(segment: RouteSegment) {
  const { coords } = segment

  try {
    if (segment.geometryMode === 'GREAT_CIRCLE') {
      const origin = turf.point([coords.origin[1], coords.origin[0]])
      const destination = turf.point([coords.destination[1], coords.destination[0]])
      return turf.greatCircle(origin, destination, { npoints: 100 }).geometry
    }

    if (segment.geometryMode === 'DRIVING') {
      try {
        const response = await fetch(
          `https://router.project-osrm.org/route/v1/driving/${coords.origin[1]},${coords.origin[0]};${coords.destination[1]},${coords.destination[0]}?overview=full&geometries=geojson`
        )

        if (response.ok) {
          const data = await response.json()
          if (data.routes?.[0]?.geometry) {
            return data.routes[0].geometry
          }
        }
      } catch (error) {
        console.warn('OSRM routing failed, falling back to straight line:', error)
      }
    }

    return turf.lineString([
      [coords.origin[1], coords.origin[0]],
      [coords.destination[1], coords.destination[0]],
    ]).geometry
  } catch (error) {
    console.error('Failed to generate route geometry:', error)
    return null
  }
}

interface FitMapToRoutesProps {
  routes: RenderedRouteSegment[]
}

function FitMapToRoutes({ routes }: FitMapToRoutesProps) {
  const map = useMap()

  useEffect(() => {
    const coordinates = routes.flatMap(route => getLatLngCoordinates(route.geometry))
    if (coordinates.length === 0) return

    if (coordinates.length === 1) {
      map.setView(coordinates[0], 6)
      return
    }

    const bounds = L.latLngBounds(coordinates)
    map.fitBounds(bounds, { padding: [20, 20] })
  }, [routes, map])

  return null
}

interface RouteLayerProps {
  route: RenderedRouteSegment
  isAnimated: boolean
}

function RouteLayer({ route, isAnimated }: RouteLayerProps) {
  const coordinates = getLatLngCoordinates(route.geometry)

  if (coordinates.length === 0) return null

  const origin = coordinates[0]
  const destination = coordinates[coordinates.length - 1]
  const routeColor = getRouteColor(route)

  return (
    <>
      <Polyline
        positions={coordinates}
        pathOptions={{
          color: routeColor,
          weight: route.kind === 'GAP' ? 2 : route.quality === 'ROUGH' ? 2 : 3,
          opacity: isAnimated ? 1 : route.quality === 'ROUGH' ? 0.55 : 0.75,
          dashArray: route.kind === 'GAP' ? '3 6' : route.quality === 'ROUGH' ? '6 6' : route.quality === 'PARTIAL' ? '4 4' : undefined,
        }}
      />

      <Marker position={origin}>
        <Popup>
          <div className="text-sm">
            <strong>{route.fromLabel}</strong><br />
            Start of {route.toLabel} segment<br />
            {origin[0].toFixed(4)}, {origin[1].toFixed(4)}
          </div>
        </Popup>
      </Marker>

      <Marker position={destination}>
        <Popup>
          <div className="text-sm">
            <strong>{route.toLabel}</strong><br />
            {formatQuality(route.quality)} {formatTravelMethod(route.travelMethod).toLowerCase()} route<br />
            {destination[0].toFixed(4)}, {destination[1].toFixed(4)}
          </div>
        </Popup>
      </Marker>
    </>
  )
}

function getLatLngCoordinates(geometry: any): [number, number][] {
  if (!geometry) return []

  if (geometry.type === 'LineString') {
    return geometry.coordinates.map((coord: [number, number]) => [coord[1], coord[0]])
  }

  if (geometry.type === 'MultiLineString') {
    return geometry.coordinates
      .flat()
      .map((coord: [number, number]) => [coord[1], coord[0]])
  }

  return []
}

function getRouteColor(route: RouteSegment): string {
  if (route.kind === 'GAP') return '#ad3416'
  if (route.quality === 'ROUGH') return '#6b7280'
  if (route.quality === 'PARTIAL') return '#f59e0b'
  if (route.travelMethod === 'FLIGHT') return '#2563eb'
  if (route.travelMethod === 'DRIVE') return '#b91c1c'
  return '#0f766e'
}

function formatTravelMethod(method: RouteSegment['travelMethod']): string {
  if (method === 'FLIGHT') return 'Flight'
  if (method === 'DRIVE') return 'Drive'
  return 'Other'
}

function formatQuality(quality: RouteSegment['quality']): string {
  if (quality === 'PREPPED') return 'Prepped'
  if (quality === 'PARTIAL') return 'Partial'
  return 'Rough'
}

function formatClassification(classification: RouteSegment['classification']): string {
  switch (classification) {
    case 'ERRAND_STOP':
      return 'Errand stop'
    case 'DRIVE_THROUGH':
      return 'Pass-through'
    case 'OVERNIGHT_STAY':
      return 'Overnight stay'
    case 'TERMINAL_STAY':
      return 'Current or final stay'
    default:
      return 'Same-day stop'
  }
}
