/**
 * Travel Tracking Type Definitions
 * Core data structures for BorderTrack
 */

/**
 * Geographic location information
 */
export interface Location {
  country: string; // Required: e.g., "United States", "Canada"
  state?: string; // Optional: US state abbreviation or state name, e.g., "CA", "NY"
  city?: string; // Optional: city name (reserved for future enhancement)
}

/**
 * Entry Type: distinguishes between real-time crossings and retroactive adjustments
 */
export type EntryType = "BorderCross" | "ManualAdjustment";

/**
 * Core Travel Entry
 * Represents a single border crossing or retroactive time adjustment
 */
export interface TravelEntry {
  id: string; // UUID
  timestamp: string; // ISO 8601 UTC timestamp (e.g., "2026-04-27T14:32:00.000Z")
  location: Location; // Where the user is now
  type: EntryType; // "BorderCross" for real-time, "ManualAdjustment" for retroactive
  notes?: string; // Optional: user notes (reserved for Phase 2+)
}

/**
 * Aggregated statistics for a single location
 * Used for display on the Stats Dashboard
 */
export interface LocationStats {
  location: Location;
  totalMinutes: number; // Total time spent (in minutes)
  count: number; // Number of entries for this location
}

/**
 * Time breakdown for display
 * Human-readable format: "2d 4h 21m 15s"
 */
