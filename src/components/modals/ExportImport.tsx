/**
 * Export/Import Modal
 * Allows users to backup and restore their travel data
 */

import { useState, useRef } from 'react'
import { Modal, Button } from '../ui'
import { useTravel } from '../../context/TravelContext'
import { TravelEntry, MappingMetadata, YearMetadata, SavedPlace } from '../../types/travel'
import { seedPlacesFromPrepData } from '../../utils/places'

interface ExportImportModalProps {
  isOpen: boolean
  onClose: () => void
}

export function ExportImportModal({ isOpen, onClose }: ExportImportModalProps) {
  const { entries, refreshEntries } = useTravel()
  const [isExporting, setIsExporting] = useState(false)
  const [isImporting, setIsImporting] = useState(false)
  const [importError, setImportError] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleExport = async () => {
    setIsExporting(true)
    try {
      const { getAllMappingMetadata, getAllYearMetadata, getAllPlaces } = await import('../../db/schema')
      const [mappingMetadata, yearMetadata, places] = await Promise.all([
        getAllMappingMetadata(),
        getAllYearMetadata(),
        getAllPlaces(),
      ])

      const exportData = {
        version: '1.1',
        exportedAt: new Date().toISOString(),
        entries: entries,
        mappingMetadata,
        yearMetadata,
        places,
        metadata: {
          totalEntries: entries.length,
          mappedEntries: mappingMetadata.length,
          yearMetadataCount: yearMetadata.length,
          placeCount: places.length,
          app: 'BorderTrack',
        },
      }

      const blob = new Blob([JSON.stringify(exportData, null, 2)], {
        type: 'application/json',
      })

      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `bordertrack-backup-${new Date().toISOString().split('T')[0]}.json`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)

      onClose()
    } catch (error) {
      console.error('Export failed:', error)
      alert('Failed to export data. Please try again.')
    } finally {
      setIsExporting(false)
    }
  }

  const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return

    setIsImporting(true)
    setImportError('')

    try {
      const text = await file.text()
      const importData = JSON.parse(text)

      // Validate import data structure
      if (!importData.entries || !Array.isArray(importData.entries)) {
        throw new Error('Invalid backup file format')
      }

      const mappingMetadata: MappingMetadata[] = Array.isArray(importData.mappingMetadata)
        ? importData.mappingMetadata
        : []

      const yearMetadata: YearMetadata[] = Array.isArray(importData.yearMetadata)
        ? importData.yearMetadata
        : []

      const places: SavedPlace[] = Array.isArray(importData.places)
        ? importData.places.filter((place: SavedPlace) => (
          place.id && place.name && Array.isArray(place.coords) && place.coords.length === 2
        ))
        : []

      // Validate each entry
      const validEntries: TravelEntry[] = []
      for (const entry of importData.entries) {
        if (
          entry.id &&
          entry.timestamp &&
          entry.location &&
          entry.location.country &&
          entry.type &&
          (entry.type === 'BorderCross' || entry.type === 'ManualAdjustment')
        ) {
          validEntries.push(entry)
        }
      }

      if (validEntries.length === 0) {
        throw new Error('No valid entries found in backup file')
      }

      // Confirm import
      const confirmed = window.confirm(
        `Import ${validEntries.length} entries? This will replace all existing data, including map metadata.`
      )

      if (!confirmed) {
        setIsImporting(false)
        return
      }

      const validMetadata = mappingMetadata
        .filter(metadata => metadata.entryId && metadata.travelMethod && metadata.coords)
        .map(metadata => {
          const { confidence: _confidence, ...cleanMetadata } =
            metadata as MappingMetadata & { confidence?: unknown }
          return cleanMetadata
        })
      const validYearMetadata = yearMetadata.filter(yearMeta => typeof yearMeta.year === 'number')

      // Backups from before saved places (v1.0) get places seeded from their
      // typed addresses, the same way the database upgrade does.
      let placesToImport = places
      let metadataToImport = validMetadata
      let yearMetadataToImport = validYearMetadata
      if (!Array.isArray(importData.places)) {
        const seeded = seedPlacesFromPrepData({
          entries: validEntries,
          metadata: validMetadata,
          yearMetadata: validYearMetadata,
        })
        const seededMetadata = new Map(seeded.metadata.map(item => [item.entryId, item]))
        const seededYears = new Map(seeded.yearMetadata.map(item => [item.year, item]))
        placesToImport = seeded.places
        metadataToImport = validMetadata.map(item => seededMetadata.get(item.entryId) || item)
        yearMetadataToImport = validYearMetadata.map(item => seededYears.get(item.year) || item)
      }

      // Replace everything in one transaction so a failed import leaves the old data intact
      const { db } = await import('../../db/schema')
      await db.transaction('rw', [db.entries, db.mappingMetadata, db.yearMetadata, db.places], async () => {
        await db.entries.clear()
        await db.mappingMetadata.clear()
        await db.yearMetadata.clear()
        await db.places.clear()
        await db.entries.bulkAdd(validEntries)
        await db.mappingMetadata.bulkPut(metadataToImport)
        await db.yearMetadata.bulkPut(yearMetadataToImport)
        await db.places.bulkPut(placesToImport)
      })

      await refreshEntries()
      alert(`Successfully imported ${validEntries.length} entries!`)
      onClose()
    } catch (error) {
      console.error('Import failed:', error)
      setImportError(error instanceof Error ? error.message : 'Import failed')
    } finally {
      setIsImporting(false)
      // Reset file input
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }
  }

  const handleImportClick = () => {
    fileInputRef.current?.click()
  }

  return (
    <Modal
      isOpen={isOpen}
      title="Backup & Restore"
      onClose={onClose}
      size="md"
    >
      <div className="space-y-6">
        {/* Export Section */}
        <div className="border-b pb-4">
          <h3 className="text-lg font-semibold text-gray-900 mb-2">Export Data</h3>
          <p className="text-sm text-gray-600 mb-4">
            Download a backup of your travel data as a JSON file. Save this file
            to keep your data safe.
          </p>
          <Button
            variant="primary"
            onClick={handleExport}
            isLoading={isExporting}
            disabled={entries.length === 0}
          >
            {isExporting ? 'Exporting...' : 'Download Backup'}
          </Button>
          {entries.length === 0 && (
            <p className="text-sm text-gray-500 mt-2">
              No data to export yet. Log some border crossings first!
            </p>
          )}
        </div>

        {/* Import Section */}
        <div>
          <h3 className="text-lg font-semibold text-gray-900 mb-2">Import Data</h3>
          <p className="text-sm text-gray-600 mb-4">
            Restore your travel data from a backup file. This will replace all
            existing data.
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            onChange={handleImport}
            className="hidden"
          />
          <Button
            variant="secondary"
            onClick={handleImportClick}
            isLoading={isImporting}
          >
            {isImporting ? 'Importing...' : 'Choose Backup File'}
          </Button>
          {importError && (
            <p className="text-red-500 text-sm mt-2">{importError}</p>
          )}
        </div>

        {/* Warning */}
        <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4">
          <p className="text-sm text-yellow-800">
            <strong>⚠️ Important:</strong> Import will replace all existing data.
            Make sure to export first if you want to keep your current data.
          </p>
        </div>
      </div>
    </Modal>
  )
}
