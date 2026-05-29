/**
 * Map Visualization Component
 * Interactive world map with derived route segments and animation
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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

const LEAFLET_MARKER_ICON_RETINA_URL = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png'
const LEAFLET_MARKER_ICON_URL = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png'
const LEAFLET_MARKER_SHADOW_URL = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png'

// Fix for default markers in react-leaflet
delete (L.Icon.Default.prototype as any)._getIconUrl
L.Icon.Default.mergeOptions({
  iconRetinaUrl: LEAFLET_MARKER_ICON_RETINA_URL,
  iconUrl: LEAFLET_MARKER_ICON_URL,
  shadowUrl: LEAFLET_MARKER_SHADOW_URL,
})

const visitedLocationIcon = L.icon({
  iconRetinaUrl: LEAFLET_MARKER_ICON_RETINA_URL,
  iconUrl: LEAFLET_MARKER_ICON_URL,
  shadowUrl: LEAFLET_MARKER_SHADOW_URL,
  iconSize: [16, 26],
  iconAnchor: [8, 26],
  popupAnchor: [1, -22],
  shadowSize: [26, 26],
  shadowAnchor: [8, 26],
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
  frameTimestamp: number
}

interface RouteCameraTiming {
  cameraDurationMs: number
  arrowDelayMs: number
}

const CAMERA_BASE_DURATION_MS = 900
const CAMERA_MAX_DURATION_MS = 1600
const ARROW_START_CAMERA_PROGRESS = 0.85
const ROUTE_TRAVEL_MS = 1800
const CAMERA_PADDING: [number, number] = [24, 24]
const CAMERA_MAX_ZOOM = 8
const CAMERA_MAX_ZOOM_IN_DELTA = 2.25
const CAMERA_CLOSE_PIXEL_THRESHOLD = 28
const CAMERA_CLOSE_ZOOM_THRESHOLD = 0.18
const POINTER_MAX_ROTATION_DEGREES_PER_SECOND = 360
const POINTER_ROUTE_START_SNAP_PROGRESS = 0.02
const POINTER_BEARING_WINDOW_ROUTE_FRACTION = 0.025
const POINTER_MIN_BEARING_WINDOW_METERS = 50
const POINTER_MAX_BEARING_WINDOW_METERS = 50000
const POINTER_MAX_FRAME_SECONDS = 0.12

const defaultCameraTiming: RouteCameraTiming = {
  cameraDurationMs: CAMERA_BASE_DURATION_MS,
  arrowDelayMs: CAMERA_BASE_DURATION_MS * ARROW_START_CAMERA_PROGRESS,
}

const idleAnimationState: RouteAnimationState = {
  isPlaying: false,
  routeIndex: 0,
  cameraProgress: 1,
  routeProgress: 0,
  frameTimestamp: 0,
}

export function MapVisualization({ selectedYear, entries }: MapVisualizationProps) {
  const [routes, setRoutes] = useState<RenderedRouteSegment[]>([])
  const [loading, setLoading] = useState(false)
  const [animation, setAnimation] = useState<RouteAnimationState>(idleAnimationState)
  const animationRef = useRef<number>()
  const animationRunIdRef = useRef(0)
  const animationRoutesRef = useRef<RenderedRouteSegment[]>([])
  const animationStateRef = useRef<RouteAnimationState>(idleAnimationState)
  const cameraTimingsRef = useRef<Record<string, RouteCameraTiming>>({})
  const animationRoutes = useMemo(() => getAnimationRoutes(routes), [routes])

  useEffect(() => {
    animationRoutesRef.current = animationRoutes
  }, [animationRoutes])

  useEffect(() => {
    animationStateRef.current = animation
  }, [animation])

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
          animationRunIdRef.current += 1
          if (animationRef.current) {
            cancelAnimationFrame(animationRef.current)
            animationRef.current = undefined
          }
          cameraTimingsRef.current = {}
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
      animationRunIdRef.current += 1
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current)
      }
    }
  }, [])

  const scheduleRouteFrame = useCallback((routeIndex: number, routeStartedAt: number, runId: number) => {
    animationRef.current = requestAnimationFrame((timestamp) => {
      if (runId !== animationRunIdRef.current) return

      const animationRoutes = animationRoutesRef.current
      const routeCount = animationRoutes.length
      const route = animationRoutes[routeIndex]

      if (!route || routeCount === 0) {
        setAnimation(idleAnimationState)
        return
      }

      const elapsed = timestamp - routeStartedAt
      const routeKey = getAnimationRouteKey(routeIndex, route)
      const cameraTiming = cameraTimingsRef.current[routeKey] ?? defaultCameraTiming
      const routeTotalMs = cameraTiming.arrowDelayMs + ROUTE_TRAVEL_MS
      const cameraProgress = cameraTiming.cameraDurationMs === 0
        ? 1
        : clamp(elapsed / cameraTiming.cameraDurationMs)
      const routeProgress = clamp(
        (elapsed - cameraTiming.arrowDelayMs) / ROUTE_TRAVEL_MS
      )

      setAnimation({
        isPlaying: true,
        routeIndex,
        cameraProgress,
        routeProgress,
        frameTimestamp: timestamp,
      })

      if (elapsed < routeTotalMs) {
        scheduleRouteFrame(routeIndex, routeStartedAt, runId)
        return
      }

      if (routeIndex < routeCount - 1) {
        scheduleRouteFrame(routeIndex + 1, timestamp, runId)
        return
      }

      animationRef.current = undefined
      setAnimation({
        isPlaying: false,
        routeIndex,
        cameraProgress: 1,
        routeProgress: 1,
        frameTimestamp: timestamp,
      })
    })
  }, [])

  const playRouteFromStart = useCallback((routeIndex: number, options?: { resetCameraTimings?: boolean }) => {
    const animationRoutes = animationRoutesRef.current
    if (animationRoutes.length === 0) return

    if (options?.resetCameraTimings) {
      cameraTimingsRef.current = {}
    }

    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current)
      animationRef.current = undefined
    }

    const targetRouteIndex = clampRouteIndex(routeIndex, animationRoutes.length)
    const targetRoute = animationRoutes[targetRouteIndex]
    delete cameraTimingsRef.current[getAnimationRouteKey(targetRouteIndex, targetRoute)]

    const startedAt = performance.now()
    const runId = animationRunIdRef.current + 1
    animationRunIdRef.current = runId
    setAnimation({
      isPlaying: true,
      routeIndex: targetRouteIndex,
      cameraProgress: 0,
      routeProgress: 0,
      frameTimestamp: startedAt,
    })
    scheduleRouteFrame(targetRouteIndex, startedAt, runId)
  }, [scheduleRouteFrame])

  const startAnimation = useCallback(() => {
    playRouteFromStart(0, { resetCameraTimings: true })
  }, [playRouteFromStart])

  const stopAnimation = useCallback(() => {
    animationRunIdRef.current += 1
    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current)
      animationRef.current = undefined
    }
    setAnimation(prev => ({
      ...prev,
      isPlaying: false,
    }))
  }, [])

  const skipToRoute = useCallback((routeIndex: number) => {
    if (!animationStateRef.current.isPlaying) return
    if (routeIndex < 0 || routeIndex >= animationRoutesRef.current.length) return
    playRouteFromStart(routeIndex)
  }, [playRouteFromStart])

  const skipRoute = useCallback((direction: -1 | 1) => {
    const currentAnimation = animationStateRef.current
    if (!currentAnimation.isPlaying) return
    skipToRoute(currentAnimation.routeIndex + direction)
  }, [skipToRoute])

  const handleCameraTimingChange = useCallback((routeKey: string, cameraTiming: RouteCameraTiming) => {
    cameraTimingsRef.current[routeKey] = cameraTiming
  }, [])

  useEffect(() => {
    if (!animation.isPlaying) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isKeyboardControlTarget(event.target)) return

      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        skipRoute(-1)
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        skipRoute(1)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [animation.isPlaying, skipRoute])

  const displayRoutes = animation.isPlaying ? animationRoutes.slice(0, animation.routeIndex + 1) : routes
  const canSkipBackward = animation.isPlaying && animation.routeIndex > 0
  const canSkipForward = animation.isPlaying && animation.routeIndex < animationRoutes.length - 1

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
          <div className="flex w-full gap-2 sm:w-auto">
            <Button
              onClick={() => skipRoute(-1)}
              disabled={!canSkipBackward}
              variant="secondary"
              size="lg"
              className="min-h-12 min-w-14 flex-1 px-4 text-xl leading-none sm:flex-none"
              aria-label="Previous route"
              title="Previous route"
            >
              ←
            </Button>
            {!animation.isPlaying ? (
              <Button
                onClick={startAnimation}
                disabled={animationRoutes.length === 0}
                size="lg"
                className="min-h-12 flex-[2] sm:flex-none"
              >
                Play
              </Button>
            ) : (
              <Button
                onClick={stopAnimation}
                variant="secondary"
                size="lg"
                className="min-h-12 flex-[2] sm:flex-none"
              >
                Pause
              </Button>
            )}
            <Button
              onClick={() => skipRoute(1)}
              disabled={!canSkipForward}
              variant="secondary"
              size="lg"
              className="min-h-12 min-w-14 flex-1 px-4 text-xl leading-none sm:flex-none"
              aria-label="Next route"
              title="Next route"
            >
              →
            </Button>
          </div>
        </div>
      </Card>

      <Card className="p-0 overflow-hidden">
        <div className="h-96 w-full">
          <MapContainer
            center={[20, 0] as [number, number]}
            zoom={2}
            zoomSnap={0.25}
            zoomDelta={0.25}
            fadeAnimation
            style={{ height: '100%', width: '100%', position: 'relative', zIndex: 0 }}
            className="rounded-lg relative z-0"
          >
            <TileLayer
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              updateWhenZooming
              updateWhenIdle={false}
              keepBuffer={5}
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            />

            <MapCameraController
              routes={routes}
              displayRoutes={displayRoutes}
              animation={animation}
              onCameraTimingChange={handleCameraTimingChange}
            />

            {displayRoutes.map((route, index) => (
              <RouteLayer
                key={route.id}
                route={route}
                mode={animation.isPlaying && index === animation.routeIndex ? 'active' : 'complete'}
                progress={animation.isPlaying && index === animation.routeIndex ? animation.routeProgress : 1}
                frameTimestamp={animation.frameTimestamp}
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
  onCameraTimingChange: (routeKey: string, cameraTiming: RouteCameraTiming) => void
}

interface CameraView {
  center: L.LatLng
  zoom: number
}

function MapCameraController({
  routes,
  displayRoutes,
  animation,
  onCameraTimingChange,
}: MapCameraControllerProps) {
  const map = useMap()
  const transitionKeyRef = useRef('')
  const clearTileRefreshRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    return () => {
      clearTileRefreshRef.current?.()
      clearTileRefreshRef.current = null
    }
  }, [])

  useEffect(() => {
    if (animation.isPlaying) return

    clearTileRefreshRef.current?.()
    clearTileRefreshRef.current = null
    map.stop()
    transitionKeyRef.current = ''

    const bounds = getBoundsForRoutes(routes)
    if (!bounds) return

    map.fitBounds(bounds, { padding: CAMERA_PADDING, animate: false })
  }, [animation.isPlaying, map, routes])

  useEffect(() => {
    if (!animation.isPlaying) return

    const route = displayRoutes[displayRoutes.length - 1]
    const targetBounds = route ? getBoundsForRoute(route) : null
    if (!targetBounds) return

    const transitionKey = getAnimationRouteKey(animation.routeIndex, route)
    if (transitionKeyRef.current !== transitionKey) {
      transitionKeyRef.current = transitionKey
      const startCamera = getCurrentCamera(map)
      const targetCamera = getCameraForBounds(map, targetBounds, startCamera)
      const shouldSkipCamera = isCameraVisuallyClose(map, startCamera, targetCamera)
      const cameraDurationMs = shouldSkipCamera
        ? 0
        : getCameraDurationMs(map, startCamera, targetCamera)
      const cameraTiming = {
        cameraDurationMs,
        arrowDelayMs: cameraDurationMs * ARROW_START_CAMERA_PROGRESS,
      }

      onCameraTimingChange(transitionKey, cameraTiming)
      clearTileRefreshRef.current?.()
      clearTileRefreshRef.current = null
      map.stop()

      if (!shouldSkipCamera) {
        clearTileRefreshRef.current = scheduleTileUpdateNudge(map, cameraDurationMs)
        map.setView(targetCamera.center, targetCamera.zoom, {
          animate: true,
          duration: cameraDurationMs / 1000,
          easeLinearity: 0.25,
        })
      } else {
        clearTileRefreshRef.current = null
      }
    }
  }, [animation, displayRoutes, map, onCameraTimingChange])

  return null
}

interface RouteLayerProps {
  route: RenderedRouteSegment
  mode: 'complete' | 'active'
  progress: number
  frameTimestamp: number
}

function RouteLayer({ route, mode, progress, frameTimestamp }: RouteLayerProps) {
  const coordinates = getLatLngCoordinates(route.geometry)
  const routeProgress = coordinates.length > 0 ? getRouteProgress(coordinates, progress) : null
  const isActive = mode === 'active'
  const visualBearing = useSmoothedBearing(
    route.id,
    routeProgress?.bearing ?? 0,
    progress,
    isActive,
    frameTimestamp
  )

  if (coordinates.length === 0 || !routeProgress) return null

  const origin = coordinates[0]
  const destination = coordinates[coordinates.length - 1]
  const routeColor = getRouteColor(route)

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
              icon={createArrowIcon(visualBearing)}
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

      <Marker position={origin} icon={visitedLocationIcon}>
        <Popup>
          <div className="text-sm">
            <strong>{route.fromLabel}</strong><br />
            Start of {route.toLabel} segment<br />
            {origin[0].toFixed(4)}, {origin[1].toFixed(4)}
          </div>
        </Popup>
      </Marker>

      <Marker position={destination} icon={visitedLocationIcon}>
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

function useSmoothedBearing(
  routeId: string,
  targetBearing: number,
  progress: number,
  isActive: boolean,
  frameTimestamp: number
): number {
  const smoothedBearingRef = useRef<{
    routeId: string
    bearing: number
    timestamp: number
  } | null>(null)
  const normalizedTarget = normalizeBearing(targetBearing)

  if (!isActive) {
    return normalizedTarget
  }

  const timestamp = frameTimestamp > 0 ? frameTimestamp : performance.now()
  const previous = smoothedBearingRef.current
  if (
    !previous ||
    previous.routeId !== routeId ||
    progress <= POINTER_ROUTE_START_SNAP_PROGRESS ||
    timestamp <= previous.timestamp
  ) {
    smoothedBearingRef.current = {
      routeId,
      bearing: normalizedTarget,
      timestamp,
    }
    return normalizedTarget
  }

  const elapsedSeconds = Math.min(
    POINTER_MAX_FRAME_SECONDS,
    Math.max(0, (timestamp - previous.timestamp) / 1000)
  )
  const maxRotation = POINTER_MAX_ROTATION_DEGREES_PER_SECOND * elapsedSeconds
  const nextBearing = rotateBearingToward(previous.bearing, normalizedTarget, maxRotation)

  smoothedBearingRef.current = {
    routeId,
    bearing: nextBearing,
    timestamp,
  }
  return nextBearing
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

function getAnimationRouteKey(routeIndex: number, route?: RenderedRouteSegment): string {
  return `${routeIndex}:${route?.id ?? 'missing-route'}`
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

function getCurrentCamera(map: L.Map): CameraView {
  return {
    center: map.getCenter(),
    zoom: map.getZoom(),
  }
}

function getCameraForBounds(map: L.Map, bounds: L.LatLngBounds, startCamera: CameraView): CameraView {
  const padding = L.point(CAMERA_PADDING[0], CAMERA_PADDING[1])
  const mapMinZoom = map.getMinZoom()
  const mapMaxZoom = map.getMaxZoom()
  const minZoom = Number.isFinite(mapMinZoom) ? mapMinZoom : 0
  const maxZoom = Number.isFinite(mapMaxZoom)
    ? Math.min(mapMaxZoom, CAMERA_MAX_ZOOM)
    : CAMERA_MAX_ZOOM
  const boundsZoom = map.getBoundsZoom(bounds, false, padding)
  const cappedZoom = boundsZoom > startCamera.zoom
    ? Math.min(boundsZoom, startCamera.zoom + CAMERA_MAX_ZOOM_IN_DELTA)
    : boundsZoom

  return {
    center: bounds.getCenter(),
    zoom: Math.max(minZoom, Math.min(maxZoom, cappedZoom)),
  }
}

function isCameraVisuallyClose(map: L.Map, startCamera: CameraView, targetCamera: CameraView): boolean {
  const referenceZoom = Math.max(startCamera.zoom, targetCamera.zoom)
  const startPoint = map.project(startCamera.center, referenceZoom)
  const targetPoint = map.project(targetCamera.center, referenceZoom)

  return (
    startPoint.distanceTo(targetPoint) <= CAMERA_CLOSE_PIXEL_THRESHOLD &&
    Math.abs(startCamera.zoom - targetCamera.zoom) <= CAMERA_CLOSE_ZOOM_THRESHOLD
  )
}

function getCameraDurationMs(map: L.Map, startCamera: CameraView, targetCamera: CameraView): number {
  const referenceZoom = Math.min(startCamera.zoom, targetCamera.zoom)
  const startPoint = map.project(startCamera.center, referenceZoom)
  const targetPoint = map.project(targetCamera.center, referenceZoom)
  const distanceFactor = clamp(startPoint.distanceTo(targetPoint) / 1200)
  const zoomFactor = clamp(Math.abs(startCamera.zoom - targetCamera.zoom) / 3.5)
  const movementFactor = Math.max(distanceFactor, zoomFactor)

  return Math.round(interpolate(CAMERA_BASE_DURATION_MS, CAMERA_MAX_DURATION_MS, movementFactor))
}

function scheduleTileUpdateNudge(map: L.Map, cameraDurationMs: number): () => void {
  let settled = false
  let deferId: number | undefined
  let fallbackId: number | undefined
  const earliestRefreshAt = performance.now() + Math.max(0, cameraDurationMs - 50)

  const clearListeners = () => {
    map.off('moveend', updateTiles)
    map.off('zoomend', updateTiles)
    if (deferId !== undefined) {
      window.clearTimeout(deferId)
    }
    if (fallbackId !== undefined) {
      window.clearTimeout(fallbackId)
    }
  }

  const updateTiles = () => {
    if (settled) return
    const waitMs = earliestRefreshAt - performance.now()
    if (waitMs > 0) {
      if (deferId !== undefined) {
        window.clearTimeout(deferId)
      }
      deferId = window.setTimeout(updateTiles, waitMs)
      return
    }

    settled = true
    clearListeners()
    map.fire('moveend')
  }

  map.once('moveend', updateTiles)
  map.once('zoomend', updateTiles)
  fallbackId = window.setTimeout(updateTiles, cameraDurationMs + 350)

  return clearListeners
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

  if (coordinates.length <= 1) {
    return {
      traveled: [first],
      remaining: coordinates,
      position: first,
      bearing: 0,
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

  if (amount <= 0) {
    const fallbackBearing = getBearing(first, coordinates[1])
    return {
      traveled: [first],
      remaining: coordinates,
      position: first,
      bearing: getWindowedRouteBearing(coordinates, totalDistance, 0, fallbackBearing),
    }
  }

  if (amount >= 1) {
    const fallbackBearing = getBearing(coordinates[coordinates.length - 2], last)
    return {
      traveled: coordinates,
      remaining: [last],
      position: last,
      bearing: getWindowedRouteBearing(coordinates, totalDistance, totalDistance, fallbackBearing),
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
        bearing: getWindowedRouteBearing(
          coordinates,
          totalDistance,
          targetDistance,
          getBearing(start, end)
        ),
      }
    }

    distanceSoFar += segmentDistance
    traveled.push(end)
  }

  return {
    traveled: coordinates,
    remaining: [last],
    position: last,
    bearing: getWindowedRouteBearing(
      coordinates,
      totalDistance,
      totalDistance,
      getBearing(coordinates[coordinates.length - 2], last)
    ),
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

function getWindowedRouteBearing(
  coordinates: [number, number][],
  totalDistance: number,
  targetDistance: number,
  fallbackBearing: number
): number {
  const windowDistance = getBearingWindowDistance(totalDistance)
  const halfWindow = windowDistance / 2
  let startDistance = Math.max(0, targetDistance - halfWindow)
  let endDistance = Math.min(totalDistance, targetDistance + halfWindow)

  if (endDistance - startDistance < POINTER_MIN_BEARING_WINDOW_METERS) {
    if (startDistance === 0) {
      endDistance = Math.min(totalDistance, startDistance + POINTER_MIN_BEARING_WINDOW_METERS)
    } else if (endDistance === totalDistance) {
      startDistance = Math.max(0, endDistance - POINTER_MIN_BEARING_WINDOW_METERS)
    }
  }

  if (endDistance <= startDistance) {
    return fallbackBearing
  }

  const start = getRoutePositionAtDistance(coordinates, startDistance)
  const end = getRoutePositionAtDistance(coordinates, endDistance)
  if (getLatLngDistance(start, end) < 1) {
    return fallbackBearing
  }

  return getBearing(start, end)
}

function getBearingWindowDistance(totalDistance: number): number {
  return Math.min(
    POINTER_MAX_BEARING_WINDOW_METERS,
    Math.max(POINTER_MIN_BEARING_WINDOW_METERS, totalDistance * POINTER_BEARING_WINDOW_ROUTE_FRACTION)
  )
}

function getRoutePositionAtDistance(
  coordinates: [number, number][],
  targetDistance: number
): [number, number] {
  if (targetDistance <= 0) return coordinates[0]

  let distanceSoFar = 0
  for (let index = 0; index < coordinates.length - 1; index += 1) {
    const start = coordinates[index]
    const end = coordinates[index + 1]
    const segmentDistance = getLatLngDistance(start, end)

    if (distanceSoFar + segmentDistance >= targetDistance) {
      const segmentProgress = segmentDistance === 0
        ? 0
        : (targetDistance - distanceSoFar) / segmentDistance
      return interpolateLatLng(start, end, segmentProgress)
    }

    distanceSoFar += segmentDistance
  }

  return coordinates[coordinates.length - 1]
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

function rotateBearingToward(start: number, target: number, maxDelta: number): number {
  const delta = getShortestBearingDelta(start, target)
  if (Math.abs(delta) <= maxDelta) {
    return normalizeBearing(target)
  }

  return normalizeBearing(start + Math.sign(delta) * maxDelta)
}

function getShortestBearingDelta(start: number, target: number): number {
  return ((normalizeBearing(target) - normalizeBearing(start) + 540) % 360) - 180
}

function normalizeBearing(bearing: number): number {
  if (!Number.isFinite(bearing)) return 0
  return ((bearing % 360) + 360) % 360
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

function clampRouteIndex(routeIndex: number, routeCount: number): number {
  if (routeCount <= 0) return 0
  if (!Number.isFinite(routeIndex)) return 0
  return Math.min(routeCount - 1, Math.max(0, Math.floor(routeIndex)))
}

function clamp(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

function isKeyboardControlTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true

  return ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName)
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
