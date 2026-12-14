/**
 * Travel Context
 * Global state management for BorderTrack application
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { TravelEntry, Location } from '../types/travel'
import { addEntry, updateEntry, deleteEntry, getAllEntries } from '../db/schema'
import { v4 as uuidv4 } from 'uuid'
import { getCurrentTimestampUTC } from '../utils/timeCalc'

interface TravelContextType {
  // State
  entries: TravelEntry[]
  isLoading: boolean
  lastRefresh: number

  // Mutations
  addBorderCross: (location: Location) => Promise<TravelEntry>
  addManualAdjustment: (timestamp: string, location: Location, notes?: string) => Promise<void>
  editEntry: (id: string, location: Location, timestamp?: string) => Promise<void>
  deleteEntryById: (id: string) => Promise<void>

  // Helpers
  refreshEntries: () => Promise<void>
  hasExistingData: boolean
}

const TravelContext = createContext<TravelContextType | undefined>(undefined)

export interface TravelProviderProps {
  children: React.ReactNode
}

/**
 * TravelProvider - Wraps the app to provide global travel state
 */
export function TravelProvider({ children }: TravelProviderProps) {
  const [entries, setEntries] = useState<TravelEntry[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [lastRefresh, setLastRefresh] = useState(Date.now())

  // Load entries on mount
  useEffect(() => {
    const loadEntries = async () => {
      try {
        setIsLoading(true)
        const allEntries = await getAllEntries()
        setEntries(allEntries)
      } catch (error) {
        console.error('Failed to load entries:', error)
      } finally {
        setIsLoading(false)
      }
    }

    loadEntries()
  }, [])

  // Refresh entries from database
  const refreshEntries = useCallback(async () => {
    try {
      const allEntries = await getAllEntries()
      setEntries(allEntries)
      setLastRefresh(Date.now())
    } catch (error) {
      console.error('Failed to refresh entries:', error)
    }
  }, [])

  // Add a real-time border crossing entry
  const addBorderCross = useCallback(
    async (location: Location) => {
      const newEntry: TravelEntry = {
        id: uuidv4(),
        timestamp: getCurrentTimestampUTC(),
        location,
        type: 'BorderCross',
      }

      try {
        await addEntry(newEntry)
        setEntries((prev) => [...prev, newEntry])
        setLastRefresh(Date.now())
        return newEntry
      } catch (error) {
        console.error('Failed to add border crossing:', error)
        throw error
      }
    },
    []
  )

  // Add a retroactive entry (manual adjustment)
  const addManualAdjustment = useCallback(
    async (timestamp: string, location: Location, notes?: string) => {
      const newEntry: TravelEntry = {
        id: uuidv4(),
        timestamp,
        location,
        type: 'ManualAdjustment',
        notes,
      }

      try {
        await addEntry(newEntry)
        // Re-fetch and sort all entries by timestamp
        await refreshEntries()
      } catch (error) {
        console.error('Failed to add manual adjustment:', error)
        throw error
      }
    },
    [refreshEntries]
  )

  // Edit an existing entry
  const editEntry = useCallback(
    async (id: string, location: Location, timestamp?: string) => {
      const entryToEdit = entries.find((e) => e.id === id)
      if (!entryToEdit) {
        console.error('Entry not found:', id)
        return
      }

      const updatedEntry: TravelEntry = {
        ...entryToEdit,
        location,
        timestamp: timestamp || entryToEdit.timestamp,
      }

      try {
        await updateEntry(updatedEntry)
        // Re-fetch and sort all entries by timestamp (in case timestamp changed)
        await refreshEntries()
      } catch (error) {
        console.error('Failed to edit entry:', error)
        throw error
      }
    },
    [entries, refreshEntries]
  )

  // Delete an entry by ID
  const deleteEntryById = useCallback(
    async (id: string) => {
      try {
        await deleteEntry(id)
        setEntries((prev) => prev.filter((e) => e.id !== id))
        setLastRefresh(Date.now())
      } catch (error) {
        console.error('Failed to delete entry:', error)
        throw error
      }
    },
    []
  )

  const value: TravelContextType = {
    entries,
    isLoading,
    lastRefresh,
    addBorderCross,
    addManualAdjustment,
    editEntry,
    deleteEntryById,
    refreshEntries,
    hasExistingData: entries.length > 0,
  }

  return (
    <TravelContext.Provider value={value}>
      {children}
    </TravelContext.Provider>
  )
}

/**
 * Hook to use the Travel context
 * Must be called within a TravelProvider
 */
export function useTravel(): TravelContextType {
  const context = useContext(TravelContext)
  if (context === undefined) {
    throw new Error('useTravel must be used within a TravelProvider')
  }
  return context
}
