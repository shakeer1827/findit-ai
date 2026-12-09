import React, { useEffect, useState } from 'react'
import { Battery, Bluetooth, MapPin, Radio } from 'lucide-react'
import { api } from '../lib/api'
import { useToast } from '../lib/toast'
import { AppLayout } from '../components/AppLayout'
import { Button, Card, ConfigWarningBanner, EmptyState, ErrorRetryCard, SkeletonCard, StatusBadge } from '../components/ui'

interface BleDevice {
  id: string
  device_name: string
  tracker_type: string
  associated_item_name: string
  connection_status: string
  is_simulated: boolean
  battery_level?: number | null
  last_seen_location: string
  last_seen_at?: string | null
}

export function BluetoothPage() {
  const { showToast } = useToast()
  const [devices, setDevices] = useState<BleDevice[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [deviceName, setDeviceName] = useState('')
  const [bleId, setBleId] = useState('')
  const [itemName, setItemName] = useState('')
  const [simulated, setSimulated] = useState(true)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const webBleSupported = typeof navigator !== 'undefined' && 'bluetooth' in navigator

  const load = () => {
    setLoading(true)
    setError('')
    api
      .get<BleDevice[]>('/api/bluetooth/devices')
      .then((rows) => setDevices(Array.isArray(rows) ? rows : []))
      .catch((err: unknown) => setError((err as Error).message || 'Could not load Bluetooth trackers.'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
  }, [])

  const registerDevice = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError('')
    setSaving(true)
    try {
      await api.post('/api/bluetooth/devices', {
        device_name: deviceName,
        ble_identifier: bleId,
        associated_item_name: itemName,
        is_simulated: simulated,
      })
      showToast('Bluetooth tracker registered', 'success')
      setDeviceName('')
      setBleId('')
      setItemName('')
      load()
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Could not register tracker'
      setFormError(msg)
      showToast(msg, 'error')
    } finally {
      setSaving(false)
    }
  }

  const scanWebBluetooth = async (deviceId: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const navBle = (navigator as any).bluetooth
    if (!navBle) {
      showToast('Web Bluetooth is not supported in this browser. Use Simulated Ping for demo.', 'info')
      return
    }
    try {
      const bleDev = await navBle.requestDevice({ acceptAllDevices: true })
      await api.post(`/api/bluetooth/devices/${deviceId}/ping`, {
        proximity_label: 'near_web_bluetooth',
        location_name: `Paired locally (${bleDev.name || 'BLE Device'})`,
        is_simulated: false,
      })
      showToast('Live Web Bluetooth detection recorded!', 'success')
      load()
    } catch {
      showToast('Bluetooth scan cancelled or device unavailable.', 'info')
    }
  }

  const simulatePing = async (deviceId: string) => {
    try {
      await api.post(`/api/bluetooth/devices/${deviceId}/ping`, {
        rssi: -62,
        proximity_label: 'nearby (simulated)',
        location_name: 'Central Library Entrance (Simulated BLE Gateway)',
        battery_level: 84,
        is_simulated: true,
      })
      showToast('Simulated BLE detection recorded (clearly marked simulated)', 'info')
      load()
    } catch (err: unknown) {
      showToast((err as Error).message || 'Ping failed', 'error')
    }
  }

  return (
    <AppLayout
      title="Bluetooth & IoT Tracker Dashboard"
      subtitle="Associate BLE tags with belongings. Supports Web Bluetooth where available and clearly labeled simulation mode."
    >
      <div className="space-y-6">
        <ConfigWarningBanner
          title="Browser & Hardware Limitation Notice"
          message={`Web Bluetooth API is ${webBleSupported ? 'detected in this browser (user-initiated scans only — no background tracking)' : 'unavailable in this browser/OS'}. Simulated detections are explicitly tagged as SIMULATED and require physical BLE gateway hardware or a companion mobile app for live campus-wide tracking.`}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-5 p-6">
            <h3 className="text-base font-bold mb-4">Register BLE Tracker</h3>
            <form onSubmit={registerDevice} className="space-y-3.5">
              {formError && (
                <div role="alert" className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
                  {formError}
                </div>
              )}
              <div>
                <label htmlFor="ble-name" className="block text-xs font-medium mb-1">Tracker Name *</label>
                <input
                  id="ble-name"
                  required
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  placeholder="Tracker Name (e.g., Tile Mate #4)"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label htmlFor="ble-id" className="block text-xs font-medium mb-1">Tracker Serial / BLE Tag ID *</label>
                <input
                  id="ble-id"
                  required
                  value={bleId}
                  onChange={(e) => setBleId(e.target.value)}
                  placeholder="Tracker Serial / BLE Tag ID (stored hashed)"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label htmlFor="ble-item" className="block text-xs font-medium mb-1">Attached Item *</label>
                <input
                  id="ble-item"
                  required
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  placeholder="Attached Item (e.g., Keys / Laptop Sleeve)"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm min-h-[42px]"
                />
              </div>
              <label htmlFor="ble-simulated" className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  id="ble-simulated"
                  type="checkbox"
                  checked={simulated}
                  onChange={(e) => setSimulated(e.target.checked)}
                />
                Enable Simulated Demonstration Mode (no physical hardware connected)
              </label>
              <Button type="submit" loading={saving} className="w-full min-h-[44px]">
                <Bluetooth className="h-4 w-4" /> Register Tracker
              </Button>
            </form>
          </Card>

          <div className="lg:col-span-7 space-y-4">
            {loading ? (
              <SkeletonCard />
            ) : error ? (
              <ErrorRetryCard message={error} onRetry={load} />
            ) : devices.length === 0 ? (
              <EmptyState
                icon={Bluetooth}
                title="No Bluetooth trackers registered"
                description="Register a compatible BLE tracker to monitor connection status, battery, and last seen location."
              />
            ) : (
              devices.map((d) => (
                <Card key={d.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold">{d.device_name}</h4>
                      <p className="text-xs text-slate-500">Attached to: {d.associated_item_name}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {d.is_simulated && (
                        <span className="rounded-full bg-amber-100 dark:bg-amber-950/60 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                          SIMULATED
                        </span>
                      )}
                      <StatusBadge status={d.connection_status} />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-4 text-xs text-slate-600 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" /> {d.last_seen_location || 'No location ping yet'}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Battery className="h-3.5 w-3.5" /> {d.battery_level !== null && d.battery_level !== undefined ? `${d.battery_level}%` : 'N/A'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <Button size="sm" variant="outline" onClick={() => scanWebBluetooth(d.id)}>
                      <Bluetooth className="h-3.5 w-3.5" /> Scan Web Bluetooth
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => simulatePing(d.id)}>
                      <Radio className="h-3.5 w-3.5" /> Record Simulated Ping
                    </Button>
                  </div>
                </Card>
              ))
            )}
          </div>
        </div>
      </div>
    </AppLayout>
  )
}
