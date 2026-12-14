/**
 * Stats Components
 * Dashboard displays for time tracking statistics
 */

import { useState, useEffect } from 'react'
import { Card } from '../ui'
import { Location, LocationStats } from '../../types/travel'
import { formatMinutes } from '../../utils/timeCalc'
import { getLocationDisplayName } from '../../utils/locations'

interface CurrentStateCardProps {
  locationName: string | null
  elapsedMinutes: number
  onCrossHere: () => void
  onChooseManually: () => void
  isLocating: boolean
}

/**
 * Hero card showing current location with live-updating timer
 */
export function CurrentStateCard({
  locationName,
  elapsedMinutes,
  onCrossHere,
  onChooseManually,
  isLocating,
}: CurrentStateCardProps) {
  const [displayMinutes, setDisplayMinutes] = useState(elapsedMinutes)

  // Update timer every second
  useEffect(() => {
    setDisplayMinutes(elapsedMinutes)
    const interval = setInterval(() => {
      setDisplayMinutes((prev) => prev + 1 / 60)
    }, 1000)

    return () => clearInterval(interval)
  }, [elapsedMinutes])

  const formatTimer = (): string => {
    return formatMinutes(displayMinutes)
  }

  if (!locationName) {
    return (
      <Card className="bg-gradient-to-br from-blue-50 to-blue-100 border-2 border-blue-200">
        <p className="text-gray-600 text-center">No location data yet.</p>
        <CrossHereButton onCrossHere={onCrossHere} onChooseManually={onChooseManually} isLocating={isLocating} />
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
        <p className="text-3xl font-mono font-bold text-blue-700 mb-2">
          {formatTimer()}
        </p>
      </div>
      <CrossHereButton onCrossHere={onCrossHere} onChooseManually={onChooseManually} isLocating={isLocating} />
    </Card>
  )
}

/**
 * The one-tap cross: big enough that a passenger needs no instructions.
 * Logs the state from the phone's location; the link opens the full picker.
 */
function CrossHereButton({ onCrossHere, onChooseManually, isLocating }: Omit<CurrentStateCardProps, 'locationName' | 'elapsedMinutes'>) {
  return (
    <div className="mt-4 flex flex-col items-stretch gap-1">
      <button
        type="button"
        onClick={onCrossHere}
        disabled={isLocating}
        aria-busy={isLocating}
        className="min-h-24 rounded-2xl bg-blue-600 text-white flex items-center justify-center gap-3 shadow-md hover:bg-blue-700 active:bg-blue-800 disabled:opacity-80"
      >
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={isLocating ? 'animate-pulse' : ''}>
          <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" />
        </svg>
        <span className="flex flex-col items-start">
          <span className="text-[26px] font-extrabold leading-tight">{isLocating ? 'Finding you…' : 'Cross here'}</span>
          <span className="text-[13px] text-white/90">Logs the state you’re in now</span>
        </span>
      </button>
      <button type="button" onClick={onChooseManually} className="self-center min-h-11 px-3 text-sm font-semibold text-blue-700 hover:text-blue-900">
        Choose a state or country instead
      </button>
    </div>
  )
}

interface StatsListProps {
  currentLocation: Location | null
  stateStats: LocationStats[]
  countryStats: LocationStats[]
}

function renderStatsRows(stats: LocationStats[]) {
  if (stats.length === 0) {
    return (
      <div className="text-center text-gray-500 py-6">
        <p>No data available for this view yet.</p>
      </div>
    )
  }

  const totalMinutes = stats.reduce((sum, stat) => sum + stat.totalMinutes, 0)

  return (
    <div className="space-y-4">
      {stats.map((stat) => {
        const percentage =
          totalMinutes > 0
            ? ((stat.totalMinutes / totalMinutes) * 100).toFixed(1)
            : '0'

        return (
          <div key={getLocationDisplayName(stat.location)} className="border-b pb-3 last:border-b-0">
            <div className="flex justify-between items-start mb-2 gap-4">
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
  )
}

/**
 * Location statistics dashboard with swipeable tabs to switch between states and countries.
 */
export function StatsList({ currentLocation, stateStats, countryStats }: StatsListProps) {
  const defaultTab = currentLocation?.country === 'United States' ? 'States' : 'Countries'
  const [activeTab, setActiveTab] = useState<'States' | 'Countries'>(defaultTab)
  const [touchStartX, setTouchStartX] = useState<number | null>(null)

  useEffect(() => {
    setActiveTab(currentLocation?.country === 'United States' ? 'States' : 'Countries')
  }, [currentLocation])

  const activeStats = activeTab === 'States' ? stateStats : countryStats
  const displayTitle = activeTab === 'States' ? 'Time by State' : 'Time by Country'

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    setTouchStartX(event.touches[0].clientX)
  }

  const handleTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartX === null) return
    const deltaX = event.changedTouches[0].clientX - touchStartX
    if (Math.abs(deltaX) > 50) {
      setActiveTab(deltaX > 0 ? 'States' : 'Countries')
    }
    setTouchStartX(null)
  }

  return (
    <Card>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-2 rounded-full border border-gray-200 bg-gray-50 p-1">
          {(['States', 'Countries'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`rounded-full px-4 py-2 text-sm font-medium transition-colors ${
                activeTab === tab
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-gray-600 hover:bg-white'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div
          className="space-y-4"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-2xl font-bold text-gray-900">{displayTitle}</h3>
            <p className="text-sm text-gray-500">Swipe to switch</p>
          </div>
          {renderStatsRows(activeStats)}
        </div>
      </div>
    </Card>
  )
}
