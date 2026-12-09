import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const mockApiGet = vi.fn()
const mockApiPost = vi.fn()
const mockApiPatch = vi.fn()
const mockShowToast = vi.fn()

vi.mock('../lib/api', () => ({
  api: {
    get: (...args: unknown[]) => mockApiGet(...args),
    post: (...args: unknown[]) => mockApiPost(...args),
    patch: (...args: unknown[]) => mockApiPatch(...args),
  },
}))

vi.mock('../lib/auth', () => ({
  useAuth: () => ({
    profile: {
      id: 'user-owner-1',
      full_name: 'Test Owner',
      role: 'student',
      primary_institution_id: 'inst-1',
    },
  }),
}))

vi.mock('../lib/toast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}))

vi.mock('../components/AppLayout', () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <div data-testid="app-layout">{children}</div>,
}))

vi.mock('../components/LocationPickerMap', () => ({
  LocationPickerMap: () => <div data-testid="location-picker-map" />,
}))

import { ClaimProgressTracker } from '../components/ClaimProgressTracker'
import { ClaimConfirmationModal } from '../components/ClaimConfirmationModal'
import { FoundItemDetailsModal } from '../components/FoundItemDetailsModal'
import { ErrorRetryCard, StatusBadge } from '../components/ui'
import { RecoveryHistoryPage } from '../pages/RecoveryHistoryPage'
import { ReportFoundPage } from '../pages/ReportFoundPage'
import type { FoundItem } from '../types'

