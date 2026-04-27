/**
 * Initial Setup Modal
 * First-time user prompt to establish starting location
 */

import { useState } from 'react'
import { Modal, Select } from '../ui'
import { US_STATES } from '../../utils/locations'
import { useTravel } from '../../context/TravelContext'

interface InitialSetupModalProps {
  isOpen: boolean
  onComplete: () => void
}

export function InitialSetupModal({ isOpen, onComplete }: InitialSetupModalProps) {
  const { addBorderCross } = useTravel()
  const [selectedState, setSelectedState] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')

  const stateOptions = US_STATES.map((state) => ({
    value: state,
    label: state,
  }))

  const handleSubmit = async () => {
    if (!selectedState) {
      setError('Please select a location')
      return
    }

    setIsSubmitting(true)
    setError('')

    try {
      await addBorderCross({
        country: 'United States',
        state: selectedState,
      })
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
      size="sm"
      onClose={() => {
        // Disable close button - user must set initial location
      }}
    >
      <div className="space-y-4">
        <p className="text-gray-600">
          Let's get started! Where are you beginning your journey?
        </p>

        <Select
          label="Current Location"
          options={stateOptions}
          value={selectedState}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
            setSelectedState(e.target.value)
            setError('')
          }}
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
