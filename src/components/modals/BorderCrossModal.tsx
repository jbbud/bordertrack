/**
 * Border Cross Button Modal
 * Modal for selecting new location when crossing border
 */

import { useState } from 'react'
import { Modal, Select } from '../ui'
import { US_STATES } from '../../utils/locations'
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
  const [selectedState, setSelectedState] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [showConfirmation, setShowConfirmation] = useState(false)

  const stateOptions = US_STATES.map((state) => ({
    value: state,
    label: state,
  }))

  const handleNext = () => {
    if (!selectedState) {
      setError('Please select a location')
      return
    }

    // Check if same location
    if (currentLocation?.state === selectedState) {
      setShowConfirmation(true)
    } else {
      handleSubmit()
    }
  }

  const handleSubmit = async () => {
    setIsSubmitting(true)
    setError('')

    try {
      await addBorderCross({
        country: 'United States',
        state: selectedState,
      })
      setSelectedState('')
      setShowConfirmation(false)
      onClose()
      onCrossConfirmed()
    } catch (err) {
      setError('Failed to log border crossing. Please try again.')
      console.error(err)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleClose = () => {
    setSelectedState('')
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
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-gray-600">
            Where are you now?
          </p>

          <Select
            label="New Location"
            options={stateOptions}
            value={selectedState}
            onChange={(e) => {
              setSelectedState(e.target.value)
              setError('')
            }}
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
          You are already in <span className="font-semibold">{selectedState}</span>. 
          Are you sure you want to log a new entry?
        </p>
      </Modal>
    </>
  )
}