describe('Workflow components and status alignment', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders ClaimProgressTracker across stages and cancelled/rejected states', () => {
    const { rerender } = render(
      <ClaimProgressTracker claimStatus="awaiting_verification" recoveryStatus="" />,
    )
    expect(screen.getByText('Stage 2 of 5: Matched')).toBeInTheDocument()

    rerender(<ClaimProgressTracker claimStatus="approved" recoveryStatus="ready_for_collection" />)
    expect(screen.getByText('Stage 4 of 5: Ready for Collection')).toBeInTheDocument()

    rerender(<ClaimProgressTracker claimStatus="approved" recoveryStatus="successfully_recovered" />)
    expect(screen.getByText('Stage 5 of 5: Recovered')).toBeInTheDocument()

    rerender(<ClaimProgressTracker claimStatus="cancelled" />)
    expect(screen.getByRole('status')).toHaveTextContent(/cancelled before submission/i)

    rerender(<ClaimProgressTracker claimStatus="rejected" />)
    expect(screen.getByRole('status')).toHaveTextContent(/not approved/i)
  })

  it('renders consistent StatusBadge labels', () => {
    render(
      <div>
        <StatusBadge status="successfully_recovered" />
        <StatusBadge status="ready_for_collection" />
        <StatusBadge status="awaiting_verification" />
        <StatusBadge status="reported_lost" />
      </div>,
    )
    expect(screen.getByText('Recovered')).toBeInTheDocument()
    expect(screen.getByText('Ready for Collection')).toBeInTheDocument()
    expect(screen.getByText('Ownership Verification')).toBeInTheDocument()
    expect(screen.getByText('Reported Lost')).toBeInTheDocument()
  })

  it('renders ErrorRetryCard alert and invokes retry handler', () => {
    const onRetry = vi.fn()
    render(<ErrorRetryCard message="Backend temporarily unreachable" onRetry={onRetry} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Backend temporarily unreachable')
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('closes ClaimConfirmationModal on Escape key', () => {
    const onCancel = vi.fn()
    const onConfirm = vi.fn()
    render(
      <ClaimConfirmationModal
        open={true}
        itemName="Blue Backpack"
        itemCode="FND-1001"
        loading={false}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('hides claim action in FoundItemDetailsModal when item is recovered or closed', () => {
    const onClose = vi.fn()
    const onStartClaim = vi.fn()
    const baseItem: FoundItem = {
      id: 'found-1',
      found_code: 'FND-2002',
      finder_id: 'user-finder-1',
      institution_id: 'inst-1',
      item_name: 'Leather Wallet',
      category: 'Wallets',
      brand: 'Fossil',
      colour: 'Brown',
      description: 'Brown leather bifold wallet found near library.',
      distinguishing_marks: 'Small scratch on corner',
      found_date: '2026-12-01',
      found_time_approx: '10:00 AM',
      location_name: 'Central Library',
      building_or_zone: 'Reading Hall',
      handover_preference: 'institution_office',
      custody_location: 'Library Helpdesk',
      additional_info: '',
      status: 'searching_for_match',
      cross_institution_searchable: true,
      reported_via: 'web',
      created_at: '2026-12-01T10:00:00Z',
    }

    const { rerender } = render(
      <FoundItemDetailsModal item={baseItem} onClose={onClose} onStartClaim={onStartClaim} />,
    )
    const claimBtn = screen.getByRole('button', { name: /Verify Ownership & Claim/i })
    fireEvent.click(claimBtn)
    expect(onStartClaim).toHaveBeenCalledTimes(1)

    rerender(
      <FoundItemDetailsModal
        item={{ ...baseItem, status: 'successfully_recovered' }}
        onClose={onClose}
        onStartClaim={onStartClaim}
      />,
    )
    expect(screen.queryByRole('button', { name: /Verify Ownership & Claim/i })).not.toBeInTheDocument()
  })
})

describe('RecoveryHistoryPage lifecycle & error handling', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows retryable error state when /api/recovery fails', async () => {
    mockApiGet.mockRejectedValueOnce(new Error('Database timeout'))
    render(
      <MemoryRouter>
        <RecoveryHistoryPage />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('Database timeout')
    expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument()
  })

  it('allows verified owner to confirm physical recovery and shows read-only receipt for completed items', async () => {
    const activeRecord = {
      id: 'rec-active',
      claim_id: 'claim-1',
      status: 'ready_for_collection',
      viewer_role: 'owner',
      can_mark_recovered: true,
      confirmation_code: 'REC-8842',
      collection_location: 'Student Center Lost & Found Desk',
      handover_method: 'institution_office',
      notes: '',
      found_item: { found_code: 'FND-101', item_name: 'Silver Laptop', category: 'Laptops' },
    }
    const completedRecord = {
      id: 'rec-done',
      claim_id: 'claim-2',
      status: 'successfully_recovered',
      viewer_role: 'owner',
      can_mark_recovered: false,
      confirmation_code: 'REC-1100',
      collection_location: 'Library Security Desk',
      recovered_at: '2026-12-02T14:00:00Z',
      recovered_by_label: 'Owner',
      handover_method: 'institution_office',
      notes: '',
      found_item: { found_code: 'FND-099', item_name: 'House Keys', category: 'Keys' },
    }

    mockApiGet.mockResolvedValue([activeRecord, completedRecord])
    mockApiPost.mockResolvedValue({ ok: true })

    render(
      <MemoryRouter>
        <RecoveryHistoryPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Silver Laptop (FND-101)')).toBeInTheDocument()
    expect(screen.getByText('Collection Code: REC-8842')).toBeInTheDocument()
    expect(screen.getByText('House Keys (FND-099)')).toBeInTheDocument()
    // Only the active record shows Schedule / Message; the recovered record exposes Receipt & History instead
    expect(screen.getAllByRole('button', { name: /Schedule \/ Message/i })).toHaveLength(1)
    expect(screen.getByRole('button', { name: /Receipt & History/i })).toBeInTheDocument()

    // Trigger Mark as Recovered flow
    fireEvent.click(screen.getByRole('button', { name: /Mark as Recovered/i }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    const checkbox = screen.getByRole('checkbox')
    fireEvent.click(checkbox)
    fireEvent.change(screen.getByLabelText(/Optional Handover Note/i), {
      target: { value: 'Picked up at Student Center' },
    })

    fireEvent.submit(screen.getByRole('dialog').querySelector('form')!)

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith('/api/recovery/rec-active/confirm-recovered', {
        confirm_physical_receipt: true,
        note: 'Picked up at Student Center',
      })
    })
  })
})

describe('ReportFoundPage custody-dependent validation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockApiGet.mockImplementation((path: string) => {
      if (path === '/api/categories') return Promise.resolve([{ id: 'cat-1', name: 'Bags' }])
      if (path === '/api/institutions') return Promise.resolve([{ id: 'inst-1', name: 'Bestiu University' }])
      return Promise.resolve([])
    })
  })

  it('adapts required custody labels for With Me (Finder) and preserves inputs on validation error', async () => {
    render(
      <MemoryRouter>
        <ReportFoundPage />
      </MemoryRouter>,
    )

    // Wait for institutions load so institution_id is populated
    await waitFor(() => expect(mockApiGet).toHaveBeenCalledWith('/api/institutions'))

    // Default custody is institution_office -> Desk / Room Exact Location *
    expect(screen.getByLabelText(/Desk \/ Room Exact Location \*/i)).toBeInTheDocument()

    // Switch custody option to With Me (Finder)
    fireEvent.click(screen.getByRole('button', { name: /With Me \(Finder\)/i }))

    expect(screen.getByLabelText(/Public Handoff \/ Meetup Location \*/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/Desk \/ Room Exact Location \*/i)).not.toBeInTheDocument()

    // Enter a meetup location, omit safe handoff coordination note -> expect inline validation error preserving text
    const locationInput = screen.getByLabelText(/Public Handoff \/ Meetup Location \*/i)
    fireEvent.change(locationInput, { target: { value: 'Main Library Courtyard' } })

    const form = locationInput.closest('form')!
    fireEvent.submit(form)

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(
        'Please provide a safe handoff coordination note for verified owners.',
        'error',
      )
    })
    expect((screen.getByLabelText(/Public Handoff \/ Meetup Location \*/i) as HTMLInputElement).value).toBe(
      'Main Library Courtyard',
    )
    expect(mockApiPost).not.toHaveBeenCalled()
  })
})
