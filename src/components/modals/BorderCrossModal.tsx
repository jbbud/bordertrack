/**
 * Border Cross Button Modal
 * Modal for selecting new location when crossing border
 */

import { useState, useEffect } from 'react'
import { Modal, SearchableSelect } from '../ui'
import { US_STATES, getCountriesByRegion, getCountryRegion } from '../../utils/locations'
import { Location } from '../../types/travel'
import { useTravel } from '../../context/TravelContext'

interface BorderCrossModalProps {
  isOpen: boolean
  currentLocation: Location | null
  onClose: () => void
  onCrossConfirmed: () => void
}

export function BorderCrossModal({
  isOpen,
  currentLocation,
  onClose,
  onCrossConfirmed,
}: BorderCrossModalProps) {
  const { addBorderCross } = useTravel()
  const [selectedLocation, setSelectedLocation] = useState('')
  const [locationType, setLocationType] = useState<'state' | 'country'>('state')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [showConfirmation, setShowConfirmation] = useState(false)

  // Determine default location type based on current location
  const defaultLocationType = currentLocation?.country === 'United States' ? 'state' : 'country'

  // Set default location type when modal opens
  useEffect(() => {
    if (isOpen) {
      setLocationType(defaultLocationType)
      setSelectedLocation('')
      setError('')
      setShowConfirmation(false)
    }
  }, [isOpen, defaultLocationType])

  const locationOptions = locationType === 'state'
    ? US_STATES.map((state) => ({ value: state, label: state }))
    : getCountriesByRegion(currentLocation ? getCountryRegion(currentLocation.country) : undefined)

  const handleLocationTypeChange = (type: 'state' | 'country') => {
    setLocationType(type)
    setSelectedLocation('')
    setError('')
  }

  const handleNext = () => {
    if (!selectedLocation) {
      setError('Please select a location')
      return
    }

    // Check if same location
    const isSameLocation = locationType === 'state'
      ? currentLocation?.state === selectedLocation
      : currentLocation?.country === selectedLocation

    if (isSameLocation) {
      setShowConfirmation(true)
    } else {
      handleSubmit()
    }
  }

  const handleSubmit = async () => {
    setIsSubmitting(true)
    setError('')

    try {
      const location: Location = locationType === 'state'
        ? { country: 'United States', state: selectedLocation }
        : { country: selectedLocation }

      await addBorderCross(location)
      onCrossConfirmed()
      onClose()
    } catch (err) {
      setError('Failed to log border crossing')
      console.error(err)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleClose = () => {
    setSelectedLocation('')
    setError('')
    setShowConfirmation(false)
    onClose()
  }

  return (
    <>
      <Modal
        isOpen={isOpen && !showConfirmation}
        title="Border Cross"
        onConfirm={handleNext}
        confirmText="Next"
        onClose={handleClose}
        isConfirming={isSubmitting}
        size="md"
      >
        <div className="space-y-4">
          <p className="text-gray-600 mb-4">
            Where are you now?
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
            label={locationType === 'state' ? 'Select State' : 'Select Country'}
            options={locationOptions}
            value={selectedLocation}
            onChange={(value) => {
              setSelectedLocation(value)
              setError('')
            }}
            placeholder={`Type to search ${locationType === 'state' ? 'states' : 'countries'}...`}
          />

          {error && <p className="text-red-500 text-sm">{error}</p>}
        </div>
      </Modal>

      {/* Confirmation Modal for same location */}
      <Modal
        isOpen={showConfirmation}
        title="Confirm Same Location"
        onConfirm={handleSubmit}
        confirmText="Yes, Log It"
        cancelText="Cancel"
        isConfirming={isSubmitting}
        size="sm"
        onClose={() => setShowConfirmation(false)}
      >
        <p className="text-gray-600">
          You are already in <span className="font-semibold">{selectedLocation}</span>.
          Are you sure you want to log a new entry?
        </p>
      </Modal>
    </>
  )
}
