/**
 * Stats Components
 * Dashboard displays for time tracking statistics
 */

import { useState, useEffect } from 'react'
import { Card } from '../ui'
import { LocationStats } from '../../types/travel'
import { formatMinutes, minutesToBreakdown } from '../../utils/timeCalc'
import { getLocationDisplayName } from '../../utils/locations'

interface CurrentStateCardProps {
  locationName: string | null
  elapsedMinutes: number
}

/**
 * Hero card showing current location with live-updating timer
 */
export function CurrentStateCard({
  locationName,
  elapsedMinutes,
}: CurrentStateCardProps) {
  const [displayMinutes, setDisplayMinutes] = useState(elapsedMinutes)
  const breakdown = minutesToBreakdown(displayMinutes)

  // Update timer every second
  useEffect(() => {
    setDisplayMinutes(elapsedMinutes)
    const interval = setInterval(() => {
      setDisplayMinutes((prev) => prev + 1 / 60) // Increment by 1 second worth of minutes
    }, 1000)

    return () => clearInterval(interval)
  }, [elapsedMinutes])

  const formatTimer = (): string => {
    const bd = minutesToBreakdown(displayMinutes)
    const parts: string[] = []

    if (bd.days > 0) parts.push(`${bd.days}d`)
    if (bd.hours > 0) parts.push(`${bd.hours}h`)
    if (bd.minutes > 0) parts.push(`${bd.minutes}m`)
    parts.push(`${bd.seconds}s`)

    return parts.join(' ')
  }

  if (!locationName) {
    return (
      <Card className="bg-gradient-to-br from-blue-50 to-blue-100 border-2 border-blue-200">
        <p className="text-gray-600 text-center">No location data yet.</p>
      </Card>
    )
  }

  return (
    <Card className="bg-gradient-to-br from-blue-50 to-indigo-100 border-2 border-blue-300">
      <div className="text-center">
        <p className="text-gray-600 text-sm uppercase tracking-wide mb-2">
          Currently In
        </p>
        <h2 className="text-4xl font-bold text-blue-900 mb-4">{locationName}</h2>
        <p className="text-5xl font-mono font-bold text-blue-700 mb-2">
          {formatTimer()}
        </p>
        <p className="text-gray-600 text-sm">
          {breakdown.days}d {breakdown.hours}h {breakdown.minutes}m accumulated
        </p>
      </div>
    </Card>
  )
}

interface StatsListProps {
  stats: LocationStats[]
}

/**
 * List of all locations sorted by time spent
 */
export function StatsList({ stats }: StatsListProps) {
  if (stats.length === 0) {
    return (
      <Card className="text-center text-gray-500">
        <p>No location data yet. Log your first border crossing to get started!</p>
      </Card>
    )
  }

  // Calculate total time for percentage calculations
  const totalMinutes = stats.reduce((sum, stat) => sum + stat.totalMinutes, 0)

  return (
    <Card>
      <h3 className="text-2xl font-bold text-gray-900 mb-4">Time by Location</h3>
      <div className="space-y-4">
        {stats.map((stat) => {
          const percentage =
            totalMinutes > 0
              ? ((stat.totalMinutes / totalMinutes) * 100).toFixed(1)
              : '0'

          return (
            <div key={getLocationDisplayName(stat.location)} className="border-b pb-3 last:border-b-0">
              <div className="flex justify-between items-start mb-2">
                <div>
                  <p className="font-semibold text-gray-900">
                    {getLocationDisplayName(stat.location)}
                  </p>
                  <p className="text-sm text-gray-500">
                    {stat.count} {stat.count === 1 ? 'entry' : 'entries'}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-bold text-gray-900">
                    {formatMinutes(stat.totalMinutes)}
                  </p>
                  <p className="text-sm text-gray-500">{percentage}%</p>
                </div>
              </div>
              {/* Progress bar */}
              <div className="w-full bg-gray-200 rounded-full h-2">
                <div
                  className="bg-blue-500 h-2 rounded-full transition-all duration-500"
                  style={{ width: `${percentage}%` }}
                />
              </div>
            </div>
          )
        })}
      </div>
    </Card>
  )
}
