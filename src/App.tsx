import { useState, useEffect, useRef } from 'react'
import { TravelProvider, useTravel } from './context/TravelContext'
import { useTravelLogic } from './hooks/useTravelLogic'
import { Button, OfflineIndicator, PWAInstallPrompt } from './components/ui'
import { InitialSetupModal } from './components/modals/InitialSetup'
import { BorderCrossModal } from './components/modals/BorderCrossModal'
import { LogHistoryModal } from './components/modals/LogHistory'
import { ExportImportModal } from './components/modals/ExportImport'
import { CurrentStateCard, StatsList } from './components/stats'
import { LogView } from './components/log'
import { MapPrepView } from './components/map/MapPrepView'
import { MapGenerationView } from './components/map/MapGenerationView'
import { getLocationDisplayName } from './utils/locations'
import { useAutoCross } from './components/cross/useAutoCross'
import { CrossSheet, UndoBanner } from './components/cross/CrossFeedback'

type TabType = 'stats' | 'map-prep' | 'map-generation'

function AppContent() {
  const { entries, isLoading, hasExistingData } = useTravel()
  const {
    currentLocation,
    currentLocationDurationMinutes,
    stateStats,
    countryStats,
  } = useTravelLogic(entries)

  const [activeTab, setActiveTab] = useState<TabType>('stats')
  const [showInitialSetup, setShowInitialSetup] = useState(false)
  const [showBorderCrossModal, setShowBorderCrossModal] = useState(false)
  const [showLogHistoryModal, setShowLogHistoryModal] = useState(false)
  const [showExportImportModal, setShowExportImportModal] = useState(false)

  useEffect(() => {
    if (!isLoading && !hasExistingData) {
      setShowInitialSetup(true)
    }
  }, [isLoading, hasExistingData])

  const autoCross = useAutoCross(currentLocation)

  // ?action=cross (e.g. from a home-screen shortcut): cross once, then drop the
  // parameter so a reload doesn't log again.
  const handledLaunchActionRef = useRef(false)
  useEffect(() => {
    if (isLoading || handledLaunchActionRef.current) return
    const params = new URLSearchParams(window.location.search)
    if (params.get('action') !== 'cross') return
    handledLaunchActionRef.current = true
    params.delete('action')
    const query = params.toString()
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`)
    setActiveTab('stats')
    void autoCross.crossHere()
  }, [isLoading, autoCross])

  const openManualCross = () => {
    autoCross.closeSheet()
    setShowBorderCrossModal(true)
  }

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
          </div>
        </div>
      </div>

      {/* Main Content - Tab-based navigation */}
      <main className="flex-1 px-4 py-4 max-w-full overflow-y-auto">
        {isLoading ? (
          <div className="text-center py-8">
            <p className="text-gray-600 text-base">Loading your travel data...</p>
          </div>
        ) : (
          <>
            {activeTab === 'stats' && (
              <div className="space-y-4">
                {/* Current State Card */}
                <CurrentStateCard
                  locationName={currentLocationName}
                  elapsedMinutes={currentLocationDurationMinutes}
                  onCrossHere={() => void autoCross.crossHere()}
                  onChooseManually={openManualCross}
                  isLocating={autoCross.isLocating}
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

            {activeTab === 'map-prep' && (
              <MapPrepView entries={entries} />
            )}

            {activeTab === 'map-generation' && (
              <MapGenerationView entries={entries} />
            )}
          </>
        )}
      </main>

      {/* Bottom Tab Navigation */}
      <nav className="sticky bottom-0 z-40 bg-white border-t border-gray-200 shadow-lg">
        <div className="flex items-center justify-around px-2 py-2 max-w-full">
          <button
            onClick={() => setActiveTab('stats')}
            className={`flex flex-col items-center justify-center px-3 py-2 rounded-lg transition-colors flex-1 ${
              activeTab === 'stats'
                ? 'bg-blue-100 text-blue-700'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
            }`}
          >
            <span className="text-lg">📊</span>
            <span className="text-xs font-medium mt-1">Stats</span>
          </button>

          <button
            onClick={() => setActiveTab('map-prep')}
            className={`flex flex-col items-center justify-center px-3 py-2 rounded-lg transition-colors flex-1 ${
              activeTab === 'map-prep'
                ? 'bg-blue-100 text-blue-700'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
            }`}
          >
            <span className="text-lg">🗺️</span>
            <span className="text-xs font-medium mt-1">Map Prep</span>
          </button>

          <button
            onClick={() => setActiveTab('map-generation')}
            className={`flex flex-col items-center justify-center px-3 py-2 rounded-lg transition-colors flex-1 ${
              activeTab === 'map-generation'
                ? 'bg-blue-100 text-blue-700'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50'
            }`}
          >
            <span className="text-lg">🎬</span>
            <span className="text-xs font-medium mt-1">Visualize</span>
          </button>
        </div>
      </nav>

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

      {autoCross.sheet && (
        <CrossSheet
          sheet={autoCross.sheet}
          onChoose={state => void autoCross.choose(state)}
          onRetry={() => void autoCross.crossHere()}
          onManual={openManualCross}
          onClose={autoCross.closeSheet}
        />
      )}

      {autoCross.logged && !autoCross.sheet && (
        <UndoBanner
          logged={autoCross.logged}
          onUndo={autoCross.undo}
          onDismiss={autoCross.dismissLogged}
        />
      )}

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
