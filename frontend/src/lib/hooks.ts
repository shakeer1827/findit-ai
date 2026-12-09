import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from './api'
import { useToast } from './toast'
import type { Institution, ItemCategory } from '../types'

/**
 * Subscribe to the Escape key while a modal or dialog is open.
 */
export function useEscapeKey(active: boolean, onEscape: () => void) {
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onEscape()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, onEscape])
}

/**
 * Shared loader for active item categories and verified participating institutions.
 */
export function useReferenceData({ includeCategories = true }: { includeCategories?: boolean } = {}) {
  const [categories, setCategories] = useState<ItemCategory[]>([])
  const [institutions, setInstitutions] = useState<Institution[]>([])
  const [refError, setRefError] = useState<string | null>(null)

  const reloadReferenceData = useCallback(() => {
    setRefError(null)
    Promise.all([
      includeCategories ? api.get<ItemCategory[]>('/api/categories') : Promise.resolve([]),
      api.get<Institution[]>('/api/institutions'),
    ])
      .then(([cats, insts]) => {
        if (includeCategories) setCategories(Array.isArray(cats) ? cats : [])
        setInstitutions(Array.isArray(insts) ? insts : [])
      })
      .catch((err: unknown) => {
        setRefError((err as Error)?.message || 'Could not load categories or institutions.')
      })
  }, [includeCategories])

  useEffect(() => {
    reloadReferenceData()
  }, [reloadReferenceData])

  return { categories, institutions, refError, reloadReferenceData }
}

export interface PendingClaimTarget {
  foundItemId: string
  lostItemId?: string
  matchId?: string
  itemName: string
  itemCode?: string
}

/**
 * Shared confirmation modal + claim creation workflow used across Search, Matches, Image Matching, and Map.
 */
export function useStartClaim() {
  const { showToast } = useToast()
  const navigate = useNavigate()
  const [pendingClaim, setPendingClaim] = useState<PendingClaimTarget | null>(null)
  const [creatingClaim, setCreatingClaim] = useState(false)

  const cancelPendingClaim = useCallback(() => {
    if (!creatingClaim) setPendingClaim(null)
  }, [creatingClaim])

  const confirmStartClaim = useCallback(async () => {
    if (!pendingClaim) return
    setCreatingClaim(true)
    try {
      const res = await api.post<{ claim: { id: string } }>('/api/verification/claims', {
        found_item_id: pendingClaim.foundItemId,
        lost_item_id: pendingClaim.lostItemId,
        match_id: pendingClaim.matchId,
      })
      showToast('Ownership verification session started', 'success')
      setPendingClaim(null)
      navigate(`/verification?claim=${res.claim.id}`)
    } catch (err: unknown) {
      showToast((err as Error).message || 'Could not start claim', 'error')
    } finally {
      setCreatingClaim(false)
    }
  }, [pendingClaim, navigate, showToast])

  return {
    pendingClaim,
    setPendingClaim,
    creatingClaim,
    cancelPendingClaim,
    confirmStartClaim,
  }
}
