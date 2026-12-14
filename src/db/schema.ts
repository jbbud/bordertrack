/**
 * Dexie.js Database Schema
 * IndexedDB configuration for BorderTrack
 */

import Dexie, { Table } from "dexie";
import { TravelEntry, MappingMetadata, LegacyTotals, YearMetadata, SavedPlace } from "../types/travel";
import {
  PlaceRewrite,
  rewriteMetadataPlaceRefs,
  rewriteYearPlaceRef,
  seedPlacesFromPrepData,
} from "../utils/places";

/**
 * TravelDatabase extends Dexie to define our schema
 * This is the single source of truth for all travel data
 */
export class TravelDatabase extends Dexie {
  entries!: Table<TravelEntry>;
  mappingMetadata!: Table<MappingMetadata>;
  legacyTotals!: Table<LegacyTotals>;
  yearMetadata!: Table<YearMetadata>;
  places!: Table<SavedPlace>;

  constructor() {
    super("BorderTrackDB");

    // Version 1: Original schema with entries table
    this.version(1).stores({
      /**
       * Index configuration:
       * - Primary key: id (auto-indexed)
       * - timestamp: indexed for chronological queries and sorting
       * - type: indexed for filtering BorderCross vs ManualAdjustment entries
       */
      entries: "id, timestamp, type",
    });

    // Version 2: Add mapping metadata and legacy totals tables
    this.version(2).stores({
      // Keep existing entries table
      entries: "id, timestamp, type",

      /**
       * Mapping metadata for visualization
       * - Primary key: entryId (references TravelEntry.id)
       * - travelMethod: indexed for filtering by transport type
       * - source: indexed for data origin tracking
       */
      mappingMetadata: "entryId, travelMethod, confidence, source",

      /**
       * Legacy totals for opening balance workflow
       * - Primary key: id (auto-indexed)
       * - location: compound index for country+state queries
       * - createdAt: indexed for chronological sorting
       */
      legacyTotals: "id, [location.country+location.state], createdAt",

      /**
       * Year metadata for per-year configuration
       * - Primary key: year
       * - updatedAt: indexed for tracking modifications
       */
      yearMetadata: "year, updatedAt",
    });

    // Migration logic for version 2
    this.version(2).upgrade(async (_tx) => {
      console.log("Migrating BorderTrackDB to version 2...");

      // The new tables will be created automatically by Dexie
      // No data migration needed for empty tables
      // Existing entries remain unchanged
    });

    // Version 3: Drop the obsolete confidence index from mapping metadata
    this.version(3).stores({
      entries: "id, timestamp, type",
      mappingMetadata: "entryId, travelMethod, source",
      legacyTotals: "id, [location.country+location.state], createdAt",
      yearMetadata: "year, updatedAt",
    }).upgrade(async (tx) => {
      await tx.table("mappingMetadata").toCollection().modify((metadata: MappingMetadata & { confidence?: unknown }) => {
        delete metadata.confidence;
      });
    });

    // Version 4: Saved places, seeded once from addresses already typed into map prep
    this.version(4).stores({
      entries: "id, timestamp, type",
      mappingMetadata: "entryId, travelMethod, source",
      legacyTotals: "id, [location.country+location.state], createdAt",
      yearMetadata: "year, updatedAt",
      places: "id, kind, name",
    }).upgrade(async (tx) => {
      const seeded = seedPlacesFromPrepData({
        entries: await tx.table("entries").toArray(),
        metadata: await tx.table("mappingMetadata").toArray(),
        yearMetadata: await tx.table("yearMetadata").toArray(),
      });
      await tx.table("places").bulkPut(seeded.places);
      await tx.table("mappingMetadata").bulkPut(seeded.metadata);
      await tx.table("yearMetadata").bulkPut(seeded.yearMetadata);
    });
  }
}

/**
 * Singleton instance of TravelDatabase
 * Use this throughout the app to access the database
 */
export const db = new TravelDatabase();

export function stripMappingMetadataConfidence(
  metadata: MappingMetadata & { confidence?: unknown }
): MappingMetadata {
  const { confidence: _confidence, ...cleanMetadata } = metadata;
  return cleanMetadata;
}

/**
 * Helper: Get all entries sorted chronologically (ascending)
 */
export async function getAllEntries(): Promise<TravelEntry[]> {
  return db.entries.orderBy("timestamp").toArray();
}

/**
 * Helper: Get or create year metadata
 */
export async function getYearMetadata(year: number): Promise<YearMetadata | undefined> {
  return db.yearMetadata.get(year);
}

/**
 * Helper: Get all year metadata records
 */
export async function getAllYearMetadata(): Promise<YearMetadata[]> {
  return db.yearMetadata.toArray();
}

/**
 * Helper: Save year metadata
 */
export async function setYearMetadata(metadata: YearMetadata): Promise<void> {
  return db.yearMetadata.put(metadata);
}

/**
 * Helper: Delete year metadata for a specific year
 */
