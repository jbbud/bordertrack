import { useState, useEffect } from 'react'
import { TravelProvider, useTravel } from './context/TravelContext'
import { useTravelLogic } from './hooks/useTravelLogic'
import { Button, OfflineIndicator, PWAInstallPrompt } from './components/ui'
import { InitialSetupModal } from './components/modals/InitialSetup'
import { BorderCrossModal } from './components/modals/BorderCrossModal'
import { LogHistoryModal } from './components/modals/LogHistory'
import { ExportImportModal } from './components/modals/ExportImport'
import { CurrentStateCard, StatsList } from './components/stats'
import { LogView } from './components/log'
import { getLocationDisplayName } from './utils/locations'

function AppContent() {
  const { entries, isLoading, hasExistingData } = useTravel()
  const {
    currentLocation,
    currentLocationDurationMinutes,
    stateStats,
    countryStats,
  } = useTravelLogic(entries)

  const [showInitialSetup, setShowInitialSetup] = useState(false)
  const [showBorderCrossModal, setShowBorderCrossModal] = useState(false)
  const [showLogHistoryModal, setShowLogHistoryModal] = useState(false)
  const [showExportImportModal, setShowExportImportModal] = useState(false)

  useEffect(() => {
    if (!isLoading && !hasExistingData) {
      setShowInitialSetup(true)
    }
  }, [isLoading, hasExistingData])

  const currentLocationName = currentLocation
    ? getLocationDisplayName(currentLocation)
    : null

  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-br from-blue-50 to-indigo-100">
      <OfflineIndicator />

      {/* Top Action Bar - Mobile Optimized */}
      <div className="sticky top-0 z-40 bg-white shadow-sm border-b border-gray-200">
        <div className="flex items-center justify-between px-4 py-3 max-w-full">
          <div className="flex gap-2 flex-1 justify-center">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowLogHistoryModal(true)}
              disabled={isLoading}
              className="text-xs px-2 py-1 flex-1"
            >
              📝 Log
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowExportImportModal(true)}
              disabled={isLoading}
              className="text-xs px-2 py-1 flex-1"
            >
              💾 Backup
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setShowBorderCrossModal(true)}
              disabled={isLoading}
              className="text-xs px-3 py-1 flex-1"
            >
              🚩 Cross
            </Button>
          </div>
        </div>
      </div>

      {/* Main Content - Mobile Optimized */}
      <main className="flex-1 px-4 py-4 max-w-full overflow-y-auto">
        {isLoading ? (
          <div className="text-center py-8">
            <p className="text-gray-600 text-base">Loading your travel data...</p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Current State Card */}
            <CurrentStateCard
              locationName={currentLocationName}
              elapsedMinutes={currentLocationDurationMinutes}
            />

            {/* Stats */}
            <StatsList
              currentLocation={currentLocation}
              stateStats={stateStats}
              countryStats={countryStats}
            />

            {/* Log View */}
            <LogView entries={entries} />
          </div>
        )}
      </main>

      {/* Modals */}
      <InitialSetupModal
        isOpen={showInitialSetup}
        onComplete={() => setShowInitialSetup(false)}
      />

      <BorderCrossModal
        isOpen={showBorderCrossModal}
        currentLocation={currentLocation}
        onClose={() => setShowBorderCrossModal(false)}
        onCrossConfirmed={() => {
          // Optional: Show a success toast or update
        }}
      />

      <LogHistoryModal
        isOpen={showLogHistoryModal}
        onClose={() => setShowLogHistoryModal(false)}
        onSuccess={() => {
          // Optional: Show a success message
        }}
      />

      <ExportImportModal
        isOpen={showExportImportModal}
        onClose={() => setShowExportImportModal(false)}
      />

      <PWAInstallPrompt />
    </div>
  )
}

function App() {
  return (
    <TravelProvider>
      <AppContent />
    </TravelProvider>
  )
}

export default App
