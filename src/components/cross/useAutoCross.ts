/**
 * One-tap cross: get the phone's location, decide the state, and either log
 * it straight away (with Undo) or hand back a question/explanation to show.
 */

import { useCallback, useRef, useState } from 'react'
import { Location, TravelEntry } from '../../types/travel'
import { useTravel } from '../../context/TravelContext'
import { loadUsStateIndex } from '../../utils/journeySplit'
import { CrossDecision, decideCross, formatMiles } from '../../utils/autoCross'

const LOCATION_TIMEOUT_MS = 15000

export type AutoCrossSheet =
  | Exclude<CrossDecision, { kind: 'cross' }>
  | { kind: 'error'; message: string }

export interface LoggedCrossing {
  entry: TravelEntry
  detail: string
}

export function useAutoCross(currentLocation: Location | null) {
  const { addBorderCross, deleteEntryById } = useTravel()
  const [isLocating, setIsLocating] = useState(false)
  const [sheet, setSheet] = useState<AutoCrossSheet | null>(null)
  const [logged, setLogged] = useState<LoggedCrossing | null>(null)
  const busyRef = useRef(false)

  const logState = useCallback(async (state: string, detail: string) => {
    const entry = await addBorderCross({ country: 'United States', state })
    setSheet(null)
    setLogged({ entry, detail })
  }, [addBorderCross])

  const crossHere = useCallback(async () => {
    if (busyRef.current) return
    busyRef.current = true
    setIsLocating(true)
    setSheet(null)
    // A new crossing ends the previous one's Undo window (and keeps its banner
    // from covering the choices on a sheet).
    setLogged(null)
    try {
      const [position, regions] = await Promise.all([getPosition(), loadUsStateIndex()])
      const decision = decideCross(position, currentLocation, regions)
      if (decision.kind === 'cross') {
        await logState(
          decision.state,
          decision.via === 'entered'
            ? 'From your location'
            : `From your location, ${formatMiles(decision.distanceMeters ?? 0)} before the ${decision.state} line`
        )
      } else {
        setSheet(decision)
      }
    } catch (error) {
      setSheet({ kind: 'error', message: describeLocationError(error) })
    } finally {
      busyRef.current = false
      setIsLocating(false)
    }
  }, [currentLocation, logState])

  const choose = useCallback((state: string) => logState(state, 'Chosen from the nearby state lines'), [logState])

  const undo = useCallback(async () => {
    if (!logged) return
    await deleteEntryById(logged.entry.id)
    setLogged(null)
  }, [logged, deleteEntryById])

  // Stable so the Undo banner's auto-hide timer isn't restarted on every render.
  const closeSheet = useCallback(() => setSheet(null), [])
  const dismissLogged = useCallback(() => setLogged(null), [])

  return { isLocating, sheet, logged, crossHere, choose, undo, closeSheet, dismissLogged }
}

function getPosition(): Promise<{ lat: number; lng: number; accuracyMeters: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('unsupported'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      position => resolve({
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracyMeters: position.coords.accuracy,
      }),
      reject,
      { enableHighAccuracy: true, timeout: LOCATION_TIMEOUT_MS, maximumAge: 0 }
    )
  })
}

function describeLocationError(error: unknown): string {
  const code = (error as GeolocationPositionError | undefined)?.code
  if (code === 1) {
    return 'BorderTrack isn’t allowed to use your location. On iPhone: Settings › Privacy & Security › Location Services › Safari Websites › While Using.'
  }
  if (code === 2 || code === 3) {
    return 'Couldn’t get a location fix. Try again in a moment, or pick the state yourself.'
  }
  if ((error as Error | undefined)?.message === 'unsupported') {
    return 'This browser can’t share your location. Pick the state yourself.'
  }
  return 'Something went wrong finding your location. Pick the state yourself.'
}
