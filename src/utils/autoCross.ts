/**
 * One-tap "Cross here": decide which state the user is crossing into from
 * the phone's location.
 *
 * - The phone is in a different state than the one last logged: cross there.
 * - It's in the same state: the user is about to cross. Exactly one other
 *   state within a mile: cross into it. Two or more: ask which (always).
 *   None: nothing is logged.
 * - The location is too vague to tell states apart: nothing is logged.
 *
 * US states only; outside them the user picks manually.
 */

import { Location } from '../types/travel'
import { getUsStateRegionName, RegionIndex } from './journeySplit'

export const NEAR_BORDER_METERS = 1609 // 1 mile
export const MAX_ACCURACY_METERS = 800 // ~half a mile
/** How far to look when telling the user how far the nearest state line is. */
const NEAREST_LINE_SEARCH_METERS = 250000

export interface PhonePosition {
  lat: number
  lng: number
  accuracyMeters: number
}

export type CrossDecision =
  | { kind: 'cross'; state: string; via: 'entered' | 'near-border'; distanceMeters?: number }
  | { kind: 'choose'; options: { state: string; distanceMeters: number }[] }
  | { kind: 'not-near-border'; state: string; nearest?: { state: string; distanceMeters: number } }
  | { kind: 'weak-signal'; accuracyMeters: number }
  | { kind: 'outside-us' }

export function decideCross(
  position: PhonePosition,
  currentLocation: Location | null,
  regions: RegionIndex
): CrossDecision {
  if (!Number.isFinite(position.accuracyMeters) || position.accuracyMeters > MAX_ACCURACY_METERS) {
    return { kind: 'weak-signal', accuracyMeters: position.accuracyMeters }
  }

  const coord: [number, number] = [position.lat, position.lng]
  const state = regions.regionAt(coord)
  if (!state) return { kind: 'outside-us' }

  const loggedState = currentLocation ? getUsStateRegionName(currentLocation) : undefined
  if (state !== loggedState) {
    return { kind: 'cross', state, via: 'entered' }
  }

  const nearby = regions.regionsNear(coord, NEAR_BORDER_METERS)
  if (nearby.length === 1) {
    return { kind: 'cross', state: nearby[0].name, via: 'near-border', distanceMeters: nearby[0].distanceMeters }
  }
  if (nearby.length > 1) {
    return { kind: 'choose', options: nearby.map(option => ({ state: option.name, distanceMeters: option.distanceMeters })) }
  }

  const nearest = regions.regionsNear(coord, NEAREST_LINE_SEARCH_METERS)[0]
  return {
    kind: 'not-near-border',
    state,
    nearest: nearest ? { state: nearest.name, distanceMeters: nearest.distanceMeters } : undefined,
  }
}

export function formatMiles(meters: number): string {
  const miles = meters / 1609.344
  if (miles < 0.1) return 'under 0.1 mi'
  return miles < 10 ? `${miles.toFixed(1)} mi` : `${Math.round(miles)} mi`
}
