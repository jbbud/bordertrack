/**
 * One-tap "Cross here": decide which state or country the user is crossing
 * into from the phone's location.
 *
 * - The phone is somewhere other than the place last logged: cross there.
 * - It's in the same place: the user is about to cross. Exactly one other
 *   state/country within a mile: cross into it. Two or more: ask which
 *   (always). None: nothing is logged.
 * - The location is too vague to tell places apart: nothing is logged.
 *
 * Works with US states and world countries (see ./regions).
 */

import { Location } from '../types/travel'
import { locationForRegionKey, RegionIndex, regionKeyForLocation, regionLabel } from './regions'

export const NEAR_BORDER_METERS = 1609 // 1 mile
export const MAX_ACCURACY_METERS = 800 // ~half a mile
/** How far to look when telling the user how far the nearest border is. */
const NEAREST_LINE_SEARCH_METERS = 250000

export interface PhonePosition {
  lat: number
  lng: number
  accuracyMeters: number
}

export interface CrossTarget {
  location: Location
  label: string // "Illinois", "Canada"
  distanceMeters?: number
}

export type CrossDecision =
  | { kind: 'cross'; target: CrossTarget; via: 'entered' | 'near-border' }
  | { kind: 'choose'; options: Required<CrossTarget>[] }
  | { kind: 'not-near-border'; label: string; nearest?: Required<CrossTarget> }
  | { kind: 'weak-signal'; accuracyMeters: number }
  | { kind: 'unknown-place' }

function target(key: string, distanceMeters: number): Required<CrossTarget> {
  return { location: locationForRegionKey(key), label: regionLabel(key), distanceMeters }
}

export function decideCross(
  position: PhonePosition,
  currentLocation: Location | null,
  regions: RegionIndex
): CrossDecision {
  if (!Number.isFinite(position.accuracyMeters) || position.accuracyMeters > MAX_ACCURACY_METERS) {
    return { kind: 'weak-signal', accuracyMeters: position.accuracyMeters }
  }

  const coord: [number, number] = [position.lat, position.lng]
  const here = regions.regionAt(coord)
  if (!here) return { kind: 'unknown-place' } // at sea, or a gap between outlines

  const loggedKey = currentLocation ? regionKeyForLocation(currentLocation) : undefined
  if (here !== loggedKey) {
    return { kind: 'cross', target: { location: locationForRegionKey(here), label: regionLabel(here) }, via: 'entered' }
  }

  const nearby = regions.regionsNear(coord, NEAR_BORDER_METERS)
  if (nearby.length === 1) {
    return { kind: 'cross', target: target(nearby[0].key, nearby[0].distanceMeters), via: 'near-border' }
  }
  if (nearby.length > 1) {
    return { kind: 'choose', options: nearby.map(option => target(option.key, option.distanceMeters)) }
  }

  const nearest = regions.regionsNear(coord, NEAREST_LINE_SEARCH_METERS)[0]
  return {
    kind: 'not-near-border',
    label: regionLabel(here),
    nearest: nearest ? target(nearest.key, nearest.distanceMeters) : undefined,
  }
}

export function formatMiles(meters: number): string {
  const miles = meters / 1609.344
  if (miles < 0.1) return 'under 0.1 mi'
  return miles < 10 ? `${miles.toFixed(1)} mi` : `${Math.round(miles)} mi`
}
