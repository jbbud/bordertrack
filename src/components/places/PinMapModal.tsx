/**
 * Pin Map Modal
 * A small map with a draggable pin for placing or correcting a location.
 * Tap the map or drag the pin; exact coordinates can still be typed.
 */

import { useEffect, useMemo, useState } from 'react'
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import { Modal } from '../ui'

type Coord = [number, number]

const PIN_ICON = L.divIcon({
  className: '',
  html: '<div style="width:22px;height:22px;border-radius:50% 50% 50% 0;background:#2563eb;border:3px solid white;box-shadow:0 1px 4px rgba(0,0,0,.4);transform:rotate(-45deg)"></div>',
  iconSize: [22, 22],
  iconAnchor: [11, 22],
})

const WORLD_VIEW: Coord = [39.5, -98.35]

interface PinMapModalProps {
  isOpen: boolean
  title: string
  initialCoords?: Coord
  fallbackCenter?: Coord
  note?: string
  confirmText?: string
  onSave: (coords: Coord) => void | Promise<void>
  onClose: () => void
}

export function PinMapModal(props: PinMapModalProps) {
  // Mount the body only while open so the map measures its container correctly.
  if (!props.isOpen) return null
  return <PinMapModalBody {...props} />
}

function PinMapModalBody({
  title,
  initialCoords,
  fallbackCenter,
  note,
  confirmText = 'Save pin',
  onSave,
  onClose,
}: PinMapModalProps) {
  const [pin, setPin] = useState<Coord | undefined>(initialCoords)
  const [latText, setLatText] = useState(initialCoords ? initialCoords[0].toFixed(6) : '')
  const [lngText, setLngText] = useState(initialCoords ? initialCoords[1].toFixed(6) : '')
  const [isSaving, setIsSaving] = useState(false)

  const center = initialCoords || fallbackCenter || WORLD_VIEW
  const zoom = initialCoords ? 15 : fallbackCenter ? 7 : 3

  const movePin = (coords: Coord) => {
    setPin(coords)
    setLatText(coords[0].toFixed(6))
    setLngText(coords[1].toFixed(6))
  }

  const handleTypedCoord = (latValue: string, lngValue: string) => {
    setLatText(latValue)
    setLngText(lngValue)
    const lat = parseFloat(latValue)
    const lng = parseFloat(lngValue)
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      setPin([lat, lng])
    }
  }

  const handleSave = async () => {
    if (!pin) return
    setIsSaving(true)
    try {
      await onSave(pin)
      onClose()
    } finally {
      setIsSaving(false)
    }
  }

  const markerHandlers = useMemo(() => ({
    dragend(event: L.LeafletEvent) {
      const { lat, lng } = (event.target as L.Marker).getLatLng()
      movePin([lat, lng])
    },
  }), [])

  return (
    <Modal
      isOpen
      title={title}
      onClose={onClose}
      onConfirm={pin ? handleSave : undefined}
      confirmText={confirmText}
      isConfirming={isSaving}
      size="lg"
    >
      <p className="mb-2 text-sm text-gray-600">
        {pin ? 'Drag the pin, or tap the map to move it.' : 'Tap the map to drop a pin.'}
      </p>
      <div className="h-72 overflow-hidden rounded-lg border border-gray-300">
        <MapContainer center={center} zoom={zoom} style={{ height: '100%', width: '100%' }}>
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          />
          <MapClickHandler onClick={movePin} />
          <FollowPin pin={pin} />
          {pin && <Marker position={pin} icon={PIN_ICON} draggable eventHandlers={markerHandlers} />}
        </MapContainer>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className="text-xs text-gray-600">
          Latitude
          <input
            type="number"
            step="0.000001"
            value={latText}
            onChange={event => handleTypedCoord(event.target.value, lngText)}
            className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1 text-sm"
          />
        </label>
        <label className="text-xs text-gray-600">
          Longitude
          <input
            type="number"
            step="0.000001"
            value={lngText}
            onChange={event => handleTypedCoord(latText, event.target.value)}
            className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1 text-sm"
          />
        </label>
      </div>
      {note && <p className="mt-3 rounded bg-amber-50 p-2 text-xs text-amber-800">{note}</p>}
    </Modal>
  )
}

function MapClickHandler({ onClick }: { onClick: (coords: Coord) => void }) {
  useMapEvents({
    click(event) {
      onClick([event.latlng.lat, event.latlng.lng])
    },
  })
  return null
}

/** Keeps a typed-in pin on screen without fighting the user's own panning. */
function FollowPin({ pin }: { pin?: Coord }) {
  const map = useMap()
  useEffect(() => {
    if (pin && !map.getBounds().contains(pin)) {
      map.panTo(pin)
    }
  }, [map, pin])
  return null
}
