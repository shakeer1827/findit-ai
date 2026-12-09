from datetime import date, datetime
import re
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field, model_validator

from app.core.privacy import contains_explicit_secret

_PUBLIC_AND_NOTE_FIELDS = (
    "item_name",
    "brand",
    "colour",
    "description",
    "distinguishing_marks",
    "location_name",
    "building_or_zone",
    "additional_info",
    "private_verification_notes",
    "custody_location",
    "custody_contact",
)


def _assert_no_secrets(model_obj: BaseModel) -> None:
    for field in _PUBLIC_AND_NOTE_FIELDS:
        val = getattr(model_obj, field, None)
        if isinstance(val, str) and contains_explicit_secret(val):
            raise ValueError(
                "Never enter passwords, PINs, lock codes, CVVs, or full payment/government ID numbers."
            )


class LostItemCreate(BaseModel):
    item_name: str = Field(..., min_length=2, max_length=160)
    category: str = Field(..., min_length=2, max_length=100)
    brand: str = Field(default="", max_length=100)
    colour: str = Field(default="", max_length=80)
    description: str = Field(..., min_length=5, max_length=2000)
    distinguishing_marks: str = Field(default="", max_length=1000)
    lost_date: date
    lost_time_approx: str = Field(default="", max_length=60)
    location_name: str = Field(..., min_length=2, max_length=250)
    building_or_zone: str = Field(default="", max_length=150)
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    institution_id: str
    additional_info: str = Field(default="", max_length=1500)
    private_verification_notes: str = Field(default="", max_length=1500)
    cross_institution_searchable: bool = True
    reported_via: Literal["web", "voice", "kiosk", "qr"] = "web"

    @model_validator(mode="after")
    def reject_secrets(self) -> "LostItemCreate":
        _assert_no_secrets(self)
        return self


class LostItemUpdate(BaseModel):
    item_name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    category: Optional[str] = None
    brand: Optional[str] = None
    colour: Optional[str] = None
    description: Optional[str] = None
    distinguishing_marks: Optional[str] = None
    lost_date: Optional[date] = None
    lost_time_approx: Optional[str] = None
    location_name: Optional[str] = None
    building_or_zone: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    additional_info: Optional[str] = None
    status: Optional[str] = None
    close_reason: Optional[str] = Field(default=None, max_length=500)
    cross_institution_searchable: Optional[bool] = None

    @model_validator(mode="after")
    def reject_secrets(self) -> "LostItemUpdate":
        _assert_no_secrets(self)
        return self


class FoundItemCreate(BaseModel):
    item_name: str = Field(..., min_length=2, max_length=160)
    category: str = Field(..., min_length=2, max_length=100)
    brand: str = Field(default="", max_length=100)
    colour: str = Field(default="", max_length=80)
    description: str = Field(..., min_length=5, max_length=2000)
    distinguishing_marks: str = Field(default="", max_length=1000)
    found_date: date
    found_time_approx: str = Field(default="", max_length=60)
    location_name: str = Field(..., min_length=2, max_length=250)
    building_or_zone: str = Field(default="", max_length=150)
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    institution_id: str
    handover_preference: Literal[
        "institution_office", "authorized_staff", "arrange_collection", "secure_channel"
    ] = "institution_office"
    custody_location: str = Field(..., min_length=2, max_length=250)
    custody_holder_type: Literal["with_finder", "police_station", "institution_office"] = "institution_office"
    custody_holder_name: str = Field(default="", max_length=160)
    custody_contact: str = Field(default="", max_length=250)
    custody_latitude: Optional[float] = None
    custody_longitude: Optional[float] = None
    additional_info: str = Field(default="", max_length=1500)
    cross_institution_searchable: bool = True
    reported_via: Literal["web", "voice", "kiosk", "qr", "cctv"] = "web"

    @model_validator(mode="after")
    def validate_custody_fields(self) -> "FoundItemCreate":
        _assert_no_secrets(self)
        loc = (self.custody_location or "").strip()
        holder = (self.custody_holder_name or "").strip()
        contact = (self.custody_contact or "").strip()
        if self.custody_holder_type == "with_finder":
            if len(loc) < 2:
                raise ValueError("Please provide a suitable public handoff location for 'With Me (Finder)'.")
            if len(contact) < 2:
                raise ValueError("Please provide a safe coordination note for verified owners.")
        elif self.custody_holder_type == "police_station":
            if len(holder) < 2:
                raise ValueError("Police Station Name is required when handed to a police station.")
            if len(loc) < 2:
                raise ValueError("Police Station Address / Location is required.")
        else:
            if len(loc) < 2:
                raise ValueError("Desk / Room Exact Location is required for desk-held items.")
        return self


class FoundItemUpdate(BaseModel):
    item_name: Optional[str] = None
    category: Optional[str] = None
    brand: Optional[str] = None
    colour: Optional[str] = None
    description: Optional[str] = None
    distinguishing_marks: Optional[str] = None
    location_name: Optional[str] = None
    handover_preference: Optional[str] = None
    custody_location: Optional[str] = None
    status: Optional[str] = None
    close_reason: Optional[str] = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def reject_secrets(self) -> "FoundItemUpdate":
        _assert_no_secrets(self)
        return self


class HandoffScheduleRequest(BaseModel):
    public_meetup_point: str = Field(..., min_length=3, max_length=250)
    scheduled_at: datetime
    coordination_note: str = Field(default="", max_length=300)


class ClaimMessageRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=600)


