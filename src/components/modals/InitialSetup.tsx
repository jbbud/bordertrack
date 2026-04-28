/**
 * Initial Setup Modal
 * First-time user prompt to establish starting location
 */

import { useState } from 'react'
import { Modal, SearchableSelect } from '../ui'
import { US_STATES, getCountriesByRegion } from '../../utils/locations'
import { useTravel } from '../../context/TravelContext'
import { Location } from '../../types/travel'

interface InitialSetupModalProps {
  isOpen: boolean
  onComplete: () => void
}

export function InitialSetupModal({ isOpen, onComplete }: InitialSetupModalProps) {
  const { addBorderCross } = useTravel()
  const [locationType, setLocationType] = useState<'state' | 'country'>('state')
  const [selectedLocation, setSelectedLocation] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')

  const locationOptions = locationType === 'state'
    ? US_STATES.map((state) => ({ value: state, label: state }))
    : getCountriesByRegion()

  const handleLocationTypeChange = (type: 'state' | 'country') => {
    setLocationType(type)
    setSelectedLocation('')
  }

  const handleSubmit = async () => {
    if (!selectedLocation) {
      setError('Please select a location')
      return
    }

    setIsSubmitting(true)
    setError('')

    try {
      const location: Location = locationType === 'state'
        ? { country: 'United States', state: selectedLocation }
        : { country: selectedLocation }

      await addBorderCross(location)
      onComplete()
    } catch (err) {
      setError('Failed to set initial location. Please try again.')
      console.error(err)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      title="Welcome to BorderTrack! 🌍"
      onConfirm={handleSubmit}
      confirmText="Start Tracking"
      cancelText="Close"
      isConfirming={isSubmitting}
      size="md"
      onClose={() => {
        // Disable close button - user must set initial location
      }}
    >
      <div className="space-y-4">
        <p className="text-gray-600">
          Let's get started! Where are you beginning your journey?
        </p>

        {/* Location Type Tabs */}
        <div className="flex gap-2 mb-4">
          <button
            onClick={() => handleLocationTypeChange('state')}
            className={`flex-1 py-2 px-4 rounded-lg text-sm font-medium transition-colors ${
              locationType === 'state'
                ? 'bg-blue-500 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            US State
          </button>
          <button
            onClick={() => handleLocationTypeChange('country')}
            className={`flex-1 py-2 px-4 rounded-lg text-sm font-medium transition-colors ${
              locationType === 'country'
                ? 'bg-blue-500 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            Country
          </button>
        </div>

        <SearchableSelect
          label="Current Location"
          options={locationOptions}
          value={selectedLocation}
          onChange={(value) => {
            setSelectedLocation(value)
            setError('')
          }}
          placeholder="Type to search locations..."
        />

        {error && <p className="text-red-500 text-sm">{error}</p>}

        <p className="text-gray-500 text-sm">
          This will start the timer for your current location. You can add
          historical entries later.
        </p>
      </div>
    </Modal>
  )
}
