/**
 * Offline Status Indicator
 * Shows connection status and sync state
 */

import { useEffect, useState } from 'react'

export function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState(navigator.onLine)

  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  if (isOnline) {
    return null
  }

  return (
    <div className="fixed top-0 left-0 right-0 bg-yellow-50 border-b border-yellow-200 px-4 py-2 z-50 flex items-center justify-center">
      <div className="flex items-center gap-2 text-yellow-800">
        <span className="inline-block w-2 h-2 bg-yellow-600 rounded-full animate-pulse"></span>
        <span className="text-sm font-medium">You're offline - All data is saved locally</span>
      </div>
    </div>
  )
}
