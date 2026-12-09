import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { Crosshair, MapPin, Search } from 'lucide-react'
import { Button } from './ui'

const CAMPUS_PRESETS = [
  { name: 'Central Library Reading Hall', lat: 12.9718, lng: 77.5948 },
  { name: 'Main Academic Block Atrium', lat: 12.9724, lng: 77.5939 },
  { name: 'Student Cafeteria & Food Court', lat: 12.9709, lng: 77.5955 },
  { name: 'Auditorium & Seminar Complex', lat: 12.9731, lng: 77.5961 },
  { name: 'Sports Ground & Hostel Gate', lat: 12.9698, lng: 77.5932 },
]

export function LocationPickerMap({
  locationName,
  latitude,
  longitude,
  onChange,
}: {
  locationName: string
  latitude: number | null
  longitude: number | null
  onChange: (data: { locationName: string; latitude: number | null; longitude: number | null }) => void
}) {
  const mapEl = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const markerRef = useRef<L.CircleMarker | null>(null)
  const [presetFilter, setPresetFilter] = useState('')
  const [gpsStatus, setGpsStatus] = useState('')

  useEffect(() => {
    if (!mapEl.current || mapRef.current) return
    const initLat = latitude ?? 12.9716
    const initLng = longitude ?? 77.5946

    const map = L.map(mapEl.current).setView([initLat, initLng], 15)
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map)

    const marker = L.circleMarker([initLat, initLng], {
      radius: 9,
      color: '#4338ca',
      fillColor: '#4f46e5',
      fillOpacity: 0.85,
      weight: 2,
    }).addTo(map)

    map.on('click', (e: L.LeafletMouseEvent) => {
      const { lat, lng } = e.latlng
      marker.setLatLng([lat, lng])
      onChange({
        locationName: locationName || `Pinned Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
        latitude: Number(lat.toFixed(6)),
        longitude: Number(lng.toFixed(6)),
      })
    })

    mapRef.current = map
    markerRef.current = marker

    return () => {
      map.remove()
      mapRef.current = null
      markerRef.current = null
    }
  }, [])

  useEffect(() => {
    if (mapRef.current && markerRef.current && latitude !== null && longitude !== null) {
      markerRef.current.setLatLng([latitude, longitude])
      mapRef.current.panTo([latitude, longitude])
    }
  }, [latitude, longitude])

  const requestGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('GPS is not supported by your browser. Please select on the map or enter manually.')
      return
    }
    setGpsStatus('Requesting location permission...')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6))
        const lng = Number(pos.coords.longitude.toFixed(6))
        onChange({
          locationName: locationName || 'Current GPS Location',
          latitude: lat,
          longitude: lng,
        })
        setGpsStatus(`GPS captured (${lat.toFixed(4)}, ${lng.toFixed(4)}).`)
      },
      () => {
        setGpsStatus('GPS permission denied or unavailable. Select a spot on the map or type a location.')
      },
      { enableHighAccuracy: false, timeout: 7000 },
    )
  }

  const filteredPresets = CAMPUS_PRESETS.filter((p) =>
    p.name.toLowerCase().includes(presetFilter.toLowerCase()),
  )

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 bg-slate-50/70 dark:bg-slate-900/50">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <label htmlFor="spot-filter-input" className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
          <MapPin className="h-4 w-4 text-brand-600" />
          Location Selector (Map Pin, Searchable Spot, or Manual Entry)
        </label>
        <Button type="button" variant="outline" size="sm" onClick={requestGps} className="min-h-[44px] sm:min-h-[36px]">
          <Crosshair className="h-3.5 w-3.5" />
          Use Current GPS (One-Time)
        </Button>
      </div>

      {gpsStatus && (
        <p className="text-xs text-slate-600 dark:text-slate-400" role="status" aria-live="polite">
          {gpsStatus}
        </p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="space-y-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-3.5" />
            <input
              id="spot-filter-input"
              type="text"
              value={presetFilter}
              onChange={(e) => setPresetFilter(e.target.value)}
              placeholder="Filter common campus spots..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 py-2.5 text-xs min-h-[42px]"
            />
          </div>
          <div className="max-h-40 overflow-y-auto space-y-1" role="list" aria-label="Campus preset locations">
            {filteredPresets.map((p) => (
              <button
                key={p.name}
                type="button"
                onClick={() => onChange({ locationName: p.name, latitude: p.lat, longitude: p.lng })}
                className="w-full text-left rounded-lg px-2.5 py-2 text-xs min-h-[40px] sm:min-h-0 hover:bg-brand-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border border-transparent hover:border-brand-200 focus:outline-none focus:ring-2 focus:ring-brand-500"
              >
                {p.name}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-500">
            Coordinates:{' '}
            {latitude !== null && longitude !== null
              ? `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`
              : 'Tap or click map to drop pin (optional)'}
          </p>
        </div>

        <div
          ref={mapEl}
          role="region"
          aria-label="Interactive campus map — click or tap to select coordinates"
          className="h-56 sm:h-48 w-full rounded-xl border border-slate-200 dark:border-slate-700"
        />
      </div>
    </div>
  )
}
