package models

import (
	"time"
)

// PortalProperty represents a clean, standalone real-estate listing published to the public portal.
// Kept strictly isolated from legacy import/finder tables so existing database data & flows remain untouched.
type PortalProperty struct {
	ID              uint      `gorm:"primaryKey" json:"id"`
	Slug            string    `gorm:"size:190;uniqueIndex;not null" json:"slug"`
	ListingCode     string    `gorm:"size:64;index" json:"listing_code"`
	Title           string    `gorm:"size:255;not null" json:"title"`
	CondoName       string    `gorm:"size:255;index" json:"condo_name"`
	ListingType     string    `gorm:"size:32;index;default:'rent'" json:"listing_type"`   // rent | sale
	PropertyType    string    `gorm:"size:48;index;default:'condo'" json:"property_type"` // condo | house | townhouse | penthouse | land | commercial
	Price           float64   `gorm:"index;default:0" json:"price"`
	Currency        string    `gorm:"size:12;default:'THB'" json:"currency"`
	Bedrooms        int       `gorm:"index;default:1" json:"bedrooms"`
	Bathrooms       int       `gorm:"default:1" json:"bathrooms"`
	SizeSqm         float64   `gorm:"index;default:0" json:"size_sqm"`
	Floor           string    `gorm:"size:32" json:"floor"`
	District        string    `gorm:"size:128;index" json:"district"`
	BtsMrt          string    `gorm:"size:128;index" json:"bts_mrt"`
	Address         string    `gorm:"type:text" json:"address"`
	PetFriendly     bool      `gorm:"index;default:false" json:"pet_friendly"`
	Furnished       string    `gorm:"size:64;default:'Fully Furnished'" json:"furnished"`
	HighlightsJSON  string    `gorm:"type:text" json:"highlights_json"`
	Description     string    `gorm:"type:text" json:"description"`
	AISummary       string    `gorm:"type:text" json:"ai_summary"`
	ImagesJSON      string    `gorm:"type:text" json:"images_json"`
	ThumbnailURL    string    `gorm:"type:text" json:"thumbnail_url"`
	ContactLine     string    `gorm:"size:128" json:"contact_line"`
	ContactPhone    string    `gorm:"size:64" json:"contact_phone"`
	ContactWhatsapp string    `gorm:"size:64" json:"contact_whatsapp"`
	SourceCanvasID  string    `gorm:"size:128" json:"source_canvas_id"`
	SourceBoxID     string    `gorm:"size:128" json:"source_box_id"`
	SourceURL       string    `gorm:"type:text" json:"source_url"`
	AIModelUsed     string    `gorm:"size:128" json:"ai_model_used"`
	Status          string    `gorm:"size:32;index;default:'published'" json:"status"` // published | draft | rented | sold
	ViewCount       int       `gorm:"default:0" json:"view_count"`
	CreatedAt       time.Time `json:"created_at"`
	UpdatedAt       time.Time `json:"updated_at"`
}

// PortalInquiry stores customer viewing / contact requests submitted on the public site.
type PortalInquiry struct {
	ID            uint      `gorm:"primaryKey" json:"id"`
	PropertyID    uint      `gorm:"index;not null" json:"property_id"`
	PropertySlug  string    `gorm:"size:190;index" json:"property_slug"`
	PropertyTitle string    `gorm:"size:255" json:"property_title"`
	Name          string    `gorm:"size:160;not null" json:"name"`
	Contact       string    `gorm:"size:190;not null" json:"contact"` // LINE ID, phone, or email
	Message       string    `gorm:"type:text" json:"message"`
	Status        string    `gorm:"size:32;index;default:'new'" json:"status"` // new | contacted | closed
	CreatedAt     time.Time `json:"created_at"`
}

// PortalSearchConfig stores the admin-selected AI model and credentials used by Public Portal Chat Search.
type PortalSearchConfig struct {
	ID        uint      `gorm:"primaryKey" json:"id"`
	Model     string    `gorm:"size:160" json:"model"`
	Provider  string    `gorm:"size:64" json:"provider"`
	APIKey    string    `gorm:"type:text" json:"-"`
	BaseURL   string    `gorm:"type:text" json:"base_url"`
	UpdatedAt time.Time `json:"updated_at"`
}

// PortalRawProperty stores 12-column sheet-format raw listing rows saved from workflows or added manually.
// Kept separate from PortalProperty so public site inventory remains clean and image-backed.
type PortalRawProperty struct {
	ID             uint      `gorm:"primaryKey" json:"id"`
	Code           string    `gorm:"size:64;index" json:"code"`
	Project        string    `gorm:"size:255;index" json:"project"`
	RoomType       string    `gorm:"size:128" json:"room_type"`
	Size           string    `gorm:"size:64" json:"size"`
	Floor          string    `gorm:"size:64" json:"floor"`
	Price          string    `gorm:"size:64;index" json:"price"`
	BtsMrt         string    `gorm:"size:160;index" json:"bts_mrt"`
	OwnerAgent     string    `gorm:"size:64;index" json:"owner_agent"`
	PetAllowed     string    `gorm:"size:32;default:'No'" json:"pet_allowed"`
	FromSource     string    `gorm:"size:128;index" json:"from_source"`
	ContactInfo    string    `gorm:"type:text" json:"contact_info"`
	OriginalLink   string    `gorm:"type:text" json:"original_link"`
	RawText        string    `gorm:"type:text" json:"raw_text"`
	SourceCanvasID string    `gorm:"size:128" json:"source_canvas_id"`
	SourceBoxID    string    `gorm:"size:128" json:"source_box_id"`
	AIModelUsed    string    `gorm:"size:128" json:"ai_model_used"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}
