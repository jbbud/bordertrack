/**
 * Map Generation View Component
 * Visualize travel data on interactive maps with animation
 */

import { useState } from 'react'
import { Card } from '../ui'
import { MapVisualization } from './MapVisualization'

export function MapGenerationView() {
  const currentYear = new Date().getFullYear()
  const [selectedYear, setSelectedYear] = useState(currentYear)

  // Get available years (we'll need to implement this properly later)
  const availableYears = [2024, 2025, 2026] // Placeholder

  return (
    <div className="space-y-4">
      {/* Year Selection for Visualization */}
      <Card>
        <h3 className="text-lg font-semibold text-gray-900 mb-4">Select Year to Visualize</h3>
        <div className="flex gap-2">
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(parseInt(e.target.value))}
            className="flex-1 px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {availableYears.map(year => (
              <option key={year} value={year}>{year}</option>
            ))}
          </select>
        </div>
        <p className="text-sm text-gray-600 mt-2">
          Visualize travel routes for {selectedYear}
        </p>
      </Card>

      {/* Map Visualization */}
      <MapVisualization selectedYear={selectedYear} />
    </div>
  )
}