export async function deleteYearMetadata(year: number): Promise<void> {
  return db.yearMetadata.delete(year);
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

/**
 * Mapping Metadata Helpers
 */

/**
 * Get mapping metadata for a specific entry
 */
export async function getMappingMetadata(entryId: string): Promise<MappingMetadata | undefined> {
  const metadata = await db.mappingMetadata.get(entryId);
  return metadata ? stripMappingMetadataConfidence(metadata) : undefined;
}

/**
 * Set or update mapping metadata for an entry
 */
export async function setMappingMetadata(metadata: MappingMetadata): Promise<void> {
  return db.mappingMetadata.put(stripMappingMetadataConfidence(metadata));
}

/**
 * Delete mapping metadata for an entry
 */
export async function deleteMappingMetadata(entryId: string): Promise<void> {
  return db.mappingMetadata.delete(entryId);
}

/**
 * Get all mapping metadata with optional filtering
 */
export async function getAllMappingMetadata(): Promise<MappingMetadata[]> {
  const allMetadata = await db.mappingMetadata.toArray();
  return allMetadata.map(stripMappingMetadataConfidence);
}

/**
 * Helper: Clear mapping metadata for a list of entry IDs
 */
export async function clearMappingMetadataForEntries(entryIds: string[]): Promise<void> {
  if (!entryIds.length) return;
  return db.transaction('rw', db.mappingMetadata, async () => {
    await db.mappingMetadata.where('entryId').anyOf(entryIds).delete();
  });
}

/**
 * Helper: Remove mapping metadata entries that do not belong to any current travel entry
 */
export async function deleteOrphanMappingMetadata(existingEntryIds: string[]): Promise<void> {
  return db.transaction('rw', db.mappingMetadata, async () => {
    if (existingEntryIds.length === 0) {
      await db.mappingMetadata.clear();
    } else {
      await db.mappingMetadata.where('entryId').noneOf(existingEntryIds).delete();
    }
  });
}

/**
 * Get mapping metadata by travel method
 */
export async function getMappingMetadataByMethod(method: string): Promise<MappingMetadata[]> {
  const allMetadata = await db.mappingMetadata.where('travelMethod').equals(method).toArray();
  return allMetadata.map(stripMappingMetadataConfidence);
}

/**
 * Legacy Totals Helpers
 */

/**
 * Get all legacy totals
 */
export async function getAllLegacyTotals(): Promise<LegacyTotals[]> {
  return db.legacyTotals.orderBy('createdAt').toArray();
}

/**
 * Add a new legacy total
 */
export async function addLegacyTotal(total: LegacyTotals): Promise<string> {
  return db.legacyTotals.add(total);
}

/**
 * Update an existing legacy total
 */
export async function updateLegacyTotal(total: LegacyTotals): Promise<void> {
  return db.legacyTotals.put(total);
}

/**
 * Delete a legacy total by ID
 */
export async function deleteLegacyTotal(id: string): Promise<void> {
  return db.legacyTotals.delete(id);
}

/**
 * Get legacy totals for a specific location
 */
export async function getLegacyTotalsByLocation(country: string, state?: string): Promise<LegacyTotals[]> {
  if (state) {
    return db.legacyTotals.where('[location.country+location.state]').equals([country, state]).toArray();
  }
  return db.legacyTotals.where('location.country').equals(country).toArray();
}

/**
 * Clear all legacy totals (use with caution!)
 */
export async function clearAllLegacyTotals(): Promise<void> {
  return db.legacyTotals.clear();
}

/**
 * Saved Places Helpers
 * Places are linked from trips; every write that changes a place also rewrites
 * the copies held by linked trips, inside one transaction.
 */

export async function getAllPlaces(): Promise<SavedPlace[]> {
  return db.places.toArray();
}

async function rewritePlaceLinks(rewrite: PlaceRewrite): Promise<number> {
  const [metadata, years] = await Promise.all([
    db.mappingMetadata.toArray(),
    db.yearMetadata.toArray(),
  ]);
  const changedMetadata = metadata
    .map(item => rewriteMetadataPlaceRefs(item, rewrite))
    .filter((item): item is MappingMetadata => Boolean(item));
  const changedYears = years
    .map(year => rewriteYearPlaceRef(year, rewrite))
    .filter((year): year is YearMetadata => Boolean(year));

  await db.mappingMetadata.bulkPut(changedMetadata);
  await db.yearMetadata.bulkPut(changedYears);
  return changedMetadata.length + changedYears.length;
}

/**
 * Create or update a place, copying its name and pin onto every linked trip.
 * Returns the number of trip/year records updated.
 */
export async function savePlace(place: SavedPlace): Promise<number> {
  const updated = { ...place, updatedAt: new Date().toISOString() };
  return db.transaction("rw", db.places, db.mappingMetadata, db.yearMetadata, async () => {
    await db.places.put(updated);
    return rewritePlaceLinks(placeId => (placeId === updated.id ? updated : undefined));
  });
}

/**
 * Delete a place. Linked trips keep their coordinates but are unlinked.
 */
export async function deletePlace(placeId: string): Promise<void> {
  await db.transaction("rw", db.places, db.mappingMetadata, db.yearMetadata, async () => {
    await rewritePlaceLinks(id => (id === placeId ? null : undefined));
    await db.places.delete(placeId);
  });
}

/**
 * Merge one place into another: trips linked to the source move to the target
 * (taking the target's name and pin), then the source is deleted.
 */
export async function mergePlaces(sourceId: string, targetId: string): Promise<number> {
  if (sourceId === targetId) return 0;
  return db.transaction("rw", db.places, db.mappingMetadata, db.yearMetadata, async () => {
    const target = await db.places.get(targetId);
    if (!target) throw new Error(`Place not found: ${targetId}`);
    const count = await rewritePlaceLinks(id => (id === sourceId ? target : undefined));
    await db.places.delete(sourceId);
    return count;
  });
}
