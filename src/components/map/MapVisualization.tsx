/**
 * Map Visualization Component
 * Interactive world map with derived route segments and animation
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from 'react-leaflet'
import { Card, Button } from '../ui'
import { RouteSegment, TravelEntry } from '../../types/travel'
import {
  deleteOrphanMappingMetadata,
  getAllMappingMetadata,
  getYearMetadata,
} from '../../db/schema'
import { buildRouteSegments } from '../../utils/routeSegments'
import { findCrossingFraction, splitJourneyRoute } from '../../utils/journeySplit'
import { loadRegionIndexFor, RegionIndex, regionKeyForLocation } from '../../utils/regions'
import { buildTimeline, formatClock, formatStayDuration, getDisplayTimeZone, TimelineRoute } from '../../utils/timeline'
import { formatTimestampForDisplay } from '../../utils/timeCalc'
import { buildRoutePath, distanceMeters, positionAtProgress, RoutePath, traveledCoords } from '../../utils/routePath'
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
  path: RoutePath // Measured once at load; all per-frame work uses this
  routerSeconds?: number // Router's travel-time estimate for this route
  crossingFraction?: number // Where along the route the logged border crossing is (drives)
}

interface RouteAnimationState {
  isPlaying: boolean
  routeIndex: number
  cameraProgress: number
  stayProgress: number // Through the pause for the stay before this route (clock fast-forwards)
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
/** Fallback when a route has no timeline entry (shouldn't happen) */
const ROUTE_TRAVEL_MS = 1800
const PLAYBACK_SPEEDS = [1, 2, 4] as const
type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number]
const CAMERA_PADDING: [number, number] = [24, 24]
/** Extra room at the top while playing, so routes aren't framed under the clock panel. */
const CAMERA_CLOCK_PANEL_PADDING_PX = 96
/** ~6 km across on a phone: close enough for errands, with neighborhood context. */
const CAMERA_MAX_ZOOM = 13
/** Bigger zoom changes than this use flyTo (setView would jump without animating). */
const CAMERA_FLY_ZOOM_DELTA = 1.5
const CAMERA_CLOSE_PIXEL_THRESHOLD = 28
const CAMERA_CLOSE_ZOOM_THRESHOLD = 0.18
const POINTER_MAX_ROTATION_DEGREES_PER_SECOND = 360
const POINTER_ROUTE_START_SNAP_PROGRESS = 0.02
const POINTER_MAX_FRAME_SECONDS = 0.12

const defaultCameraTiming: RouteCameraTiming = {
  cameraDurationMs: CAMERA_BASE_DURATION_MS,
  arrowDelayMs: CAMERA_BASE_DURATION_MS * ARROW_START_CAMERA_PROGRESS,
}

