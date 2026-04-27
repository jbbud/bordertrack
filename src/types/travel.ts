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
