/**
 * Log View Component
 * Chronological timeline of all border crossings
 */

import { useState } from 'react'
import { Card, Button } from '../ui'
import { TravelEntry } from '../../types/travel'
import { formatTimestampForDisplay, formatMinutes } from '../../utils/timeCalc'
import { getLocationDisplayName } from '../../utils/locations'
import { useTravel } from '../../context/TravelContext'

interface LogViewProps {
  entries: TravelEntry[]
}

/**
 * Chronological list of all entries
 */
export function LogView({ entries }: LogViewProps) {
  const { deleteEntryById } = useTravel()
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)

  const sortedEntries = [...entries].sort((a, b) => {
    // Duration adjustments always go to the bottom (oldest)
    const aIsDuration = a.type === 'ManualAdjustment' && a.notes?.includes('Duration adjustment')
    const bIsDuration = b.type === 'ManualAdjustment' && b.notes?.includes('Duration adjustment')

    if (aIsDuration && !bIsDuration) return 1 // a goes after b
    if (!aIsDuration && bIsDuration) return -1 // a goes before b

    // For non-duration entries, sort by timestamp descending (most recent first)
    return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  })

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to delete this entry?')) {
      return
    }

    setDeletingId(id)
    try {
      await deleteEntryById(id)
    } catch (err) {
      console.error('Failed to delete entry:', err)
      alert('Failed to delete entry')
    } finally {
      setDeletingId(null)
    }
  }

  // Show only first 5 entries by default on mobile
  const visibleEntries = showAll ? sortedEntries : sortedEntries.slice(0, 5)
  const hasMoreEntries = sortedEntries.length > 5

  if (sortedEntries.length === 0) {
    return (
      <Card className="text-center text-gray-500">
        <p>No entries yet. Log your first border crossing!</p>
      </Card>
    )
  }

  return (
    <Card>
      <h3 className="text-xl font-bold text-gray-900 mb-4">Journey Log</h3>
      <div className="space-y-0">
        {visibleEntries.map((entry, index) => {
          const nextEntry = sortedEntries[index - 1] // Next in time (since sorted descending)
          let durationDisplay = ''

          // Special handling for duration adjustment entries
          if (entry.type === 'ManualAdjustment' && entry.notes?.includes('Duration adjustment')) {
            // Parse the duration from the notes: "Duration adjustment: Added X hours Y minutes to [state]"
            const notesMatch = entry.notes.match(/Added (\d+) hours (\d+) minutes/)
            if (notesMatch) {
              const hours = parseInt(notesMatch[1]) || 0
              const minutes = parseInt(notesMatch[2]) || 0
              const totalMinutes = hours * 60 + minutes
              durationDisplay = formatMinutes(totalMinutes)
            }
          } else {
            // Calculate duration from this entry to the next one
            if (nextEntry) {
              const durationMs =
                new Date(nextEntry.timestamp).getTime() -
                new Date(entry.timestamp).getTime()
              const durationMinutes = Math.floor(durationMs / (1000 * 60))
              durationDisplay = formatMinutes(durationMinutes)
            }
          }

          const isManualAdjustment = entry.type === 'ManualAdjustment'

          return (
            <div
              key={entry.id}
              className="border-b py-4 last:border-b-0 hover:bg-gray-50 transition-colors px-4 -mx-4"
            >
              <div className="flex justify-between items-start mb-2">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <p className="font-semibold text-gray-900 text-lg">
                      {getLocationDisplayName(entry.location)}
                    </p>
                    {isManualAdjustment && (
                      <span className="bg-yellow-100 text-yellow-800 text-xs font-medium px-2 py-1 rounded">
                        Manual
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-gray-600">
                    {formatTimestampForDisplay(entry.timestamp)}
                  </p>
                  {entry.notes && (
                    <p className="text-sm text-gray-500 mt-1 italic">
                      "{entry.notes}"
                    </p>
                  )}
                </div>

                <div className="text-right ml-4">
                  {durationDisplay && (
                    <div className="bg-blue-50 rounded px-3 py-1 mb-2">
                      <p className="text-sm font-semibold text-blue-700">
                        {durationDisplay}
                      </p>
                      <p className="text-xs text-blue-600">spent here</p>
                    </div>
                  )}
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => handleDelete(entry.id)}
                    disabled={deletingId === entry.id}
                  >
                    {deletingId === entry.id ? 'Deleting...' : 'Delete'}
                  </Button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
      {hasMoreEntries && (
        <div className="mt-4 pt-4 border-t border-gray-200 text-center">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowAll(!showAll)}
            className="text-xs"
          >
            {showAll ? 'Show Less' : `Show All (${sortedEntries.length})`}
          </Button>
        </div>
      )}
    </Card>
  )
}
