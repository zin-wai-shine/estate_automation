package models

import "time"

// UrlGroup represents a stored group of property/post links entered together as one batch
type UrlGroup struct {
	ID        uint      `gorm:"primaryKey" json:"id"`
	Serial    string    `gorm:"type:varchar(50);index" json:"serial"`
	RawText   string    `gorm:"type:text;not null" json:"raw_text"`
	UrlsJSON  string    `gorm:"type:text" json:"urls_json"`
	UrlCount  int       `gorm:"default:0" json:"url_count"`
	CreatedAt time.Time `gorm:"index" json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// GroupLink represents an individual saved social/Facebook group destination URL for General URL CRUD & Group Post selection
type GroupLink struct {
	ID                   uint       `gorm:"primaryKey" json:"id"`
	Name                 string     `gorm:"type:varchar(255)" json:"name"`
	Category             string     `gorm:"type:varchar(120);index;default:'General'" json:"category"`
	URL                  string     `gorm:"type:text;not null" json:"url"`
	SortOrder            int        `gorm:"index;default:0" json:"sort_order"`
	MemberCount          string     `gorm:"type:varchar(64);default:''" json:"member_count"`
	MemberCountNum       int64      `gorm:"index;default:0" json:"member_count_num"`
	MemberCountUpdatedAt *time.Time `json:"member_count_updated_at"`
	CreatedAt            time.Time  `gorm:"index" json:"created_at"`
	UpdatedAt            time.Time  `json:"updated_at"`
}
