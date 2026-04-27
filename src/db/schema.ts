/**
 * Dexie.js Database Schema
 * IndexedDB configuration for BorderTrack
 */

import Dexie, { Table } from "dexie";
import { TravelEntry } from "../types/travel";

/**
 * TravelDatabase extends Dexie to define our schema
 * This is the single source of truth for all travel data
 */
export class TravelDatabase extends Dexie {
  entries!: Table<TravelEntry>;

  constructor() {
    super("BorderTrackDB");
    this.version(1).stores({
      /**
       * Index configuration:
       * - Primary key: id (auto-indexed)
       * - timestamp: indexed for chronological queries and sorting
       * - type: indexed for filtering BorderCross vs ManualAdjustment entries
       */
      entries: "id, timestamp, type",
    });
  }
}

/**
 * Singleton instance of TravelDatabase
 * Use this throughout the app to access the database
 */
export const db = new TravelDatabase();

/**
 * Helper: Get all entries sorted chronologically (ascending)
 */
export async function getAllEntries(): Promise<TravelEntry[]> {
  return db.entries.orderBy("timestamp").toArray();
}

/**
 * Helper: Get the most recent entry
 */
export async function getLatestEntry(): Promise<TravelEntry | undefined> {
  return db.entries.orderBy("timestamp").last();
}

/**
 * Helper: Add a new entry to the database
 */
export async function addEntry(entry: TravelEntry): Promise<string> {
  return db.entries.add(entry);
}

/**
 * Helper: Update an existing entry
 */
export async function updateEntry(entry: TravelEntry): Promise<void> {
  return db.entries.put(entry);
}

/**
 * Helper: Delete an entry by ID
 */
export async function deleteEntry(id: string): Promise<void> {
  return db.entries.delete(id);
}

/**
 * Helper: Clear all entries (use with caution!)
 */
export async function clearAllEntries(): Promise<void> {
  return db.entries.clear();
}

/**
 * Helper: Get entries within a specific timestamp range
 * Useful for filtering by date
 */
export async function getEntriesByDateRange(
  startISO: string,
  endISO: string
): Promise<TravelEntry[]> {
  return db.entries
    .where("timestamp")
    .between(startISO, endISO, true, true)
    .toArray();
}

/**
 * Helper: Count total entries
 */
export async function countEntries(): Promise<number> {
  return db.entries.count();
}
