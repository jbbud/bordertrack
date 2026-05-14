/**
 * Map Visualization Component
 * Interactive world map with derived route segments and animation
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from 'react-leaflet'
import { Card, Button } from '../ui'
import { RouteSegment, TravelEntry } from '../../types/travel'
import {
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

interface RouteAnimationState {
  isPlaying: boolean
  routeIndex: number
  cameraProgress: number
  routeProgress: number
}

const CAMERA_INTERPOLATION_MS = 900
const ARROW_START_CAMERA_PROGRESS = 0.85
const ROUTE_TRAVEL_MS = 1800
const ROUTE_TOTAL_MS = CAMERA_INTERPOLATION_MS * ARROW_START_CAMERA_PROGRESS + ROUTE_TRAVEL_MS
const CAMERA_PADDING: [number, number] = [24, 24]

const idleAnimationState: RouteAnimationState = {
  isPlaying: false,
  routeIndex: 0,
  cameraProgress: 1,
  routeProgress: 0,
}

export function MapVisualization({ selectedYear, entries }: MapVisualizationProps) {
  const [routes, setRoutes] = useState<RenderedRouteSegment[]>([])
  const [loading, setLoading] = useState(false)
  const [animation, setAnimation] = useState<RouteAnimationState>(idleAnimationState)
  const animationRef = useRef<number>()
  const animationRoutes = useMemo(() => getAnimationRoutes(routes), [routes])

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
          if (animationRef.current) {
            cancelAnimationFrame(animationRef.current)
          }
          setAnimation(idleAnimationState)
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
  }, [entries, selectedYear])

  useEffect(() => {
    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current)
      }
    }
  }, [])

  const startAnimation = () => {
    if (animationRoutes.length === 0) return

    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current)
    }

    const routeCount = animationRoutes.length
    const animateRoute = (routeIndex: number, routeStartedAt: number) => {
      animationRef.current = requestAnimationFrame((timestamp) => {
        const elapsed = timestamp - routeStartedAt
        const cameraProgress = clamp(elapsed / CAMERA_INTERPOLATION_MS)
        const routeProgress = clamp(
          (elapsed - CAMERA_INTERPOLATION_MS * ARROW_START_CAMERA_PROGRESS) / ROUTE_TRAVEL_MS
        )

        setAnimation({
          isPlaying: true,
          routeIndex,
          cameraProgress,
          routeProgress,
        })

        if (elapsed < ROUTE_TOTAL_MS) {
          animateRoute(routeIndex, routeStartedAt)
          return
        }

        if (routeIndex < routeCount - 1) {
          animateRoute(routeIndex + 1, timestamp)
          return
        }

        setAnimation({
          isPlaying: false,
          routeIndex,
          cameraProgress: 1,
          routeProgress: 1,
        })
      })
    }

    setAnimation({
      isPlaying: true,
      routeIndex: 0,
      cameraProgress: 0,
      routeProgress: 0,
    })
    animateRoute(0, performance.now())
  }

  const stopAnimation = () => {
    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current)
    }
    setAnimation(prev => ({
      ...prev,
      isPlaying: false,
    }))
  }

  const displayRoutes = animation.isPlaying ? animationRoutes.slice(0, animation.routeIndex + 1) : routes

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
                : animation.isPlaying
                  ? `${animation.routeProgress > 0 ? 'Traveling' : 'Framing'} route ${animation.routeIndex + 1} of ${animationRoutes.length}`
                  : `${routes.length} derived route segments ready`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!animation.isPlaying ? (
              <Button onClick={startAnimation} disabled={animationRoutes.length === 0}>
                Play
              </Button>
            ) : (
              <Button onClick={stopAnimation} variant="secondary">
                Pause
              </Button>
            )}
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

            <MapCameraController
              routes={routes}
              displayRoutes={displayRoutes}
              animation={animation}
            />

            {displayRoutes.map((route, index) => (
              <RouteLayer
                key={route.id}
                route={route}
                mode={animation.isPlaying && index === animation.routeIndex ? 'active' : 'complete'}
                progress={animation.isPlaying && index === animation.routeIndex ? animation.routeProgress : 1}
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
            <p>Returns: {routes.filter(route => route.classification === 'ERRAND_RETURN').length}</p>
            <p>Pass-throughs: {routes.filter(route => route.classification === 'DRIVE_THROUGH').length}</p>
          </div>

          <div className="mt-4 max-h-72 space-y-2 overflow-y-auto">
            {routes.map((route, index) => (
              <div key={route.id} className="rounded border border-gray-200 bg-gray-50 p-2 text-xs">
                <div className="font-medium text-gray-900">
                  {index + 1}. {route.fromLabel} to {route.toLabel}
                </div>
                <div className="text-gray-600">
                  {formatTravelMethod(route.travelMethod)} - {formatQuality(route.quality)} - {formatClassification(route.classification)}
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

interface MapCameraControllerProps {
  routes: RenderedRouteSegment[]
  displayRoutes: RenderedRouteSegment[]
  animation: RouteAnimationState
}

function MapCameraController({ routes, displayRoutes, animation }: MapCameraControllerProps) {
  const map = useMap()
  const transitionKeyRef = useRef('')
  const startBoundsRef = useRef<L.LatLngBounds | null>(null)
  const targetBoundsRef = useRef<L.LatLngBounds | null>(null)

  useEffect(() => {
    if (animation.isPlaying) return

    transitionKeyRef.current = ''
    startBoundsRef.current = null
    targetBoundsRef.current = null

    const bounds = getBoundsForRoutes(routes)
    if (!bounds) return

    map.fitBounds(bounds, { padding: CAMERA_PADDING })
  }, [animation.isPlaying, map, routes])

  useEffect(() => {
    if (!animation.isPlaying) return

    const route = displayRoutes[displayRoutes.length - 1]
    const targetBounds = route ? getBoundsForRoute(route) : null
    if (!targetBounds) return

    const transitionKey = `${animation.routeIndex}:${route.id}`
    if (transitionKeyRef.current !== transitionKey) {
      transitionKeyRef.current = transitionKey
      startBoundsRef.current = map.getBounds()
      targetBoundsRef.current = targetBounds
    }

    if (!startBoundsRef.current || !targetBoundsRef.current) return

    const interpolatedBounds = interpolateBounds(
      startBoundsRef.current,
      targetBoundsRef.current,
      animation.cameraProgress
    )

    map.fitBounds(interpolatedBounds, {
      animate: false,
      padding: CAMERA_PADDING,
    })
  }, [animation, displayRoutes, map])

  return null
}

interface RouteLayerProps {
  route: RenderedRouteSegment
  mode: 'complete' | 'active'
  progress: number
}

function RouteLayer({ route, mode, progress }: RouteLayerProps) {
  const coordinates = getLatLngCoordinates(route.geometry)

  if (coordinates.length === 0) return null

  const origin = coordinates[0]
  const destination = coordinates[coordinates.length - 1]
  const routeColor = getRouteColor(route)
  const routeProgress = getRouteProgress(coordinates, progress)
  const isActive = mode === 'active'

  return (
    <>
      {isActive ? (
        <>
          {routeProgress.remaining.length >= 2 && (
            <Polyline
              positions={routeProgress.remaining}
              pathOptions={{
                ...getRoutePathOptions(route, routeColor),
                opacity: 0.25,
              }}
            />
          )}

          {routeProgress.traveled.length >= 2 && (
            <Polyline
              positions={routeProgress.traveled}
              pathOptions={{
                ...getRoutePathOptions(route, routeColor),
                opacity: getRouteFinalOpacity(route),
              }}
            />
          )}

          {progress > 0 && progress < 1 && (
            <Marker
              position={routeProgress.position}
              icon={createArrowIcon(routeProgress.bearing)}
              interactive={false}
              zIndexOffset={1000}
            />
          )}
        </>
      ) : (
        <Polyline
          positions={coordinates}
          pathOptions={getRoutePathOptions(route, routeColor)}
        />
      )}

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

function getAnimationRoutes(routes: RenderedRouteSegment[]): RenderedRouteSegment[] {
  return routes.reduce<RenderedRouteSegment[]>((animationRoutes, route) => {
    const previousRoute = animationRoutes[animationRoutes.length - 1]
    if (previousRoute && shouldCollapseAnimationRoute(previousRoute, route)) {
      return animationRoutes
    }

    animationRoutes.push(route)
    return animationRoutes
  }, [])
}

function shouldCollapseAnimationRoute(
  previousRoute: RenderedRouteSegment,
  route: RenderedRouteSegment
): boolean {
  if (previousRoute.travelMethod !== 'DRIVE' || route.travelMethod !== 'DRIVE') return false

  const includesDriveThrough =
    previousRoute.classification === 'DRIVE_THROUGH' ||
    route.classification === 'DRIVE_THROUGH'
  if (!includesDriveThrough) return false

  return (
    coordsAreAnimationClose(previousRoute.coords.origin, route.coords.origin) &&
    coordsAreAnimationClose(previousRoute.coords.destination, route.coords.destination)
  )
}

function coordsAreAnimationClose(a: [number, number], b: [number, number]): boolean {
  return Math.abs(a[0] - b[0]) <= 0.001 && Math.abs(a[1] - b[1]) <= 0.001
}

function getBoundsForRoutes(routes: RenderedRouteSegment[]): L.LatLngBounds | null {
  const coordinates = routes.flatMap(route => getLatLngCoordinates(route.geometry))
  return getBoundsForCoordinates(coordinates)
}

function getBoundsForRoute(route: RenderedRouteSegment): L.LatLngBounds | null {
  return getBoundsForCoordinates(getLatLngCoordinates(route.geometry))
}

function getBoundsForCoordinates(coordinates: [number, number][]): L.LatLngBounds | null {
  if (coordinates.length === 0) return null

  const bounds = L.latLngBounds(coordinates)
  if (bounds.getNorth() === bounds.getSouth() && bounds.getEast() === bounds.getWest()) {
    const center = bounds.getCenter()
    return L.latLngBounds(
      [center.lat - 0.25, center.lng - 0.25],
      [center.lat + 0.25, center.lng + 0.25]
    )
  }

  return bounds
}

function interpolateBounds(
  startBounds: L.LatLngBounds,
  targetBounds: L.LatLngBounds,
  progress: number
): L.LatLngBounds {
  const amount = clamp(progress)
  return L.latLngBounds(
    [
      interpolate(startBounds.getSouth(), targetBounds.getSouth(), amount),
      interpolate(startBounds.getWest(), targetBounds.getWest(), amount),
    ],
    [
      interpolate(startBounds.getNorth(), targetBounds.getNorth(), amount),
      interpolate(startBounds.getEast(), targetBounds.getEast(), amount),
    ]
  )
}

interface RouteProgress {
  traveled: [number, number][]
  remaining: [number, number][]
  position: [number, number]
  bearing: number
}

function getRouteProgress(coordinates: [number, number][], progress: number): RouteProgress {
  const amount = clamp(progress)
  const first = coordinates[0]
  const last = coordinates[coordinates.length - 1]

  if (coordinates.length <= 1 || amount <= 0) {
    return {
      traveled: [first],
      remaining: coordinates,
      position: first,
      bearing: coordinates.length > 1 ? getBearing(first, coordinates[1]) : 0,
    }
  }

  if (amount >= 1) {
    return {
      traveled: coordinates,
      remaining: [last],
      position: last,
      bearing: getBearing(coordinates[coordinates.length - 2], last),
    }
  }

  const totalDistance = getRouteDistance(coordinates)
  if (totalDistance === 0) {
    return {
      traveled: coordinates,
      remaining: [last],
      position: last,
      bearing: 0,
    }
  }

  const targetDistance = totalDistance * amount
  const traveled: [number, number][] = [first]
  let distanceSoFar = 0

  for (let index = 0; index < coordinates.length - 1; index += 1) {
    const start = coordinates[index]
    const end = coordinates[index + 1]
    const segmentDistance = getLatLngDistance(start, end)

    if (distanceSoFar + segmentDistance >= targetDistance) {
      const segmentProgress = segmentDistance === 0
        ? 0
        : (targetDistance - distanceSoFar) / segmentDistance
      const position = interpolateLatLng(start, end, segmentProgress)

      traveled.push(position)
      return {
        traveled,
        remaining: [position, ...coordinates.slice(index + 1)],
        position,
        bearing: getBearing(start, end),
      }
    }

    distanceSoFar += segmentDistance
    traveled.push(end)
  }

  return {
    traveled: coordinates,
    remaining: [last],
    position: last,
    bearing: getBearing(coordinates[coordinates.length - 2], last),
  }
}

function getRouteDistance(coordinates: [number, number][]): number {
  return coordinates.reduce((distance, coordinate, index) => {
    if (index === 0) return distance
    return distance + getLatLngDistance(coordinates[index - 1], coordinate)
  }, 0)
}

function getLatLngDistance(start: [number, number], end: [number, number]): number {
  return L.latLng(start).distanceTo(L.latLng(end))
}

function interpolateLatLng(
  start: [number, number],
  end: [number, number],
  progress: number
): [number, number] {
  const amount = clamp(progress)
  return [
    interpolate(start[0], end[0], amount),
    interpolate(start[1], end[1], amount),
  ]
}

function getBearing(start: [number, number], end: [number, number]): number {
  const bearing = turf.bearing(
    turf.point([start[1], start[0]]),
    turf.point([end[1], end[0]])
  )
  return Number.isFinite(bearing) ? bearing : 0
}

function getRoutePathOptions(route: RouteSegment, routeColor: string): L.PathOptions {
  return {
    color: routeColor,
    weight: route.kind === 'GAP' ? 2 : route.quality === 'ROUGH' ? 2 : 3,
    opacity: getRouteFinalOpacity(route),
  }
}

function getRouteFinalOpacity(route: RouteSegment): number {
  return route.kind === 'GAP' || route.quality !== 'PREPPED' ? 0.75 : 0.9
}

function createArrowIcon(bearing: number): L.DivIcon {
  const rotation = bearing - 90

  return L.divIcon({
    className: 'travel-route-arrow',
    html: `
      <div style="
        width: 0;
        height: 0;
        border-top: 7px solid transparent;
        border-bottom: 7px solid transparent;
        border-left: 18px solid #2563eb;
        transform: rotate(${rotation}deg);
        transform-origin: 9px 7px;
        filter: drop-shadow(0 1px 2px rgba(15, 23, 42, 0.45));
      "></div>
    `,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  })
}

function interpolate(start: number, end: number, progress: number): number {
  return start + (end - start) * clamp(progress)
}

function clamp(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

function getRouteColor(route: RouteSegment): string {
  if (route.kind === 'GAP') return '#b93416'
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
    case 'ERRAND_RETURN':
      return 'Errand return'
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
