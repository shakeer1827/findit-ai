export type UserRole = 'student_user' | 'finder' | 'institution_admin' | 'super_admin'

export interface Institution {
  id: string
  name: string
  code: string
  institution_type: string
  domain?: string
  city: string
  state: string
  country: string
  address: string
  latitude?: number | null
  longitude?: number | null
  contact_office_name: string
  contact_office_email?: string | null
  is_verified: boolean
  allow_cross_institution_matching: boolean
}

export interface UserProfile {
  id: string
  full_name: string
  email: string
  phone?: string | null
  role: UserRole
  primary_institution_id?: string | null
  avatar_url?: string | null
  theme_preference: 'light' | 'dark' | 'system'
  notification_preferences?: Record<string, boolean>
  institution?: Institution | null
}

export interface ItemCategory {
  id: string
  slug: string
  name: string
  icon_name: string
  description: string
}

export interface ItemImage {
  id: string
  storage_path: string
  url: string
  dominant_colors?: { color: string; ratio: number }[]
  embedding_model?: string
}

export interface LostItem {
  id: string
  report_code: string
  user_id: string
  institution_id: string
  item_name: string
  category: string
  brand: string
  colour: string
  description: string
  distinguishing_marks: string
  lost_date: string
  lost_time_approx: string
  location_name: string
  building_or_zone: string
  latitude?: number | null
  longitude?: number | null
  additional_info: string
  cross_institution_searchable: boolean
  reported_via: string
  status: string
  created_at: string
  images?: ItemImage[]
}

export interface CustodyDetails {
  custody_holder_type: 'with_finder' | 'police_station' | 'institution_office'
  custody_holder_name?: string
  custody_location: string
  custody_contact?: string
  custody_latitude?: number | null
  custody_longitude?: number | null
}

export interface FoundItem {
  id: string
  found_code: string
  finder_id?: string
  institution_id: string
  institution?: { id: string; name: string; city?: string } | null
  item_name: string
  category: string
  brand: string
  colour: string
  description: string
  distinguishing_marks: string
  found_date: string
  found_time_approx: string
  location_name: string
  building_or_zone: string
  latitude?: number | null
  longitude?: number | null
  handover_preference: 'institution_office' | 'authorized_staff' | 'arrange_collection' | 'secure_channel'
  custody_holder_type?: 'with_finder' | 'police_station' | 'institution_office'
  held_where_label?: string
  safe_pickup_location?: string
  custody_location: string
  additional_info: string
  cross_institution_searchable: boolean
  reported_via: string
  status: string
  created_at: string
  images?: ItemImage[]
  custody_details?: CustodyDetails | null
}

export interface PotentialMatch {
  id: string
  lost_item_id: string
  found_item_id: string
  overall_score: number
  match_tier: 'strong_potential' | 'possible' | 'low_confidence'
  signal_breakdown: {
    image?: number | null
    description?: number
    attributes?: number
    location?: number
    datetime?: number
    image_method?: string
    models_used?: string[]
    unavailable_components?: string[]
  }
  matching_reasons: string[]
  conflicting_flags: string[]
  explanation: string
  status: string
  details_unlocked?: boolean
  is_verified_owner?: boolean
  lost_item?: Partial<LostItem>
  found_item?: Partial<FoundItem>
}

export interface AgentStepLog {
  agent_name: string
  status: 'completed' | 'degraded' | 'failed' | 'running'
  duration_ms: number
  summary: Record<string, unknown>
  error_message: string
}

export interface NotificationItem {
  id: string
  notification_type: string
  title: string
  message: string
  link_path: string
  is_read: boolean
  email_status: string
  created_at: string
  is_historical?: boolean
  resolved_status?: string
}

export interface PlatformCapabilities {
  supabase_configured: boolean
  gemini_configured: boolean
  email_configured: boolean
  image_ai: {
    opencv_available: boolean
    openclip_available: boolean
    gemini_vision_available?: boolean
    embedding_model: string | null
    status: string
  }
  voice_ai: {
    server_whisper_available: boolean
    gemini_extraction_available: boolean
    supported_languages: string[]
    client_web_speech_supported: boolean
  }
  cctv_ai: {
    opencv_available: boolean
    yolo_available: boolean
    facial_recognition_enabled: boolean
    mode: string
  }
}
