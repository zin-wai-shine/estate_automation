package models

import (
	"time"

	"gorm.io/gorm"
)

// LineProfile stores a reusable LINE Official Account Messaging API connection and target group.
// The Channel Access Token is encrypted at rest with AES-256-GCM and never serialized in JSON responses.
type LineProfile struct {
	ID                          uint           `gorm:"primaryKey" json:"id"`
	ProfileKey                  string         `gorm:"type:varchar(100);not null;uniqueIndex" json:"profile_key"`
	ProfileName                 string         `gorm:"type:varchar(150);not null" json:"profile_name"`
	OfficialAccount             string         `gorm:"type:varchar(150)" json:"official_account"`
	ProviderName                string         `gorm:"type:varchar(150)" json:"provider_name"`
	GroupID                     string         `gorm:"type:varchar(120);not null" json:"group_id"`
	EncryptedChannelAccessToken string         `gorm:"type:text" json:"-"`
	TokenHint                   string         `gorm:"type:varchar(32)" json:"token_hint"`
	HasToken                    bool           `gorm:"default:false" json:"has_token"`
	IsDefault                   bool           `gorm:"default:false" json:"is_default"`
	LastTestStatus              string         `gorm:"type:varchar(32);default:'untested'" json:"last_test_status"`
	LastTestMessage             string         `gorm:"type:text" json:"last_test_message"`
	LastTestedAt                *time.Time     `json:"last_tested_at,omitempty"`
	BotDisplayName              string         `gorm:"type:varchar(150)" json:"bot_display_name"`
	BotBasicID                  string         `gorm:"type:varchar(80)" json:"bot_basic_id"`
	CreatedAt                   time.Time      `json:"created_at"`
	UpdatedAt                   time.Time      `json:"updated_at"`
	DeletedAt                   gorm.DeletedAt `gorm:"index" json:"-"`
}

// LineSendLog records every push execution from a LINE Send node or test action without storing secrets.
type LineSendLog struct {
	ID            uint      `gorm:"primaryKey" json:"id"`
	ProfileID     uint      `gorm:"index" json:"profile_id"`
	ProfileKey    string    `gorm:"type:varchar(100)" json:"profile_key"`
	ProfileName   string    `gorm:"type:varchar(150)" json:"profile_name"`
	NodeID        string    `gorm:"index;type:varchar(180)" json:"node_id"`
	NodeTitle     string    `gorm:"type:varchar(150)" json:"node_title"`
	TargetGroupID string    `gorm:"type:varchar(120)" json:"target_group_id"`
	MessageCount  int       `json:"message_count"`
	TextPreview   string    `gorm:"type:text" json:"text_preview"`
	ImageURLsJSON string    `gorm:"type:text" json:"-"`
	ImageURLs     []string  `gorm:"-" json:"image_urls"`
	HTTPStatus    int       `json:"http_status"`
	Status        string    `gorm:"type:varchar(24)" json:"status"`
	ErrorMessage  string    `gorm:"type:text" json:"error_message"`
	LineRequestID string    `gorm:"type:varchar(120)" json:"line_request_id"`
	RawResponse   string    `gorm:"type:text" json:"raw_response"`
	CreatedAt     time.Time `gorm:"index" json:"created_at"`
}