class ModerationReportActionRequest(BaseModel):
    action: Literal["flag_suspicious", "mark_duplicate", "clear_flag"]
    duplicate_of_id: Optional[str] = None
    moderation_note: str = Field(default="", max_length=500)


class MatchRunRequest(BaseModel):
    item_type: Literal["lost", "found"]
    item_id: str


class ClaimCreateRequest(BaseModel):
    found_item_id: str
    lost_item_id: Optional[str] = None
    match_id: Optional[str] = None


class VerificationAnswerItem(BaseModel):
    question_id: str
    answer: str = Field(..., min_length=1, max_length=1000)


class VerificationSubmitRequest(BaseModel):
    claim_id: str
    answers: List[VerificationAnswerItem]


class ClaimReviewRequest(BaseModel):
    decision: Literal["approved", "rejected"]
    admin_notes: str = Field(default="", max_length=1000)
    collection_location: str = Field(default="", max_length=250)
    collection_scheduled_at: Optional[datetime] = None


class RecoveryUpdateRequest(BaseModel):
    status: Literal[
        "ready_for_collection", "collection_scheduled", "successfully_recovered", "closed"
    ]
    collection_location: Optional[str] = None
    collection_scheduled_at: Optional[datetime] = None
    confirmation_code: Optional[str] = None
    notes: Optional[str] = None


class OwnerRecoveryConfirmRequest(BaseModel):
    confirm_physical_receipt: bool
    note: str = Field(default="", max_length=400)


class BadMatchReportRequest(BaseModel):
    reason: str = Field(..., min_length=2, max_length=300)


class QRRegisterRequest(BaseModel):
    item_name: str = Field(..., min_length=2, max_length=150)
    category: str = Field(..., min_length=2, max_length=100)
    brand: str = ""
    colour: str = ""
    description: str = ""
    recovery_instructions: str = "Please submit to the nearest institution Lost & Found office."
    institution_id: str


class QRScanReportRequest(BaseModel):
    found_location: str = Field(..., min_length=2, max_length=250)
    finder_note: str = Field(default="", max_length=1000)
    institution_id: Optional[str] = None


class BluetoothRegisterRequest(BaseModel):
    device_name: str = Field(..., min_length=2, max_length=120)
    tracker_type: str = "ble_tag"
    ble_identifier: str = Field(..., min_length=3, max_length=120)
    associated_item_name: str = Field(..., min_length=2, max_length=150)
    institution_id: Optional[str] = None
    is_simulated: bool = False


class BluetoothPingRequest(BaseModel):
    rssi: Optional[int] = None
    proximity_label: str = "near"
    location_name: str = ""
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    battery_level: Optional[int] = Field(default=None, ge=0, le=100)
    is_simulated: bool = False


class ManagementAccessRequestCreate(BaseModel):
    institution_id: str
    module_type: Literal["cctv", "kiosk", "bluetooth_gateway"]
    resource_name: str = Field(..., min_length=2, max_length=150)
    location_description: str = Field(..., min_length=3, max_length=300)
    justification: str = Field(..., min_length=10, max_length=1500)
    privacy_compliance_confirmed: bool


class ManagementAccessReview(BaseModel):
    status: Literal["approved", "rejected", "revoked"]
    review_notes: str = Field(default="", max_length=1000)


class CCTVCameraCreate(BaseModel):
    institution_id: str
    access_request_id: str
    camera_name: str = Field(..., min_length=2, max_length=150)
    location_name: str = Field(..., min_length=2, max_length=200)
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    stream_protocol: str = "rtsp"
    stream_endpoint_masked: str = ""
    mode: Literal["unconnected", "authorized_live", "demo_sample"] = "demo_sample"


class KioskCreate(BaseModel):
    institution_id: str
    access_request_id: str
    kiosk_name: str = Field(..., min_length=2, max_length=150)
    building_location: str = Field(..., min_length=2, max_length=200)
    auto_reset_seconds: int = Field(default=60, ge=15, le=300)


class InstitutionCreate(BaseModel):
    name: str = Field(..., min_length=3, max_length=200)
    code: str = Field(..., min_length=2, max_length=30)
    institution_type: str = "college"
    domain: str = ""
    city: str = ""
    state: str = ""
    country: str = "India"
    address: str = ""
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    contact_office_name: str = "Lost & Found Office"
    contact_office_email: str = ""
    allow_cross_institution_matching: bool = True


class MatchingWeightsUpdate(BaseModel):
    institution_id: Optional[str] = None
    image_weight: float = Field(..., ge=0, le=1)
    description_weight: float = Field(..., ge=0, le=1)
    attributes_weight: float = Field(..., ge=0, le=1)
    location_weight: float = Field(..., ge=0, le=1)
    datetime_weight: float = Field(..., ge=0, le=1)
    strong_threshold: float = Field(..., ge=0.4, le=0.98)
    possible_threshold: float = Field(..., ge=0.2, le=0.9)
    low_threshold: float = Field(..., ge=0.05, le=0.7)


class VoiceParseTextRequest(BaseModel):
    transcript: str = Field(..., min_length=3, max_length=2000)
    intent: Literal["report_lost", "report_found", "search"] = "report_lost"


class ProfileUpdateRequest(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    phone: Optional[str] = Field(default=None, max_length=30)
    primary_institution_id: Optional[str] = None
    theme_preference: Optional[Literal["light", "dark", "system"]] = None
    notification_preferences: Optional[Dict[str, Any]] = None
