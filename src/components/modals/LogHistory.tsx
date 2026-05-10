/**
 * Log History Modal
 * Allows retroactive entry of past border crossings or time adjustments
 */

import { useState, useEffect } from 'react'
import { Modal, SearchableSelect, Input } from '../ui'
import { US_STATES, getCountriesByRegion, getCountryRegion } from '../../utils/locations'
import { useTravel } from '../../context/TravelContext'
import { useTravelLogic } from '../../hooks/useTravelLogic'

interface LogHistoryModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
}

type EntryMode = 'specific-time' | 'forgotten-timestamp' | 'add-duration'

export function LogHistoryModal({
  isOpen,
  onClose,
  onSuccess,
}: LogHistoryModalProps) {
  const { addManualAdjustment, entries } = useTravel()
  const { currentLocation } = useTravelLogic(entries)

  // Form state
  const [mode, setMode] = useState<EntryMode>('specific-time')
  const [locationType, setLocationType] = useState<'state' | 'country'>('state')
  const [selectedLocation, setSelectedLocation] = useState('')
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

  // Determine default location type based on current location
  const defaultLocationType = currentLocation?.country === 'United States' ? 'state' : 'country'

  // Set default location type when modal opens
  useEffect(() => {
    if (isOpen) {
      setLocationType(defaultLocationType)
      setSelectedLocation('')
      setNotes('')
      setError('')
      setMode('specific-time')
      setDate(new Date().toISOString().split('T')[0])
      setTime(new Date().toTimeString().split(' ')[0].slice(0, 5))
      setHoursOffset('')
      setMinutesOffset('')
    }
  }, [isOpen, defaultLocationType])

  const locationOptions = locationType === 'state'
    ? US_STATES.map((state) => ({ value: state, label: state }))
    : getCountriesByRegion(currentLocation ? getCountryRegion(currentLocation.country) : undefined)

  const handleLocationTypeChange = (type: 'state' | 'country') => {
    setLocationType(type)
    setSelectedLocation('')
  }

  const handleSubmit = async () => {
    // Validation
    if (mode === 'specific-time' || mode === 'forgotten-timestamp' || mode === 'add-duration') {
      if (!selectedLocation) {
        setError('Please select a location')
        return
      }
    }

    if (mode === 'specific-time') {
      if (!date || !time) {
        setError('Please enter a date and time')
        return
      }
    } else if (mode === 'forgotten-timestamp' || mode === 'add-duration') {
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
      } else if (mode === 'forgotten-timestamp') {
        // Calculate offset from now (for recently forgotten timestamps)
        const now = new Date()
        const offsetMinutes =
          (parseInt(hoursOffset) || 0) * 60 + (parseInt(minutesOffset) || 0)
        now.setMinutes(now.getMinutes() - offsetMinutes)
        timestamp = now.toISOString()
      } else {
        // add-duration: add time to selected state
        // For add-duration, use current time so it appears at bottom of log
        if (mode === 'add-duration') {
          timestamp = new Date().toISOString()
        } else {
          const now = new Date()
          const offsetMinutes =
            (parseInt(hoursOffset) || 0) * 60 + (parseInt(minutesOffset) || 0)
          now.setMinutes(now.getMinutes() - offsetMinutes)
          timestamp = now.toISOString()
        }
      }

      const location = locationType === 'state'
        ? { country: 'United States', state: selectedLocation }
        : { country: selectedLocation }

      if (mode === 'add-duration') {
        // For add-duration, add time to the selected state
        const totalHours = parseInt(hoursOffset) || 0
        const totalMinutes = parseInt(minutesOffset) || 0
        
        await addManualAdjustment(
          timestamp,
          location,
          `Duration adjustment: Added ${totalHours} hours ${totalMinutes} minutes to ${selectedLocation}`
        )
      } else {
        await addManualAdjustment(
          timestamp,
          location,
          notes || undefined
        )
      }

      // Reset form
      setSelectedLocation('')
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
    setSelectedLocation('')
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
          <p className="text-sm font-medium text-gray-700 mb-3">What would you like to do?</p>
          <div className="space-y-2">
            <label className="flex items-center cursor-pointer">
              <input
                type="radio"
                name="mode"
                value="specific-time"
                checked={mode === 'specific-time'}
                onChange={(e) => setMode(e.target.value as EntryMode)}
                className="mr-2"
              />
              <span className="text-sm text-gray-700">Log a Past Border Crossing</span>
            </label>
            <label className="flex items-center cursor-pointer">
              <input
                type="radio"
                name="mode"
                value="forgotten-timestamp"
                checked={mode === 'forgotten-timestamp'}
                onChange={(e) => setMode(e.target.value as EntryMode)}
                className="mr-2"
              />
              <span className="text-sm text-gray-700">Forgot to Log (Recently)</span>
            </label>
            <label className="flex items-center cursor-pointer">
              <input
                type="radio"
                name="mode"
                value="add-duration"
                checked={mode === 'add-duration'}
                onChange={(e) => setMode(e.target.value as EntryMode)}
                className="mr-2"
              />
              <span className="text-sm text-gray-700">Add Time to Any State</span>
            </label>
          </div>
        </div>

        {/* Location - only for logging new events */}
        {(mode === 'specific-time' || mode === 'forgotten-timestamp' || mode === 'add-duration') && (
          <div className="space-y-3">
            {/* Location Type Tabs */}
            <div className="flex gap-2">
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
              label={'Location'}
              options={locationOptions}
              value={selectedLocation}
              onChange={(value) => {
                setSelectedLocation(value)
                setError('')
              }}
              placeholder={`Type to search ${locationType === 'state' ? 'states' : 'countries'}...`}
            />
          </div>
        )}

        {/* Specific Time Mode */}
        {mode === 'specific-time' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full max-w-full overflow-x-hidden box-border">
            <div className="w-full max-w-full min-w-0">
              <Input
                type="date"
                label="Date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full box-border !min-w-0"
              />
            </div>
            <div className="w-full max-w-full min-w-0">
              <Input
                type="time"
                label="Time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="w-full box-border !min-w-0"
              />
            </div>
          </div>
        )}

        {/* Forgotten Timestamp Mode */}
        {mode === 'forgotten-timestamp' && (
          <div className="bg-blue-50 rounded-lg p-4">
            <p className="text-sm text-blue-900 font-medium mb-1">Recently Forgot to Log?</p>
            <p className="text-xs text-blue-800 mb-3">
              Use this if you entered a state but forgot to log it within the last day or two.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
              <div className="min-w-0">
                <Input
                  type="number"
                  label="Hours Ago"
                  placeholder="0"
                  min="0"
                  value={hoursOffset}
                  onChange={(e) => setHoursOffset(e.target.value)}
                  className="w-full min-w-0"
                />
              </div>
              <div className="min-w-0">
                <Input
                  type="number"
                  label="Mins Ago"
                  placeholder="0"
                  min="0"
                  max="59"
                  value={minutesOffset}
                  onChange={(e) => setMinutesOffset(e.target.value)}
                  className="w-full min-w-0"
                />
              </div>
            </div>
          </div>
        )}

        {/* Add Duration Mode */}
        {mode === 'add-duration' && (
          <div className="bg-green-50 rounded-lg p-4">
            <p className="text-sm text-green-900 font-medium mb-1">Add Time to Any State</p>
            <p className="text-xs text-green-800 mb-3">
              Extend how long you've been in any state by adding hours and minutes to its duration.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full">
              <div className="min-w-0">
                <Input
                  type="number"
                  label="Hours"
                  placeholder="0"
                  min="0"
                  value={hoursOffset}
                  onChange={(e) => setHoursOffset(e.target.value)}
                  className="w-full min-w-0"
                />
              </div>
              <div className="min-w-0">
                <Input
                  type="number"
                  label="Minutes"
                  placeholder="0"
                  min="0"
                  max="59"
                  value={minutesOffset}
                  onChange={(e) => setMinutesOffset(e.target.value)}
                  className="w-full min-w-0"
                />
              </div>
            </div>
          </div>
        )}

        {/* Notes - only for logging new events */}
        {(mode === 'specific-time' || mode === 'forgotten-timestamp') && (
          <Input
            type="text"
            label="Notes (optional)"
            placeholder="e.g., Flew from LAX, drove I-15"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        )}

        {error && <p className="text-red-500 text-sm">{error}</p>}

        <p className="text-gray-500 text-xs bg-gray-50 p-3 rounded">
          💡 Tip: Retroactive entries are marked as "Manual" in your log.
        </p>
      </div>
    </Modal>
  )
}
