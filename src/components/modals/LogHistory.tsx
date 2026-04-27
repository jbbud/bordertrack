/**
 * Log History Modal
 * Allows retroactive entry of past border crossings or time adjustments
 */

import { useState } from 'react'
import { Modal, Select, Input } from '../ui'
import { US_STATES } from '../../utils/locations'
import { useTravel } from '../../context/TravelContext'

interface LogHistoryModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
}

type EntryMode = 'specific-time' | 'pure-time'

export function LogHistoryModal({
  isOpen,
  onClose,
  onSuccess,
}: LogHistoryModalProps) {
  const { addManualAdjustment } = useTravel()

  // Form state
  const [mode, setMode] = useState<EntryMode>('specific-time')
  const [selectedState, setSelectedState] = useState('')
  const [notes, setNotes] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')

  // Specific time mode
  const [date, setDate] = useState(
    new Date().toISOString().split('T')[0] // Today's date in YYYY-MM-DD
  )
  const [time, setTime] = useState(
    new Date().toTimeString().split(' ')[0].slice(0, 5) // Current time in HH:MM
  )

  // Pure time mode
  const [hoursOffset, setHoursOffset] = useState('')
  const [minutesOffset, setMinutesOffset] = useState('')

  const stateOptions = US_STATES.map((state) => ({
    value: state,
    label: state,
  }))

  const handleSubmit = async () => {
    // Validation
    if (!selectedState) {
      setError('Please select a location')
      return
    }

    if (mode === 'specific-time') {
      if (!date || !time) {
        setError('Please enter a date and time')
        return
      }
    } else {
      if (!hoursOffset && !minutesOffset) {
        setError('Please enter hours or minutes')
        return
      }
    }

    setIsSubmitting(true)
    setError('')

    try {
      let timestamp: string

      if (mode === 'specific-time') {
        // Combine date and time into ISO string
        const dateTimeStr = `${date}T${time}:00`
        const dateObj = new Date(dateTimeStr)
        timestamp = dateObj.toISOString()
      } else {
        // Calculate offset from now
        const now = new Date()
        const offsetMinutes =
          (parseInt(hoursOffset) || 0) * 60 + (parseInt(minutesOffset) || 0)
        now.setMinutes(now.getMinutes() - offsetMinutes)
        timestamp = now.toISOString()
      }

      await addManualAdjustment(
        timestamp,
        {
          country: 'United States',
          state: selectedState,
        },
        notes || undefined
      )

      // Reset form
      setSelectedState('')
      setNotes('')
      setDate(new Date().toISOString().split('T')[0])
      setTime(new Date().toTimeString().split(' ')[0].slice(0, 5))
      setHoursOffset('')
      setMinutesOffset('')
      setError('')

      onSuccess()
      onClose()
    } catch (err) {
      setError('Failed to add entry. Please try again.')
      console.error(err)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleClose = () => {
    setSelectedState('')
    setNotes('')
    setError('')
    setDate(new Date().toISOString().split('T')[0])
    setTime(new Date().toTimeString().split(' ')[0].slice(0, 5))
    setHoursOffset('')
    setMinutesOffset('')
    onClose()
  }

  return (
    <Modal
      isOpen={isOpen}
      title="Log Past Event 📝"
      onConfirm={handleSubmit}
      confirmText="Add Entry"
      cancelText="Cancel"
      isConfirming={isSubmitting}
      size="md"
      onClose={handleClose}
    >
      <div className="space-y-4">
        {/* Mode Selector */}
        <div className="bg-gray-50 rounded-lg p-4 mb-4">
          <p className="text-sm font-medium text-gray-700 mb-3">Entry Type</p>
          <div className="flex gap-4">
            <label className="flex items-center cursor-pointer">
              <input
                type="radio"
                name="mode"
                value="specific-time"
                checked={mode === 'specific-time'}
                onChange={(e) => setMode(e.target.value as EntryMode)}
                className="mr-2"
              />
              <span className="text-sm text-gray-700">Specific Time</span>
            </label>
            <label className="flex items-center cursor-pointer">
              <input
                type="radio"
                name="mode"
                value="pure-time"
                checked={mode === 'pure-time'}
                onChange={(e) => setMode(e.target.value as EntryMode)}
                className="mr-2"
              />
              <span className="text-sm text-gray-700">Time Ago</span>
            </label>
          </div>
        </div>

        {/* Location */}
        <Select
          label="Location"
          options={stateOptions}
          value={selectedState}
          onChange={(e) => {
            setSelectedState(e.target.value)
            setError('')
          }}
        />

        {/* Specific Time Mode */}
        {mode === 'specific-time' && (
          <>
            <Input
              type="date"
              label="Date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
            <Input
              type="time"
              label="Time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </>
        )}

        {/* Pure Time Mode */}
        {mode === 'pure-time' && (
          <div className="bg-blue-50 rounded-lg p-4">
            <p className="text-sm text-blue-900 mb-3">
              How long ago did you enter this state?
            </p>
            <div className="flex gap-2">
              <Input
                type="number"
                label="Hours"
                placeholder="0"
                min="0"
                value={hoursOffset}
                onChange={(e) => setHoursOffset(e.target.value)}
                className="w-1/2"
              />
              <Input
                type="number"
                label="Minutes"
                placeholder="0"
                min="0"
                max="59"
                value={minutesOffset}
                onChange={(e) => setMinutesOffset(e.target.value)}
                className="w-1/2"
              />
            </div>
          </div>
        )}

        {/* Notes */}
        <Input
          type="text"
          label="Notes (optional)"
          placeholder="e.g., Flew from LAX, drove I-15"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />

        {error && <p className="text-red-500 text-sm">{error}</p>}

        <p className="text-gray-500 text-xs bg-gray-50 p-3 rounded">
          💡 Tip: Retroactive entries are marked as "Manual" in your log.
        </p>
      </div>
    </Modal>
  )
}
