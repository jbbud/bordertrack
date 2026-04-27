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
  const { currentLocation, currentLocationDurationMinutes, locationStats } =
    useTravelLogic(entries)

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
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100">
      {/* Header */}
      <header className="bg-white shadow-sm border-b border-gray-200 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="flex justify-between items-center">
          <div>
              <h1 className="text-3xl font-bold text-gray-900">BorderTrack</h1>
              <p className="text-gray-600 mt-1">Privacy-first travel logger</p>
            </div>
            <div className="flex gap-3">
              <Button
                variant="secondary"
                size="md"
                onClick={() => setShowLogHistoryModal(true)}
                disabled={isLoading}
              >
                📝 Log History
              </Button>
              <Button
                variant="secondary"
                size="md"
                onClick={() => setShowExportImportModal(true)}
                disabled={isLoading}
              >
                💾 Backup
              </Button>
              <Button
                variant="primary"
                size="lg"
                onClick={() => setShowBorderCrossModal(true)}
                disabled={isLoading}
              >
                🚩 Border Cross
              </Button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {isLoading ? (
          <div className="text-center py-12">
            <p className="text-gray-600 text-lg">Loading your travel data...</p>
          </div>
        ) : (
          <>
            {/* Current State Card */}
            <CurrentStateCard
              locationName={currentLocationName}
              elapsedMinutes={currentLocationDurationMinutes}
            />

            {/* Stats */}
            <StatsList stats={locationStats} />

            {/* Log View */}
            <LogView entries={entries} />
          </>
        )}
      </main>

      <OfflineIndicator />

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