const idleAnimationState: RouteAnimationState = {
  isPlaying: false,
  routeIndex: 0,
  cameraProgress: 1,
  stayProgress: 1,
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
  // Road trips are split into real per-state legs, so every route animates.
  const animationRoutes = routes
  const routeTimings = useMemo(() => getRouteTimings(routes), [routes])
  const timeline = useMemo(() => buildTimeline(routes.map(route => ({
    id: route.id,
    kind: route.kind,
    travelMethod: route.travelMethod,
    connector: route.connector,
    journey: route.journey,
    loggedAt: new Date(route.toEntry.timestamp).getTime(),
    lengthMeters: route.path.length,
    routerSeconds: route.routerSeconds,
    crossingFraction: route.crossingFraction,
  }))), [routes])
  const timelineRef = useRef<TimelineRoute[]>([])
  timelineRef.current = timeline
  const [speed, setSpeed] = useState<PlaybackSpeed>(1)
  const speedRef = useRef<PlaybackSpeed>(1)
  speedRef.current = speed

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

        const journeyGeometries = generateJourneyGeometries(segments)
        const renderedRoutes = await Promise.all(
          segments.map(async (segment): Promise<RenderedRouteSegment> => {
            const journeyGeometry = segment.journey ? (await journeyGeometries).get(segment.id) : undefined
            if (journeyGeometry) {
              return {
                ...segment,
                geometry: journeyGeometry.geometry,
                path: buildRoutePath(journeyGeometry.geometry),
                routerSeconds: journeyGeometry.routerSeconds,
                warnings: [...segment.warnings, ...journeyGeometry.warnings],
              }
            }
            const generated = await generateRouteGeometry(segment)
            return {
              ...segment,
              geometry: generated?.geometry,
              path: buildRoutePath(generated?.geometry),
              routerSeconds: generated?.routerSeconds,
            }
          })
        )

        const usableRoutes = renderedRoutes.filter(route => route.geometry && route.path.coords.length > 0)
        await addCrossingFractions(usableRoutes)

        if (!cancelled) {
          setRoutes(usableRoutes)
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
      // The stay before this route plays as a pause; the camera moves during it.
      const timing = timelineRef.current[routeIndex]
      const playbackSpeed = speedRef.current
      const travelMs = (timing?.travelMs ?? ROUTE_TRAVEL_MS) / playbackSpeed
      const pauseMs = (timing?.pauseMs ?? 0) / playbackSpeed
      const preRollMs = Math.max(pauseMs, cameraTiming.arrowDelayMs)
      const routeTotalMs = preRollMs + travelMs
      const cameraProgress = cameraTiming.cameraDurationMs === 0
        ? 1
        : clamp(elapsed / cameraTiming.cameraDurationMs)
      const stayProgress = preRollMs === 0 ? 1 : clamp(elapsed / preRollMs)
      const routeProgress = clamp((elapsed - preRollMs) / travelMs)

      setAnimation({
        isPlaying: true,
        routeIndex,
        cameraProgress,
        stayProgress,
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
        stayProgress: 1,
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
      stayProgress: 0,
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
                  ? `${animation.routeProgress > 0 ? 'Traveling' : 'Between trips'} · route ${animation.routeIndex + 1} of ${animationRoutes.length}`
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
        <div className="mt-3 flex items-center gap-2 text-sm text-gray-600">
          <span>Speed</span>
          {PLAYBACK_SPEEDS.map(option => (
            <button
              key={option}
              type="button"
              onClick={() => setSpeed(option)}
              aria-pressed={speed === option}
              className={`rounded-md px-3 py-1 font-medium ${
                speed === option ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {option}×
            </button>
          ))}
          <span className="ml-auto text-xs text-gray-500">
            {formatPlaybackLength(timeline, speed)}
          </span>
        </div>
      </Card>

      <Card className="p-0 overflow-hidden">
        <div className="relative h-96 w-full">
          {animation.isPlaying && animationRoutes[animation.routeIndex] && timeline[animation.routeIndex] && (
            <TimelineClock
              routes={animationRoutes}
              timeline={timeline}
              index={animation.routeIndex}
              stayProgress={animation.stayProgress}
              routeProgress={animation.routeProgress}
            />
          )}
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
              cameraBounds={routeTimings.cameraBounds}
              animation={animation}
              onCameraTimingChange={handleCameraTimingChange}
            />

            {displayRoutes.map((route, index) => {
              const isActive = animation.isPlaying && index === animation.routeIndex
              // Finished routes get constant props, so memo skips them every frame.
              return (
                <RouteLayer
                  key={route.id}
                  route={route}
                  mode={isActive ? 'active' : 'complete'}
                  progress={isActive ? animation.routeProgress : 1}
                  frameTimestamp={isActive ? animation.frameTimestamp : 0}
                />
              )
            })}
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

async function generateRouteGeometry(segment: RouteSegment): Promise<{ geometry: any; routerSeconds?: number } | null> {
  const { coords } = segment

  try {
    if (segment.geometryMode === 'GREAT_CIRCLE') {
      const origin = turf.point([coords.origin[1], coords.origin[0]])
      const destination = turf.point([coords.destination[1], coords.destination[0]])
      return { geometry: turf.greatCircle(origin, destination, { npoints: 100 }).geometry }
    }

    if (segment.geometryMode === 'DRIVING') {
      const route = await fetchDrivingRoute([coords.origin, coords.destination])
      if (route) return { geometry: route.geometry, routerSeconds: route.durationSeconds }
    }

    return {
      geometry: turf.lineString([
        [coords.origin[1], coords.origin[0]],
        [coords.destination[1], coords.destination[0]],
      ]).geometry,
    }
  } catch (error) {
    console.error('Failed to generate route geometry:', error)
    return null
  }
}

type LatLng = [number, number]

interface DrivingRoute {
  geometry: { type: 'LineString'; coordinates: [number, number][] } // GeoJSON [lng, lat]
  durationSeconds?: number
}

/** Road route through the given [lat, lng] waypoints via OSRM, or undefined on failure. */
async function fetchDrivingRoute(waypoints: LatLng[]): Promise<DrivingRoute | undefined> {
  const path = waypoints.map(([lat, lng]) => `${lng},${lat}`).join(';')
  try {
    const response = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${path}?overview=full&geometries=geojson`
    )
    if (!response.ok) return undefined
    const data = await response.json()
    const route = data.routes?.[0]
    if (!route?.geometry) return undefined
    return { geometry: route.geometry, durationSeconds: route.duration }
  } catch (error) {
    console.warn('OSRM routing failed, falling back to straight line:', error)
    return undefined
  }
}

/**
 * Routes each multi-state road trip once and splits the route where it crosses
 * each logged state line, so every leg ends at its real border crossing.
 * Returns geometry per leg segment id; legs missing from the result fall back
 * to per-segment routing.
 */
async function generateJourneyGeometries(
  segments: RouteSegment[]
): Promise<Map<string, { geometry: DrivingRoute['geometry']; warnings: string[]; routerSeconds?: number }>> {
  const result = new Map<string, { geometry: DrivingRoute['geometry']; warnings: string[]; routerSeconds?: number }>()
  const trips = new Map<string, RouteSegment[]>()
  for (const segment of segments) {
    if (!segment.journey) continue
    trips.set(segment.journey.id, [...(trips.get(segment.journey.id) || []), segment])
  }
  if (trips.size === 0) return result

  // US-only trips need just the state outlines; any trip touching another
  // country loads the world outlines too.
  let regions: RegionIndex
  try {
    regions = await loadRegionIndexFor(Array.from(trips.values()).flat().flatMap(routePlaces))
  } catch (error) {
    console.error('Could not load state borders; road trips will not be split:', error)
    return result
  }

  await Promise.all(Array.from(trips.values()).map(async legs => {
    const journey = legs[0].journey!
    if (legs.length !== journey.legCount) return
    legs.sort((a, b) => a.journey!.legIndex - b.journey!.legIndex)

    // Route through pinned stops, but only ones inside the state they were pinned for.
    const stops: LatLng[] = []
    const stopWarnings = new Map<string, string>()
    for (const leg of legs) {
      const stop = leg.journey!.stop
      if (!stop) continue
      const expected = regionKeyForLocation(leg.toLocation)
      if (!expected || !regions.hasRegion(expected) || regions.regionAt(stop) === expected) {
        stops.push(stop)
      } else {
        stopWarnings.set(leg.id, `The stop pinned for ${leg.toLabel} is not in ${leg.toLabel}, so the trip is not routed through it.`)
      }
    }

    const waypoints = [journey.origin, ...stops, journey.destination]
    const route = await fetchDrivingRoute(waypoints)
    const line: LatLng[] = route
      ? route.geometry.coordinates.map(([lng, lat]) => [lat, lng])
      : waypoints
    const split = splitJourneyRoute(
      line,
      legs.map(leg => ({ toLocation: leg.toLocation, arrivedAt: leg.toEntry.timestamp })),
      regions,
      route?.durationSeconds
    )

    // The router's travel time for the whole trip, shared among legs by length.
    const legLengths = split.legLines.map(line => line.reduce(
      (total, point, index) => (index ? total + distanceMeters(line[index - 1], point) : 0), 0))
    const tripLength = legLengths.reduce((total, length) => total + length, 0)
    legs.forEach((leg, index) => {
      result.set(leg.id, {
        routerSeconds: route?.durationSeconds && tripLength > 0
          ? route.durationSeconds * (legLengths[index] / tripLength)
          : undefined,
        geometry: {
          type: 'LineString',
          coordinates: split.legLines[index].map(([lat, lng]) => [lng, lat]),
        },
        warnings: [
          ...split.legWarnings[index],
          ...(stopWarnings.has(leg.id) ? [stopWarnings.get(leg.id)!] : []),
          ...(route ? [] : ['Road routing is unavailable, so this road trip is drawn as a straight line.']),
        ],
      })
    })
  }))

  return result
}

/** Real places a route touches (not the "Starting location" placeholder for the year start). */
function routePlaces(route: RouteSegment) {
  return route.startsFromYearStart ? [route.toLocation] : [route.fromLocation, route.toLocation]
}

/**
 * For drives not split as road trips (and a road trip's last leg), the logged
 * timestamp is the moment the border was crossed, somewhere along the route.
 * Find where, so the timeline can place departure and arrival around it.
 */
async function addCrossingFractions(routes: RenderedRouteSegment[]): Promise<void> {
  const needsCrossing = routes.filter(route => (
    route.kind === 'TRAVEL' &&
    route.travelMethod !== 'FLIGHT' &&
    (!route.journey || route.journey.legIndex === route.journey.legCount - 1)
  ))
  if (needsCrossing.length === 0) return

  try {
    const regions = await loadRegionIndexFor(needsCrossing.flatMap(routePlaces))
    for (const route of needsCrossing) {
      route.crossingFraction = findCrossingFraction(route.path.coords, route.toLocation, regions)
    }
  } catch (error) {
    console.warn('Could not load border outlines for timing; assuming mid-route crossings:', error)
  }
}

interface MapCameraControllerProps {
  cameraBounds: Map<string, L.LatLngBounds>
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
  cameraBounds,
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
    const targetBounds = route ? cameraBounds.get(route.id) ?? getBoundsForRoute(route) : null
    if (!targetBounds) return

    const transitionKey = getAnimationRouteKey(animation.routeIndex, route)
    if (transitionKeyRef.current !== transitionKey) {
      transitionKeyRef.current = transitionKey
      const startCamera = getCurrentCamera(map)
      const targetCamera = getCameraForBounds(map, targetBounds)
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
        if (Math.abs(targetCamera.zoom - startCamera.zoom) > CAMERA_FLY_ZOOM_DELTA) {
          // Large zoom changes (e.g. a flight, then a short errand): fly so it stays animated.
          map.flyTo(targetCamera.center, targetCamera.zoom, {
            duration: cameraDurationMs / 1000,
            easeLinearity: 0.25,
          })
        } else {
          map.setView(targetCamera.center, targetCamera.zoom, {
            animate: true,
            duration: cameraDurationMs / 1000,
            easeLinearity: 0.25,
          })
        }
      } else {
        clearTileRefreshRef.current = null
      }
    }
  }, [animation, displayRoutes, cameraBounds, map, onCameraTimingChange])

  return null
}

interface RouteLayerProps {
  route: RenderedRouteSegment
  mode: 'complete' | 'active'
  progress: number
  frameTimestamp: number
}

const RouteLayer = memo(function RouteLayer({ route, mode, progress, frameTimestamp }: RouteLayerProps) {
  const { path } = route
  const isActive = mode === 'active'
  const arrow = isActive ? positionAtProgress(path, progress) : null
  const visualBearing = useSmoothedBearing(
    route.id,
    arrow?.bearing ?? 0,
    progress,
    isActive,
    frameTimestamp
  )

  if (path.coords.length === 0) return null

  const coordinates = path.coords
  const origin = coordinates[0]
  const destination = coordinates[coordinates.length - 1]
  const routeColor = getRouteColor(route)

  return (
    <>
      {isActive && arrow ? (
        <>
          {/* Whole route faint underneath (stable positions), traveled part on top */}
          <Polyline
            positions={coordinates}
            pathOptions={{
              ...getRoutePathOptions(route, routeColor),
              opacity: 0.25,
            }}
          />

          {progress > 0 && (
            <Polyline
              positions={progress >= 1 ? coordinates : traveledCoords(path, arrow)}
              pathOptions={{
                ...getRoutePathOptions(route, routeColor),
                opacity: getRouteFinalOpacity(route),
              }}
            />
          )}

          {progress > 0 && progress < 1 && (
            <Marker
              position={arrow.position}
              icon={getArrowIcon(visualBearing)}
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
            {route.journey && route.journey.legIndex < route.journey.legCount - 1
              ? <>Crossed into {route.toLabel} · {formatTimestampForDisplay(route.toEntry.timestamp)}</>
              : <>{formatQuality(route.quality)} {formatTravelMethod(route.travelMethod).toLowerCase()} route</>}<br />
            {destination[0].toFixed(4)}, {destination[1].toFixed(4)}
          </div>
        </Popup>
      </Marker>
    </>
  )
})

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

function getAnimationRouteKey(routeIndex: number, route?: RenderedRouteSegment): string {
  return `${routeIndex}:${route?.id ?? 'missing-route'}`
}

function getBoundsForRoutes(routes: RenderedRouteSegment[]): L.LatLngBounds | null {
  return getBoundsForCoordinates(routes.flatMap(route => route.path.coords))
}

function getBoundsForRoute(route: RenderedRouteSegment): L.LatLngBounds | null {
  return getBoundsForCoordinates(route.path.coords)
}

/**
 * What the camera frames for each route. A road trip's legs share one shot
 * (the whole trip), so the arrow drives through state lines without the
 * camera stopping to re-frame.
 */
function getRouteTimings(routes: RenderedRouteSegment[]): {
  cameraBounds: Map<string, L.LatLngBounds>
} {
  const cameraBounds = new Map<string, L.LatLngBounds>()
  const trips = new Map<string, RenderedRouteSegment[]>()
  for (const route of routes) {
    if (route.journey) trips.set(route.journey.id, [...(trips.get(route.journey.id) || []), route])
  }
  for (const legs of trips.values()) {
    const bounds = getBoundsForCoordinates(legs.flatMap(leg => leg.path.coords))
    if (bounds) for (const leg of legs) cameraBounds.set(leg.id, bounds)
  }
  return { cameraBounds }
}

function formatPlaybackLength(timeline: TimelineRoute[], speed: number): string {
  const totalMs = timeline.reduce((total, route) => total + route.pauseMs + route.travelMs, 0) / speed
  if (totalMs === 0) return ''
  const minutes = Math.floor(totalMs / 60000)
  const seconds = Math.round((totalMs % 60000) / 1000)
  return `≈ ${minutes ? `${minutes} min ` : ''}${seconds} s for the year`
}

interface TimelineClockProps {
  routes: RenderedRouteSegment[]
  timeline: TimelineRoute[]
  index: number
  stayProgress: number
  routeProgress: number
}

/**
 * Date and local time of the animation. During the pause before a route the
 * clock fast-forwards through the stay; during travel it runs from departure
 * to arrival, switching time zone where the logged border crossing is.
 * Moves between homebases have no known time, so they show the stay's dates.
 */
function TimelineClock({ routes, timeline, index, stayProgress, routeProgress }: TimelineClockProps) {
  const route = routes[index]
  const timing = timeline[index]
  const previousRoute = index > 0 ? routes[index - 1] : undefined
  const previousTiming = index > 0 ? timeline[index - 1] : undefined
  const traveling = routeProgress > 0

  // Where along this route the time zone changes: flights land, road-trip legs
  // end at their border, other drives cross where the border search found it.
  const endsAtBorder = route.journey && route.journey.legIndex < route.journey.legCount - 1
  const crossing = (route.travelMethod === 'FLIGHT' && route.kind === 'TRAVEL') || endsAtBorder
    ? 1
    : route.crossingFraction ?? 0.5
  const hereLocation = traveling
    ? (routeProgress >= crossing ? route.toLocation : route.fromLocation)
    : previousRoute?.toLocation ?? route.fromLocation
  const timeZone = getDisplayTimeZone(hereLocation)

  let dateLine: string
  let timeLine: string
  let detail: string

  if (timing.untimed && timing.stayRange) {
    // No timestamps exist for moves between homebases: show the stay, not a time.
    let first = index
    while (first > 0 && timeline[first - 1].untimed) first -= 1
    let last = index
    while (last + 1 < timeline.length && timeline[last + 1].untimed) last += 1
    dateLine = formatDateRange(timing.stayRange[0], timing.stayRange[1], timeZone)
    timeLine = `Homebase ${index - first + 2} of ${last - first + 2}`
    detail = `🏠 ${route.fromLabel} → ${route.toLabel}`
  } else {
    const stayStart = previousTiming?.arriveAt ?? timing.departAt
    const time = traveling
      ? interpolate(timing.departAt, timing.arriveAt, routeProgress)
      : interpolate(stayStart, timing.departAt, stayProgress)
    const clock = formatClock(time, timeZone)
    dateLine = clock.date
    timeLine = `${clock.time}${clock.zoneKnown ? '' : ' (device time)'}`

    const stayPlace = previousRoute ? getDisplayPlaceName(previousRoute.toLocation) : undefined
    if (traveling) {
      const icon = route.travelMethod === 'FLIGHT' && route.kind === 'TRAVEL' ? '✈️' : route.travelMethod === 'OTHER' ? '🚢' : '🚗'
      detail = `${icon} ${route.fromLabel} → ${route.toLabel}`
    } else if (stayPlace && timing.stayBeforeMs >= 60 * 60 * 1000) {
      detail = `📍 ${stayPlace} · ${formatStayDuration(timing.stayBeforeMs)}`
    } else {
      detail = `📍 ${stayPlace ?? getDisplayPlaceName(route.fromLocation)}`
    }
  }

  return (
    <div className="pointer-events-none absolute left-14 right-2 top-2 z-10 sm:left-auto sm:right-3 sm:w-72">
      <div className="rounded-lg bg-white/90 px-3 py-2 text-right shadow-md backdrop-blur">
        <p className="text-sm font-semibold text-gray-900">{dateLine}</p>
        <p className="text-sm tabular-nums text-gray-700">{timeLine}</p>
        <p className="truncate text-xs text-gray-600">{detail}</p>
      </div>
    </div>
  )
}

function formatDateRange(start: number, end: number, timeZone?: string): string {
  const format = (time: number, withYear: boolean) => new Intl.DateTimeFormat('en-US', {
    timeZone, month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}),
  }).format(time)
  return `${format(start, false)} – ${format(end, true)}`
}

function getDisplayPlaceName(location: RouteSegment['toLocation']): string {
  return location.state || location.country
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

function getCameraForBounds(map: L.Map, bounds: L.LatLngBounds): CameraView {
  // Frame the route in the part of the map not covered by the clock panel:
  // pad the top more than the bottom, then shift the center to match.
  const paddingTopLeft = L.point(CAMERA_PADDING[0], CAMERA_PADDING[1] + CAMERA_CLOCK_PANEL_PADDING_PX)
  const paddingBottomRight = L.point(CAMERA_PADDING[0], CAMERA_PADDING[1])
  const mapMinZoom = map.getMinZoom()
  const mapMaxZoom = map.getMaxZoom()
  const minZoom = Number.isFinite(mapMinZoom) ? mapMinZoom : 0
  const maxZoom = Number.isFinite(mapMaxZoom)
    ? Math.min(mapMaxZoom, CAMERA_MAX_ZOOM)
    : CAMERA_MAX_ZOOM
  const boundsZoom = map.getBoundsZoom(bounds, false, paddingTopLeft.add(paddingBottomRight))
  const zoom = Math.max(minZoom, Math.min(maxZoom, boundsZoom))
  const offset = paddingBottomRight.subtract(paddingTopLeft).divideBy(2)
  const center = map.unproject(map.project(bounds.getCenter(), zoom).add(offset), zoom)

  return { center, zoom }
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
  const zoomFactor = clamp(Math.abs(startCamera.zoom - targetCamera.zoom) / 6)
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

const arrowIconCache = new Map<number, L.DivIcon>()

/** Arrow icons cached per 2° of heading, so the marker isn't rebuilt every frame. */
function getArrowIcon(bearing: number): L.DivIcon {
  const rounded = (Math.round(bearing / 2) * 2) % 360
  let icon = arrowIconCache.get(rounded)
  if (!icon) {
    icon = createArrowIcon(rounded)
    arrowIconCache.set(rounded, icon)
  }
  return icon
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
