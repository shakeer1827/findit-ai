import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import L from 'leaflet'
import { Eye, MapPin, ShieldCheck } from 'lucide-react'
import { api } from '../lib/api'
import { useToast } from '../lib/toast'
import type { FoundItem } from '../types'
import { AppLayout } from '../components/AppLayout'
import { ClaimConfirmationModal } from '../components/ClaimConfirmationModal'
import { FoundItemDetailsModal, type PublicFoundItemView } from '../components/FoundItemDetailsModal'
import { Button, Card, EmptyState, ErrorRetryCard, SkeletonCard, StatusBadge } from '../components/ui'

type MapItem = PublicFoundItemView & Partial<FoundItem> & {
  item_type: 'lost' | 'found'
  lost_date?: string
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function MapPage() {
  const { showToast } = useToast()
  const navigate = useNavigate()
  const mapEl = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const [items, setItems] = useState<MapItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filterType, setFilterType] = useState<'all' | 'lost' | 'found'>('all')
  const [selectedDetails, setSelectedDetails] = useState<PublicFoundItemView | null>(null)
  const [pendingClaimItem, setPendingClaimItem] = useState<PublicFoundItemView | null>(null)
  const [creatingClaim, setCreatingClaim] = useState(false)

  const loadMapItems = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.get<{ results: MapItem[] }>('/api/search?item_type=all')
      setItems(Array.isArray(res?.results) ? res.results : [])
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Could not load map locations'
      setError(msg)
      showToast(msg, 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadMapItems()
  }, [])

  useEffect(() => {
    if (!mapEl.current || loading || error) return
    if (mapRef.current) {
      mapRef.current.remove()
      mapRef.current = null
    }
    const visible = items.filter(
      (i) => (filterType === 'all' || i.item_type === filterType) && i.latitude != null && i.longitude != null,
    )
    const center: [number, number] =
      visible.length > 0 ? [visible[0].latitude!, visible[0].longitude!] : [12.9716, 77.5946]

    const map = L.map(mapEl.current).setView(center, 14)
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map)

    visible.forEach((item) => {
      const color = item.item_type === 'lost' ? '#e11d48' : '#059669'
      const heldLine =
        item.item_type === 'found' && item.held_where_label
          ? `<br/><span>${escapeHtml(item.held_where_label)}</span>`
          : ''
      L.circleMarker([item.latitude!, item.longitude!], {
        radius: 8,
        color,
        fillColor: color,
        fillOpacity: 0.85,
        weight: 2,
      })
        .addTo(map)
        .bindPopup(
          `<strong>${escapeHtml(item.item_type.toUpperCase())}: ${escapeHtml(item.item_name)}</strong><br/>${escapeHtml(item.category)}${item.colour ? ` • ${escapeHtml(item.colour)}` : ''}<br/>${escapeHtml(item.location_name)}${heldLine}`,
        )
    })

    mapRef.current = map
    return () => {
      map.remove()
      mapRef.current = null
    }
  }, [items, filterType, loading, error])

  const confirmStartClaim = async () => {
    if (!pendingClaimItem) return
    setCreatingClaim(true)
    try {
      const res = await api.post<{ claim: { id: string } }>('/api/verification/claims', {
        found_item_id: pendingClaimItem.id,
      })
      showToast('Ownership verification session started', 'success')
      setPendingClaimItem(null)
      navigate(`/verification?claim=${res.claim.id}`)
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not start claim', 'error')
    } finally {
      setCreatingClaim(false)
    }
  }

  const pinnedItems = items.filter((i) => filterType === 'all' || i.item_type === filterType)

  return (
    <AppLayout
      title="Interactive Location Intelligence Map"
      subtitle="Explore reported lost (red) and found (green) items across campuses and start ownership verification directly."
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter map item type">
          {(['all', 'lost', 'found'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilterType(t)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold capitalize border min-h-[40px] ${
                filterType === t
                  ? 'bg-brand-600 text-white border-brand-600'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
              }`}
            >
              {t} items
            </button>
          ))}
        </div>

        {loading ? (
          <div className="space-y-4">
            <SkeletonCard />
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              <SkeletonCard />
              <SkeletonCard />
              <SkeletonCard />
            </div>
          </div>
        ) : error ? (
          <ErrorRetryCard message={error} onRetry={loadMapItems} />
        ) : pinnedItems.length === 0 ? (
          <EmptyState
            icon={MapPin}
            title="No items found for this map filter"
            description="Switch filters above or report an item to see locations on the campus map."
            action={
              filterType !== 'all' ? (
                <Button size="sm" variant="outline" onClick={() => setFilterType('all')}>
                  Show All Items
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-4 panel-enter">
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 bg-midnight-900 text-slate-200 px-4 py-2.5 text-xs">
                <span className="font-semibold text-white flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 text-emerald-400" />
                  Campus &amp; Public Hub Pin Map ({pinnedItems.length} pinned item{pinnedItems.length === 1 ? '' : 's'})
                </span>
                <div className="flex flex-wrap items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="pin-pulse-ring absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
                    </span>
                    Lost Item
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="pin-pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
                    </span>
                    Found Item
                  </span>
                </div>
              </div>
              <div className="p-3">
                <div ref={mapEl} role="region" aria-label="Interactive lost and found campus map" className="h-[360px] sm:h-[420px] w-full rounded-xl" />
              </div>
            </Card>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {pinnedItems.slice(0, 12).map((i) => (
                <Card key={`${i.item_type}-${i.id}`} hover className="p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className={`font-bold uppercase ${i.item_type === 'found' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        {i.item_type} {i.found_code ? `• ${i.found_code}` : ''}
                      </span>
                      <StatusBadge status={i.status} />
                    </div>
                    <p className="text-sm font-semibold">{i.item_name}</p>
                    <p className="text-slate-500">
                      {i.category} {i.colour ? `• ${i.colour}` : ''} {i.brand ? `• ${i.brand}` : ''}
                    </p>
                    <p className="text-slate-600 dark:text-slate-400">
                      {i.location_name}{i.building_or_zone ? ` (${i.building_or_zone})` : ''} • {i.found_date || i.lost_date}
                    </p>
                    {i.description && (
                      <p className="text-slate-700 dark:text-slate-300 line-clamp-2">{i.description}</p>
                    )}
                    {i.item_type === 'found' && (
                      <p className="text-[11px] rounded-lg bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1.5 text-slate-600 dark:text-slate-300">
                        <strong>Held:</strong> {i.held_where_label || 'Institution Lost & Found Office'}
                      </p>
                    )}
                  </div>

                  {i.item_type === 'found' && (
                    <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <Button size="sm" variant="ghost" className="flex-1" onClick={() => setSelectedDetails(i)}>
                        <Eye className="h-3.5 w-3.5" /> Details
                      </Button>
                      {i.status !== 'successfully_recovered' && i.status !== 'closed' && (
                        <Button size="sm" variant="outline" className="flex-1" onClick={() => setPendingClaimItem(i)}>
                          <ShieldCheck className="h-3.5 w-3.5" /> Claim
                        </Button>
                      )}
                    </div>
                  )}
                </Card>
              ))}
            </div>
          </div>
        )}
      </div>

      <FoundItemDetailsModal
        item={selectedDetails}
        onClose={() => setSelectedDetails(null)}
        onStartClaim={(item) => {
          setSelectedDetails(null)
          setPendingClaimItem(item)
        }}
      />

      <ClaimConfirmationModal
        open={Boolean(pendingClaimItem)}
        itemName={pendingClaimItem?.item_name || ''}
        itemCode={pendingClaimItem?.found_code}
        loading={creatingClaim}
        onConfirm={confirmStartClaim}
        onCancel={() => !creatingClaim && setPendingClaimItem(null)}
      />
    </AppLayout>
  )
}