export interface TimeBreakdown {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

/**
 * Current location context
 * Used by React Context to track the user's current state
 */
export interface CurrentLocationContext {
  location: Location | null; // null if no entries exist yet
  lastEntry: TravelEntry | null;
  elapsedMinutes: number; // Time since last entry in minutes (updates in real-time)
}

/**
 * Travel method for mapping visualization
 */
export type TravelMethod = 'FLIGHT' | 'DRIVE' | 'OTHER';

export type RouteSegmentQuality = 'PREPPED' | 'PARTIAL' | 'ROUGH';

export type RouteSegmentClassification =
  | 'OVERNIGHT_STAY'
  | 'ERRAND_STOP'
  | 'ERRAND_RETURN'
  | 'DRIVE_THROUGH'
  | 'SAME_DAY_STOP'
  | 'TERMINAL_STAY';

export type RouteGeometryMode = 'GREAT_CIRCLE' | 'DRIVING' | 'STRAIGHT';

export type RouteSegmentKind = 'TRAVEL' | 'GAP';

export type StayIntentOverride = 'OVERNIGHT' | 'SAME_DAY';

export interface HomebaseStop {
  id: string;
  label: string;
  coords: [number, number]; // [latitude, longitude]
  placeId?: string; // Linked SavedPlace; its coords/name are propagated here
}

/**
 * Saved place kinds
 * STAY: somewhere you sleep (home, family, hotel)
 * AIRPORT: an airport, usually named by its IATA code
 * OTHER: anything else worth reusing (office, errand spot)
 */
export type PlaceKind = 'STAY' | 'AIRPORT' | 'OTHER';

/**
 * A reusable, named location.
 * Trips link to places by id (MappingMetadata.placeRefs, HomebaseStop.placeId,
 * YearMetadata.startingPlaceId) and also keep a copy of the coordinates, so the
 * route pipeline never needs to resolve places. Editing a place's pin rewrites
 * those copies on every linked trip.
 */
export interface SavedPlace {
  id: string;
  name: string; // Short display name, e.g. "Parents' – Deerfield" or "STL"
  address?: string; // Full address or search result description
  kind: PlaceKind;
  coords: [number, number]; // [latitude, longitude]
  location?: Location; // State/country the place is in; drives suggestions
  createdAt: string;
  updatedAt: string;
}

export type PlaceFieldKey = 'origin' | 'destination' | 'homebase';

/**
 * Mapping metadata for visualization
 * Extends travel entries with geographical coordinates and route information
 */
export interface MappingMetadata {
  entryId: string; // Maps back to the TravelEntry.id that ends this route segment
  travelMethod: TravelMethod;
  coords: {
    origin: [number, number]; // [latitude, longitude]
    destination: [number, number]; // [latitude, longitude]
  };
  homebaseCoords?: [number, number]; // Coordinates for a selected homebase location
  additionalHomebases?: HomebaseStop[]; // Ordered overnight stops after the primary homebase
  stayIntentOverride?: StayIntentOverride; // Manual correction for overnight/same-day classification
  placeRefs?: Partial<Record<PlaceFieldKey, string>>; // SavedPlace ids linked to origin/destination/homebase
  pathGeometry?: string; // GeoJSON string of the route (saved after API fetch)
  label?: string; // e.g., "Flight UA123" or "I-95 Roadtrip"
  source: 'USER_INPUT' | 'DEFAULT_CENTROID' | 'LEGACY_SEED'; // How this data was obtained
  lastUpdated: string; // ISO timestamp of last modification
  // Temporary storage for UI state (not persisted long-term)
  addressInputs?: {
    origin: string;
    destination: string;
    homebase: string;
  };
}

/**
 * Derived route segment
 * Represents the trip from the previous logged location into a specific entry.
 * MappingMetadata can upgrade the default centroid route for the segment ending
 * at toEntry.id without changing the underlying travel log.
 */
export interface RouteSegment {
  id: string;
  kind: RouteSegmentKind;
  fromEntry?: TravelEntry;
  toEntry: TravelEntry;
  metadata?: MappingMetadata;
  fromLocation: Location;
  toLocation: Location;
  fromLabel: string;
  toLabel: string;
  travelMethod: TravelMethod;
  coords: {
    origin: [number, number];
    destination: [number, number];
  };
  quality: RouteSegmentQuality;
  classification: RouteSegmentClassification;
  geometryMode: RouteGeometryMode;
  warnings: string[];
  startsFromYearStart: boolean;
  journey?: DriveJourneyLeg; // Set when this leg is part of a multi-state road trip
  connector?: ConnectorRole; // Set on inferred connector routes (kind 'GAP')
}

/**
 * Why an inferred connector exists, which also says when it happened:
 * BEFORE: from the stay to where a trip starts (e.g. home to the airport)
 * AFTER: from where a trip ends to the stay (e.g. airport to the hotel)
 * HOMEBASE: between overnight homebases during one stay
 * CONTINUITY: an unlogged move between where one route ends and the next starts
 */
export type ConnectorRole = 'BEFORE' | 'AFTER' | 'HOMEBASE' | 'CONTINUITY';

/**
 * A multi-state road trip: consecutive drives where every stop in between is a
 * same-day pass-through. Legs share one road route, split at the borders.
 */
export interface DriveJourneyLeg {
  id: string;
  legIndex: number;
  legCount: number;
  origin: [number, number]; // Where the whole trip starts
  destination: [number, number]; // Where the whole trip ends
  /** A pinned stop inside this leg's arrival state, routed through as a waypoint */
  stop?: [number, number];
}

/**
 * Legacy totals for opening balance workflow
 * Allows bulk import of historical travel data without individual entries
 */
export interface LegacyTotals {
  id: string; // UUID
  location: Location;
  totalDays: number; // Total days spent in this location historically
  startDate?: string; // ISO date when they first arrived (optional)
  endDate?: string; // ISO date when they last left (optional)
  notes?: string; // Context about this legacy period
  createdAt: string; // ISO timestamp when this was added
}

/**
 * Year metadata for per-year configuration
 * Stores year-specific settings like starting location
 */
export interface YearMetadata {
  year: number; // Primary key: the year
  startingLocationInput: string; // User's input text for starting location
  startingCoords?: [number, number]; // Geocoded coordinates for starting location
  startingPlaceId?: string; // Linked SavedPlace for the starting location
  updatedAt: string; // ISO timestamp of last update
}
