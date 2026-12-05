package services

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/tls"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	"image/jpeg"
	"image/png"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/zinwaishine/estate-automate/backend/internal/database"
	"github.com/zinwaishine/estate-automate/backend/internal/models"
	"gorm.io/gorm"
)

const (
	DefaultLinePushEndpoint    = "https://api.line.me/v2/bot/message/push"
	DefaultLineBotInfoEndpoint = "https://api.line.me/v2/bot/info"
	DefaultLineGroupID         = "C77eb31e448df16b9ff58e2f433c4fe25"
	DefaultLineOfficialAccount = "Shine (@471dxvfa)"
	DefaultLineProviderName    = "zinwaishine"
	LineMaxMessagesPerPush = 5
	LineMaxTextLength      = 5000
	LineMaxImageBytes      = 10 * 1024 * 1024
	LineMaxAltTextLength   = 400
	LineMaxLinkURILength   = 1000

	LineLinkModeNone           = "none"
	LineLinkModeAppendText     = "append_text"
	LineLinkModeFlexCard       = "flex_card"
	LineLinkModeTemplateButton = "template_button"
)

type LineService struct {
	lineClient   *http.Client
	mediaClient  *http.Client
	pushEndpoint string
	infoEndpoint string
	storageDir   string
}

var (
	lineServiceInstance *LineService
	lineServiceOnce     sync.Once
)

// GetLineService returns the singleton LINE Messaging API service.
func GetLineService() *LineService {
	lineServiceOnce.Do(func() {
		storageDir := "./storage/uploads/line-media"
		_ = os.MkdirAll(storageDir, 0755)
		tlsCfg := &tls.Config{
			MinVersion: tls.VersionTLS12,
		}
		lineServiceInstance = &LineService{
			lineClient: &http.Client{
				Timeout:   30 * time.Second,
				Transport: &http.Transport{TLSClientConfig: tlsCfg},
			},
			mediaClient: &http.Client{
				Timeout:   25 * time.Second,
				Transport: &http.Transport{TLSClientConfig: tlsCfg},
			},
			pushEndpoint: DefaultLinePushEndpoint,
			infoEndpoint: DefaultLineBotInfoEndpoint,
			storageDir:   storageDir,
		}
	})
	return lineServiceInstance
}

// LineProfileDTO is the sanitized representation returned to clients without ever exposing tokens.
type LineProfileDTO struct {
	ID              uint       `json:"id"`
	ProfileKey      string     `json:"profile_key"`
	ProfileName     string     `json:"profile_name"`
	OfficialAccount string     `json:"official_account"`
	ProviderName    string     `json:"provider_name"`
	GroupID         string     `json:"group_id"`
	TokenHint       string     `json:"token_hint"`
	HasToken        bool       `json:"has_token"`
	TokenSource     string     `json:"token_source"` // "profile" | "env" | "none"
	IsDefault       bool       `json:"is_default"`
	LastTestStatus  string     `json:"last_test_status"`
	LastTestMessage string     `json:"last_test_message"`
	LastTestedAt    *time.Time `json:"last_tested_at,omitempty"`
	BotDisplayName  string     `json:"bot_display_name"`
	BotBasicID      string     `json:"bot_basic_id"`
	CreatedAt       time.Time  `json:"created_at"`
	UpdatedAt       time.Time  `json:"updated_at"`
}

type LineProfileInput struct {
	ProfileKey         string `json:"profile_key"`
	ProfileName        string `json:"profile_name"`
	OfficialAccount    string `json:"official_account"`
	ProviderName       string `json:"provider_name"`
	GroupID            string `json:"group_id"`
	ChannelAccessToken string `json:"channel_access_token"`
	IsDefault          *bool  `json:"is_default"`
}

type LineImageInput struct {
	URL            string `json:"url"`
	CanvaURL       string `json:"canva_url,omitempty"`
	CanvaExportURL string `json:"canva_export_url,omitempty"`
	Filename       string `json:"filename,omitempty"`
}

type LinePushRequest struct {
	ProfileID          uint             `json:"profile_id,omitempty"`
	ProfileKey         string           `json:"profile_key,omitempty"`
	NodeID             string           `json:"node_id,omitempty"`
	NodeTitle          string           `json:"node_title,omitempty"`
	OverrideGroupID    string           `json:"override_group_id,omitempty"`
	OverrideToken      string           `json:"override_channel_access_token,omitempty"`
	Text               string           `json:"text,omitempty"`
	Images             []string         `json:"images,omitempty"`
	ImageItems         []LineImageInput `json:"image_items,omitempty"`
	LinkURL            string           `json:"link_url,omitempty"`
	LinkLabel          string           `json:"link_label,omitempty"`
	LinkMode           string           `json:"link_mode,omitempty"` // "none" | "append_text" | "flex_card" | "template_button"
	IncludeText        *bool            `json:"include_text,omitempty"`
	IncludeImages      *bool            `json:"include_images,omitempty"`
	ValidateReachable  *bool            `json:"validate_reachability,omitempty"`
	SkipRemoteImageTry bool             `json:"-"`
}

type LineTestRequest struct {
	ProfileID       uint   `json:"profile_id,omitempty"`
	ProfileKey      string `json:"profile_key,omitempty"`
	OverrideGroupID string `json:"override_group_id,omitempty"`
	OverrideToken   string `json:"override_channel_access_token,omitempty"`
	SendTestMessage bool   `json:"send_test_message,omitempty"`
	TestText        string `json:"test_text,omitempty"`
	TestImageURL    string `json:"test_image_url,omitempty"`
	TestLinkURL     string `json:"test_link_url,omitempty"`
	TestLinkMode    string `json:"test_link_mode,omitempty"`
}

type LinePushMessage struct {
	Type               string      `json:"type"`
	Text               string      `json:"text,omitempty"`
	OriginalContentURL string      `json:"originalContentUrl,omitempty"`
	PreviewImageURL    string      `json:"previewImageUrl,omitempty"`
	AltText            string      `json:"altText,omitempty"`
	Contents           interface{} `json:"contents,omitempty"`
	Template           interface{} `json:"template,omitempty"`
}

type LinePushPayload struct {
	To       string            `json:"to"`
	Messages []LinePushMessage `json:"messages"`
}

type LinePushResult struct {
	Success           bool      `json:"success"`
	HTTPStatus        int       `json:"http_status"`
	LineRequestID     string    `json:"line_request_id,omitempty"`
	ProfileID         uint      `json:"profile_id,omitempty"`
	ProfileKey        string    `json:"profile_key,omitempty"`
	ProfileName       string    `json:"profile_name,omitempty"`
	TokenSource       string    `json:"token_source,omitempty"`
	TargetGroupID     string    `json:"target_group_id"`
	MessageCount      int       `json:"message_count"`
	LinkURL           string    `json:"link_url,omitempty"`
	LinkMode          string    `json:"link_mode,omitempty"`
	ResolvedImageURLs []string  `json:"resolved_image_urls,omitempty"`
	DroppedImageCount int       `json:"dropped_image_count,omitempty"`
	Error             string    `json:"error,omitempty"`
	LineErrorDetails  string    `json:"line_error_details,omitempty"`
	RawResponse       string    `json:"raw_response,omitempty"`
	Timestamp         time.Time `json:"timestamp"`
}

type LineTestResult struct {
	Success          bool           `json:"success"`
	HTTPStatus       int            `json:"http_status"`
	ProfileName      string         `json:"profile_name"`
	TokenSource      string         `json:"token_source"`
	TokenHint        string         `json:"token_hint"`
	TargetGroupID    string         `json:"target_group_id"`
	BotDisplayName   string         `json:"bot_display_name,omitempty"`
	BotBasicID       string         `json:"bot_basic_id,omitempty"`
	BotPictureURL    string         `json:"bot_picture_url,omitempty"`
	GroupName        string         `json:"group_name,omitempty"`
	GroupVerified    bool           `json:"group_verified"`
	GroupVerifyNote  string         `json:"group_verify_note,omitempty"`
	Error            string         `json:"error,omitempty"`
	PushTestResult   *LinePushResult `json:"push_test_result,omitempty"`
	Timestamp        time.Time      `json:"timestamp"`
}

func getLineEnv(key string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	envPaths := []string{".env", "../.env", "../../.env"}
	for _, p := range envPaths {
		b, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		for _, line := range strings.Split(string(b), "\n") {
			trimmed := strings.TrimSpace(line)
			if trimmed == "" || strings.HasPrefix(trimmed, "#") {
				continue
			}
			prefix := key + "="
			if strings.HasPrefix(trimmed, prefix) {
				val := strings.TrimSpace(strings.TrimPrefix(trimmed, prefix))
				val = strings.Trim(val, `"'`)
				if val != "" {
					return val
				}
			}
		}
	}
	return ""
}

func isLinePlaceholderToken(tok string) bool {
	t := strings.TrimSpace(tok)
	if t == "" {
		return true
	}
	lower := strings.ToLower(t)
	return strings.Contains(lower, "paste_your") ||
		strings.Contains(lower, "<paste") ||
		strings.Contains(lower, "your_channel_access_token")
}

func redactTokenInText(msg, token string) string {
	out := msg
	if token != "" && len(token) > 4 {
		out = strings.ReplaceAll(out, token, TokenHint(token))
	}
	bearerRe := regexp.MustCompile(`(?i)Bearer\s+[A-Za-z0-9+/=._-]+`)
	out = bearerRe.ReplaceAllString(out, "Bearer ••••")
	return out
}

func (s *LineService) getPublicMediaBaseURL() string {
	if base := getLineEnv("LINE_PUBLIC_MEDIA_BASE_URL"); base != "" {
		return strings.TrimRight(base, "/")
	}
	if base := getLineEnv("PUBLIC_APP_URL"); base != "" {
		return strings.TrimRight(base, "/")
	}
	return "https://app.bolthavenproperty.com"
}

func (s *LineService) getEnvTokenAndGroup() (string, string) {
	tok := getLineEnv("LINE_CHANNEL_ACCESS_TOKEN")
	if isLinePlaceholderToken(tok) {
		tok = ""
	}
	grp := getLineEnv("LINE_GROUP_ID")
	return tok, grp
}

// SeedDefaultProfile ensures a default LINE profile exists for Shine (@471dxvfa) / group C77eb31e448df16b9ff58e2f433c4fe25.
func (s *LineService) SeedDefaultProfile() {
	if database.DB == nil {
		return
	}
	var count int64
	database.DB.Model(&models.LineProfile{}).Count(&count)
	if count > 0 {
		return
	}

	envToken, envGroup := s.getEnvTokenAndGroup()
	if envGroup == "" {
		envGroup = DefaultLineGroupID
	}

	profile := models.LineProfile{
		ProfileKey:      "default-shine",
		ProfileName:     DefaultLineOfficialAccount,
		OfficialAccount: DefaultLineOfficialAccount,
		ProviderName:    DefaultLineProviderName,
		GroupID:         envGroup,
		IsDefault:       true,
		BotDisplayName:  "Shine",
		BotBasicID:      "@471dxvfa",
		LastTestStatus:  "untested",
	}

	if envToken != "" {
		if enc, err := EncryptToken(envToken); err == nil {
			profile.EncryptedChannelAccessToken = enc
			profile.TokenHint = TokenHint(envToken)
			profile.HasToken = true
		}
	}

	if err := database.DB.Create(&profile).Error; err != nil {
		log.Printf("[LINE] Warning: failed to seed default LINE profile: %v", err)
	}
}

func (s *LineService) toProfileDTO(p models.LineProfile, envToken string) LineProfileDTO {
	dto := LineProfileDTO{
		ID:              p.ID,
		ProfileKey:      p.ProfileKey,
		ProfileName:     p.ProfileName,
		OfficialAccount: p.OfficialAccount,
		ProviderName:    p.ProviderName,
		GroupID:         p.GroupID,
		TokenHint:       p.TokenHint,
		HasToken:        p.HasToken && p.EncryptedChannelAccessToken != "",
		TokenSource:     "none",
		IsDefault:       p.IsDefault,
		LastTestStatus:  p.LastTestStatus,
		LastTestMessage: p.LastTestMessage,
		LastTestedAt:    p.LastTestedAt,
		BotDisplayName:  p.BotDisplayName,
		BotBasicID:      p.BotBasicID,
		CreatedAt:       p.CreatedAt,
		UpdatedAt:       p.UpdatedAt,
	}
	if dto.HasToken {
		dto.TokenSource = "profile"
	} else if envToken != "" {
		dto.TokenSource = "env"
		dto.TokenHint = TokenHint(envToken)
		dto.HasToken = true
	}
	return dto
}

// ListProfiles returns all configured LINE profiles (with tokens strictly masked) plus env fallback metadata.
func (s *LineService) ListProfiles() ([]LineProfileDTO, map[string]interface{}, error) {
	s.SeedDefaultProfile()
	envToken, envGroup := s.getEnvTokenAndGroup()
	if envGroup == "" {
		envGroup = DefaultLineGroupID
	}

	envInfo := map[string]interface{}{
		"has_env_token":  envToken != "",
		"env_token_hint": func() string { if envToken != "" { return TokenHint(envToken) }; return "" }(),
		"env_group_id":   envGroup,
	}

	if database.DB == nil {
		return []LineProfileDTO{}, envInfo, nil
	}

	var rows []models.LineProfile
	if err := database.DB.Order("is_default desc, id asc").Find(&rows).Error; err != nil {
		return nil, envInfo, err
	}

	dtos := make([]LineProfileDTO, 0, len(rows))
	for _, r := range rows {
		dtos = append(dtos, s.toProfileDTO(r, envToken))
	}
	return dtos, envInfo, nil
}

// CreateProfile adds a new encrypted LINE connection profile and optionally marks it default.
func (s *LineService) CreateProfile(input LineProfileInput) (*LineProfileDTO, error) {
	if database.DB == nil {
		return nil, errors.New("database is not initialized")
	}
	name := strings.TrimSpace(input.ProfileName)
	if name == "" {
		return nil, errors.New("profile_name is required")
	}
	groupID := strings.TrimSpace(input.GroupID)
	if groupID == "" {
		return nil, errors.New("group_id is required (e.g. C77eb31e448df16b9ff58e2f433c4fe25)")
	}
	token := strings.TrimSpace(input.ChannelAccessToken)
	if isLinePlaceholderToken(token) && token != "" {
		return nil, errors.New("please paste a real LINE Channel Access Token rather than a placeholder")
	}

	key := strings.TrimSpace(input.ProfileKey)
	if key == "" {
		key = fmt.Sprintf("line-%d", time.Now().UnixNano())
	}

	setDefault := input.IsDefault != nil && *input.IsDefault
	var created models.LineProfile

	err := database.DB.Transaction(func(tx *gorm.DB) error {
		if setDefault {
			if err := tx.Model(&models.LineProfile{}).Where("is_default = ?", true).Update("is_default", false).Error; err != nil {
				return err
			}
		}

		var existingCount int64
		tx.Model(&models.LineProfile{}).Count(&existingCount)
		if existingCount == 0 {
			setDefault = true
		}

		profile := models.LineProfile{
			ProfileKey:      key,
			ProfileName:     name,
			OfficialAccount: strings.TrimSpace(input.OfficialAccount),
			ProviderName:    strings.TrimSpace(input.ProviderName),
			GroupID:         groupID,
			IsDefault:       setDefault,
			LastTestStatus:  "untested",
		}
		if token != "" {
			enc, encErr := EncryptToken(token)
			if encErr != nil {
				return encErr
			}
			profile.EncryptedChannelAccessToken = enc
			profile.TokenHint = TokenHint(token)
			profile.HasToken = true
		}

		if err := tx.Create(&profile).Error; err != nil {
			return err
		}
		created = profile
		return nil
	})
	if err != nil {
		return nil, err
	}

	envToken, _ := s.getEnvTokenAndGroup()
	dto := s.toProfileDTO(created, envToken)
	return &dto, nil
}

// UpdateProfile updates metadata, target group, or replaces the encrypted Channel Access Token.
func (s *LineService) UpdateProfile(id uint, input LineProfileInput) (*LineProfileDTO, error) {
	if database.DB == nil {
		return nil, errors.New("database is not initialized")
	}

	var updated models.LineProfile
	err := database.DB.Transaction(func(tx *gorm.DB) error {
		var existing models.LineProfile
		if err := tx.First(&existing, id).Error; err != nil {
			return fmt.Errorf("LINE profile %d not found", id)
		}

		if v := strings.TrimSpace(input.ProfileName); v != "" {
			existing.ProfileName = v
		}
		if input.OfficialAccount != "" {
			existing.OfficialAccount = strings.TrimSpace(input.OfficialAccount)
		}
		if input.ProviderName != "" {
			existing.ProviderName = strings.TrimSpace(input.ProviderName)
		}
		if v := strings.TrimSpace(input.GroupID); v != "" {
			existing.GroupID = v
		}

		tok := strings.TrimSpace(input.ChannelAccessToken)
		if tok != "" {
			if isLinePlaceholderToken(tok) {
				return errors.New("please paste a real LINE Channel Access Token rather than a placeholder")
			}
			enc, encErr := EncryptToken(tok)
			if encErr != nil {
				return encErr
			}
			existing.EncryptedChannelAccessToken = enc
			existing.TokenHint = TokenHint(tok)
			existing.HasToken = true
			existing.LastTestStatus = "untested"
		}

		if input.IsDefault != nil && *input.IsDefault {
			if err := tx.Model(&models.LineProfile{}).Where("id <> ? AND is_default = ?", existing.ID, true).Update("is_default", false).Error; err != nil {
				return err
			}
			existing.IsDefault = true
		}

		if err := tx.Save(&existing).Error; err != nil {
			return err
		}
		updated = existing
		return nil
	})
	if err != nil {
		return nil, err
	}

	envToken, _ := s.getEnvTokenAndGroup()
	dto := s.toProfileDTO(updated, envToken)
	return &dto, nil
}

// SetDefaultProfile marks the selected LINE profile as the active default.
func (s *LineService) SetDefaultProfile(id uint) (*LineProfileDTO, error) {
	isDef := true
	return s.UpdateProfile(id, LineProfileInput{IsDefault: &isDef})
}

// DeleteProfile soft-deletes a LINE profile and promotes another profile if needed.
func (s *LineService) DeleteProfile(id uint) error {
	if database.DB == nil {
		return errors.New("database is not initialized")
	}
	return database.DB.Transaction(func(tx *gorm.DB) error {
		var existing models.LineProfile
		if err := tx.First(&existing, id).Error; err != nil {
			return fmt.Errorf("LINE profile %d not found", id)
		}
		wasDefault := existing.IsDefault
		if err := tx.Delete(&existing).Error; err != nil {
			return err
		}
		if wasDefault {
			var next models.LineProfile
			if err := tx.Order("id asc").First(&next).Error; err == nil {
				_ = tx.Model(&next).Update("is_default", true).Error
			}
		}
		return nil
	})
}

type resolvedLineCredentials struct {
	Profile     *models.LineProfile
	ProfileID   uint
	ProfileKey  string
	ProfileName string
	Token       string
	TokenSource string // "override" | "profile" | "env" | "none"
	GroupID     string
}

func (s *LineService) resolveCredentials(profileID uint, profileKey, overrideGroupID, overrideToken string) (resolvedLineCredentials, error) {
	s.SeedDefaultProfile()
	res := resolvedLineCredentials{
		TokenSource: "none",
	}

	var matched models.LineProfile
	hasMatched := false
	if database.DB != nil {
		if profileID > 0 {
			if err := database.DB.First(&matched, profileID).Error; err == nil {
				hasMatched = true
			}
		}
		if !hasMatched && strings.TrimSpace(profileKey) != "" {
			if err := database.DB.Where("profile_key = ?", strings.TrimSpace(profileKey)).First(&matched).Error; err == nil {
				hasMatched = true
			}
		}
		if !hasMatched {
			if err := database.DB.Where("is_default = ?", true).First(&matched).Error; err == nil {
				hasMatched = true
			} else if err := database.DB.Order("id asc").First(&matched).Error; err == nil {
				hasMatched = true
			}
		}
	}

	if hasMatched {
		res.Profile = &matched
		res.ProfileID = matched.ID
		res.ProfileKey = matched.ProfileKey
		res.ProfileName = matched.ProfileName
		res.GroupID = strings.TrimSpace(matched.GroupID)
		if matched.EncryptedChannelAccessToken != "" {
			plain, err := DecryptToken(matched.EncryptedChannelAccessToken)
			if err == nil && !isLinePlaceholderToken(plain) {
				res.Token = strings.TrimSpace(plain)
				res.TokenSource = "profile"
			}
		}
	}

	envToken, envGroup := s.getEnvTokenAndGroup()
	if res.Token == "" && envToken != "" {
		res.Token = envToken
		res.TokenSource = "env"
	}
	if res.GroupID == "" {
		if envGroup != "" {
			res.GroupID = envGroup
		} else {
			res.GroupID = DefaultLineGroupID
		}
	}
	if res.ProfileName == "" {
		res.ProfileName = "Environment Default"
	}

	if tok := strings.TrimSpace(overrideToken); tok != "" {
		if isLinePlaceholderToken(tok) {
			return res, errors.New("override Channel Access Token appears to be a placeholder")
		}
		res.Token = tok
		res.TokenSource = "override"
	}
	if grp := strings.TrimSpace(overrideGroupID); grp != "" {
		res.GroupID = grp
	}

	return res, nil
}

// ResolveAndHostImage takes a local asset path, data URI, Canva link/export, or remote URL,
// guarantees JPEG/PNG formatting, hosts it onto R2 or server HTTPS /storage/uploads/line-media/,
// and validates that the final URL is https:// and reachable.
func (s *LineService) ResolveAndHostImage(ctx context.Context, rawInput string, validateReachable bool) (string, error) {
	trimmed := strings.TrimSpace(rawInput)
	if trimmed == "" {
		return "", errors.New("empty image reference")
	}

	// 1. Handle data:image/... base64 URIs (e.g. Crop Studio, Watermark, Canvas export, pasted assets)
	if strings.HasPrefix(trimmed, "data:") {
		imgBytes, ext, err := decodeDataURIImage(trimmed)
		if err != nil {
			return "", fmt.Errorf("invalid image data URI: %w", err)
		}
		return s.hostAndValidateBytes(ctx, imgBytes, ext, validateReachable)
	}

	// 2. Handle relative local paths (/storage/..., /uploads/..., /watermarks/...)
	if strings.HasPrefix(trimmed, "/") {
		return s.hostLocalPathOrProxy(ctx, trimmed, validateReachable)
	}

	parsed, err := url.Parse(trimmed)
	if err != nil {
		return "", fmt.Errorf("invalid image URL %q: %w", trimmed, err)
	}
	scheme := strings.ToLower(parsed.Scheme)
	host := strings.ToLower(parsed.Hostname())

	publicBase := s.getPublicMediaBaseURL()
	isAlreadyOnPublicBase := strings.HasPrefix(trimmed, publicBase+"/") || trimmed == publicBase

	// 3. Handle localhost / 127.0.0.1 URLs (except when publicBase itself points to a test TLS origin)
	if !isAlreadyOnPublicBase && (host == "localhost" || host == "127.0.0.1") {
		if strings.HasPrefix(parsed.Path, "/storage/") || strings.HasPrefix(parsed.Path, "/uploads/") || strings.HasPrefix(parsed.Path, "/watermarks/") || strings.HasPrefix(parsed.Path, "/api/google-drive/image") {
			return s.hostLocalPathOrProxy(ctx, parsed.RequestURI(), validateReachable)
		}
		imgBytes, ext, dlErr := s.downloadAndNormalizeImage(ctx, trimmed)
		if dlErr != nil {
			return "", fmt.Errorf("failed to resolve local image %s: %w", trimmed, dlErr)
		}
		return s.hostAndValidateBytes(ctx, imgBytes, ext, validateReachable)
	}

	// 4. Handle Canva links / share views / exports
	if strings.Contains(host, "canva.com") || strings.Contains(host, "canva.site") {
		imgBytes, ext, canvaErr := s.resolveCanvaImage(ctx, trimmed)
		if canvaErr != nil {
			return "", canvaErr
		}
		return s.hostAndValidateBytes(ctx, imgBytes, ext, validateReachable)
	}

	// 5. Handle http:// or short-lived/hotlink-restricted external URLs by mirroring to stable server HTTPS storage
	shouldMirror := scheme == "http" || isEphemeralOrProtectedURL(host, parsed.RawQuery)
	if shouldMirror {
		imgBytes, ext, dlErr := s.downloadAndNormalizeImage(ctx, trimmed)
		if dlErr == nil {
			return s.hostAndValidateBytes(ctx, imgBytes, ext, validateReachable)
		}
		// If download failed for http://, LINE won't accept http:// anyway
		if scheme != "https" {
			return "", fmt.Errorf("LINE requires HTTPS image URLs and server failed to mirror %s: %w", trimmed, dlErr)
		}
	}

	// 6. Existing public https:// URL: validate length, scheme, reachability, and JPEG/PNG content type
	if scheme != "https" {
		return "", fmt.Errorf("image URL must use https:// (got %s)", trimmed)
	}
	if len(trimmed) > 2000 {
		imgBytes, ext, dlErr := s.downloadAndNormalizeImage(ctx, trimmed)
		if dlErr != nil {
			return "", fmt.Errorf("image URL exceeds LINE's 2000-char limit and could not be shortened via server hosting: %w", dlErr)
		}
		return s.hostAndValidateBytes(ctx, imgBytes, ext, validateReachable)
	}

	if validateReachable {
		ct, sizeBytes, reachErr := s.validateHTTPSImageReachable(ctx, trimmed)
		if reachErr != nil {
			// Attempt server mirroring fallback in case remote CDN blocks HEAD/CORS or needs transcoding
			if imgBytes, ext, dlErr := s.downloadAndNormalizeImage(ctx, trimmed); dlErr == nil {
				return s.hostAndValidateBytes(ctx, imgBytes, ext, validateReachable)
			}
			return "", fmt.Errorf("image URL %s is not publicly reachable or valid for LINE: %w", trimmed, reachErr)
		}
		if sizeBytes > LineMaxImageBytes {
			if imgBytes, ext, dlErr := s.downloadAndNormalizeImage(ctx, trimmed); dlErr == nil {
				return s.hostAndValidateBytes(ctx, imgBytes, ext, validateReachable)
			}
			return "", fmt.Errorf("image exceeds LINE 10MB limit (%d bytes)", sizeBytes)
		}
		if ct != "" && !strings.Contains(ct, "image/jpeg") && !strings.Contains(ct, "image/jpg") && !strings.Contains(ct, "image/png") {
			// Transcode non-JPEG/PNG (e.g. WebP / GIF) onto server storage as JPEG
			if imgBytes, ext, dlErr := s.downloadAndNormalizeImage(ctx, trimmed); dlErr == nil {
				return s.hostAndValidateBytes(ctx, imgBytes, ext, validateReachable)
			}
		}
	}

	return trimmed, nil
}

func isEphemeralOrProtectedURL(host, rawQuery string) bool {
	if strings.Contains(host, "fbcdn.net") ||
		strings.Contains(host, "fbsbx.com") ||
		strings.Contains(host, "cdninstagram.com") ||
		strings.Contains(host, "tiktokcdn") ||
		strings.Contains(host, "oaidalle") ||
		strings.Contains(host, "openai") ||
		strings.Contains(host, "runware") ||
		strings.Contains(host, "drive.google.com") ||
		strings.Contains(host, "googleusercontent.com") {
		return true
	}
	q := strings.ToLower(rawQuery)
	return strings.Contains(q, "x-amz-") ||
		strings.Contains(q, "signature=") ||
		strings.Contains(q, "expires=") ||
		strings.Contains(q, "oh=") ||
		strings.Contains(q, "token=")
}

func (s *LineService) hostLocalPathOrProxy(ctx context.Context, relOrReqURI string, validateReachable bool) (string, error) {
	if strings.HasPrefix(relOrReqURI, "/api/google-drive/image") {
		localURL := fmt.Sprintf("http://127.0.0.1:%s%s", func() string {
			if p := strings.TrimSpace(os.Getenv("PORT")); p != "" {
				return p
			}
			return "8085"
		}(), relOrReqURI)
		imgBytes, ext, err := s.downloadAndNormalizeImage(ctx, localURL)
		if err != nil {
			return "", fmt.Errorf("failed to resolve Drive image %s: %w", relOrReqURI, err)
		}
		return s.hostAndValidateBytes(ctx, imgBytes, ext, validateReachable)
	}

	cleanPath := strings.SplitN(relOrReqURI, "?", 2)[0]
	var candidates []string
	if strings.HasPrefix(cleanPath, "/storage/") {
		trimmed := strings.TrimPrefix(cleanPath, "/storage/")
		candidates = append(candidates,
			filepath.Join("storage", filepath.FromSlash(trimmed)),
			filepath.Join(".", "storage", filepath.FromSlash(trimmed)),
		)
	} else if strings.HasPrefix(cleanPath, "/uploads/") {
		trimmed := strings.TrimPrefix(cleanPath, "/uploads/")
		candidates = append(candidates,
			filepath.Join("storage", "uploads", filepath.FromSlash(trimmed)),
		)
	}

	for _, cand := range candidates {
		cleaned := filepath.Clean(cand)
		if strings.HasPrefix(cleaned, "..") {
			continue
		}
		data, err := os.ReadFile(cleaned)
		if err != nil || len(data) == 0 {
			continue
		}
		normBytes, ext, normErr := normalizeImageBytesForLine(data)
		if normErr != nil {
			return "", normErr
		}
		// If already under ./storage/uploads/line-media and format didn't change and no R2 override is active, reuse path
		if !s.isR2Configured() && strings.Contains(filepath.ToSlash(cleaned), "storage/uploads/") && bytes.Equal(data, normBytes) {
			publicURL := s.getPublicMediaBaseURL() + "/" + strings.TrimPrefix(filepath.ToSlash(cleaned), "./")
			if validateReachable {
				if _, _, rErr := s.validateHTTPSImageReachable(ctx, publicURL); rErr != nil {
					return "", fmt.Errorf("local asset hosted at %s, but external HTTPS validation failed (%v); deploy ./storage or configure CLOUDFLARE_R2_* / LINE_PUBLIC_MEDIA_BASE_URL", publicURL, rErr)
				}
			}
			return publicURL, nil
		}
		return s.hostAndValidateBytes(ctx, normBytes, ext, validateReachable)
	}

	return "", fmt.Errorf("local image file not found on server for path %s", cleanPath)
}

func (s *LineService) resolveCanvaImage(ctx context.Context, canvaURL string) ([]byte, string, error) {
	// First check if URL directly yields an image (e.g., Canva export download URL)
	if imgBytes, ext, err := s.downloadAndNormalizeImage(ctx, canvaURL); err == nil {
		return imgBytes, ext, nil
	}

	// Otherwise fetch HTML page and inspect og:image / twitter:image if shared publicly
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, canvaURL, nil)
	if err != nil {
		return nil, "", fmt.Errorf("invalid Canva URL: %w", err)
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; BoltHavenBot/1.0)")
	resp, err := s.mediaClient.Do(req)
	if err != nil {
		return nil, "", fmt.Errorf("unable to fetch Canva reference %s: %w", canvaURL, err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
	if err != nil {
		return nil, "", fmt.Errorf("failed reading Canva response: %w", err)
	}

	htmlStr := string(body)
	metaRe := regexp.MustCompile(`(?i)<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["']([^"']+)["']`)
	matches := metaRe.FindStringSubmatch(htmlStr)
	if len(matches) < 2 {
		metaRevRe := regexp.MustCompile(`(?i)<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["']`)
		matches = metaRevRe.FindStringSubmatch(htmlStr)
	}
	if len(matches) < 2 || strings.TrimSpace(matches[1]) == "" {
		return nil, "", errors.New("Canva link did not expose a direct public image; export PNG/JPG from Canva or upload the exported image into the node")
	}

	extractedURL := strings.ReplaceAll(strings.TrimSpace(matches[1]), "&amp;", "&")
	return s.downloadAndNormalizeImage(ctx, extractedURL)
}

func decodeDataURIImage(dataURI string) ([]byte, string, error) {
	commaIdx := strings.Index(dataURI, ",")
	if commaIdx <= 0 {
		return nil, "", errors.New("malformed data URI")
	}
	meta := strings.ToLower(dataURI[:commaIdx])
	payload := dataURI[commaIdx+1:]
	if !strings.Contains(meta, ";base64") {
		return nil, "", errors.New("only base64 image data URIs are supported")
	}
	raw, err := base64.StdEncoding.DecodeString(payload)
	if err != nil {
		return nil, "", fmt.Errorf("base64 decode failed: %w", err)
	}
	return normalizeImageBytesForLine(raw)
}

func normalizeImageBytesForLine(raw []byte) ([]byte, string, error) {
	if len(raw) == 0 {
		return nil, "", errors.New("image payload is empty")
	}
	contentType := http.DetectContentType(raw)
	if contentType == "image/jpeg" && len(raw) <= LineMaxImageBytes {
		return raw, ".jpg", nil
	}
	if contentType == "image/png" && len(raw) <= LineMaxImageBytes {
		return raw, ".png", nil
	}

	// Decode and re-encode as JPEG (handles GIF or oversized JPEG/PNG compression)
	img, format, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, "", fmt.Errorf("unsupported image format (%s): LINE Push API requires JPEG or PNG (%w)", contentType, err)
	}

	var buf bytes.Buffer
	if format == "png" {
		if err := png.Encode(&buf, img); err == nil && buf.Len() <= LineMaxImageBytes {
			return buf.Bytes(), ".png", nil
		}
		buf.Reset()
	}

	for _, quality := range []int{90, 82, 72, 60} {
		buf.Reset()
		if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: quality}); err != nil {
			return nil, "", fmt.Errorf("failed to encode JPEG for LINE: %w", err)
		}
		if buf.Len() <= LineMaxImageBytes {
			return buf.Bytes(), ".jpg", nil
		}
	}
	return nil, "", errors.New("image exceeds LINE 10MB file size limit even after compression")
}

func (s *LineService) downloadAndNormalizeImage(ctx context.Context, targetURL string) ([]byte, string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
	if err != nil {
		return nil, "", err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (compatible; BoltHavenBot/1.0)")
	req.Header.Set("Accept", "image/jpeg,image/png,image/*;q=0.9,*/*;q=0.8")

	resp, err := s.mediaClient.Do(req)
	if err != nil {
		return nil, "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, "", fmt.Errorf("remote URL returned HTTP %d", resp.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, LineMaxImageBytes*2))
	if err != nil {
		return nil, "", err
	}
	return normalizeImageBytesForLine(raw)
}

func (s *LineService) hostAndValidateBytes(ctx context.Context, imgBytes []byte, ext string, validateReachable bool) (string, error) {
	sum := sha256.Sum256(imgBytes)
	hashPrefix := hex.EncodeToString(sum[:12])
	filename := fmt.Sprintf("line_%d_%s%s", time.Now().UnixMilli(), hashPrefix, ext)
	contentType := "image/jpeg"
	if ext == ".png" {
		contentType = "image/png"
	}

	var publicURL string
	if s.isR2Configured() {
		objectKey := "line-media/" + filename
		r2URL, err := s.uploadToCloudflareR2(ctx, objectKey, imgBytes, contentType)
		if err != nil {
			return "", fmt.Errorf("failed uploading LINE image to R2 bucket: %w", err)
		}
		publicURL = r2URL
	} else {
		if err := os.MkdirAll(s.storageDir, 0755); err != nil {
			return "", fmt.Errorf("failed creating LINE media directory: %w", err)
		}
		destPath := filepath.Join(s.storageDir, filename)
		if err := os.WriteFile(destPath, imgBytes, 0644); err != nil {
			return "", fmt.Errorf("failed saving LINE media file: %w", err)
		}
		publicURL = s.getPublicMediaBaseURL() + "/storage/uploads/line-media/" + filename
	}

	if !strings.HasPrefix(publicURL, "https://") {
		return "", fmt.Errorf("resolved LINE media URL must use https:// (got %s)", publicURL)
	}

	if validateReachable {
		if _, _, err := s.validateHTTPSImageReachable(ctx, publicURL); err != nil {
			return "", fmt.Errorf("media saved at %s, but public HTTPS reachability check failed (%v); ensure server /storage is deployed at %s or configure CLOUDFLARE_R2_*", publicURL, err, s.getPublicMediaBaseURL())
		}
	}

	return publicURL, nil
}

func (s *LineService) validateHTTPSImageReachable(ctx context.Context, targetURL string) (string, int64, error) {
	if !strings.HasPrefix(strings.ToLower(targetURL), "https://") {
		return "", 0, errors.New("URL must use https:// with TLS 1.2+")
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodHead, targetURL, nil)
	if err != nil {
		return "", 0, err
	}
	req.Header.Set("User-Agent", "line-bot-sdk-check/1.0")
	resp, err := s.mediaClient.Do(req)
	if err != nil {
		return "", 0, err
	}
	resp.Body.Close()

	// Fallback to lightweight Range GET if server rejects HEAD (405/403/501)
	if resp.StatusCode == http.StatusMethodNotAllowed || resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusNotImplemented {
		getReq, gErr := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
		if gErr != nil {
			return "", 0, gErr
		}
		getReq.Header.Set("User-Agent", "line-bot-sdk-check/1.0")
		getReq.Header.Set("Range", "bytes=0-1023")
		getResp, gErr := s.mediaClient.Do(getReq)
		if gErr != nil {
			return "", 0, gErr
		}
		defer getResp.Body.Close()
		_, _ = io.ReadAll(io.LimitReader(getResp.Body, 1024))
		if getResp.StatusCode < 200 || getResp.StatusCode >= 300 {
			return "", 0, fmt.Errorf("HTTP %d", getResp.StatusCode)
		}
		return strings.ToLower(getResp.Header.Get("Content-Type")), getResp.ContentLength, nil
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", 0, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	ct := strings.ToLower(resp.Header.Get("Content-Type"))
	if strings.Contains(ct, "text/html") {
		return ct, resp.ContentLength, errors.New("URL returned HTML instead of an image")
	}
	return ct, resp.ContentLength, nil
}

func (s *LineService) isR2Configured() bool {
	endpoint := getLineEnv("CLOUDFLARE_R2_ENDPOINT")
	accessKey := getLineEnv("CLOUDFLARE_R2_ACCESS_KEY")
	secretKey := getLineEnv("CLOUDFLARE_R2_SECRET_KEY")
	bucket := getLineEnv("CLOUDFLARE_R2_BUCKET")
	publicURL := getLineEnv("CLOUDFLARE_R2_PUBLIC_URL")
	return endpoint != "" &&
		accessKey != "" &&
		secretKey != "" &&
		bucket != "" &&
		strings.HasPrefix(publicURL, "https://") &&
		!strings.Contains(accessKey, "your_r2_")
}

// uploadToCloudflareR2 uploads bytes to S3-compatible Cloudflare R2 using AWS Signature Version 4.
func (s *LineService) uploadToCloudflareR2(ctx context.Context, key string, data []byte, contentType string) (string, error) {
	endpoint := strings.TrimRight(getLineEnv("CLOUDFLARE_R2_ENDPOINT"), "/")
	accessKey := getLineEnv("CLOUDFLARE_R2_ACCESS_KEY")
	secretKey := getLineEnv("CLOUDFLARE_R2_SECRET_KEY")
	bucket := getLineEnv("CLOUDFLARE_R2_BUCKET")
	publicBase := strings.TrimRight(getLineEnv("CLOUDFLARE_R2_PUBLIC_URL"), "/")

	uploadURL := fmt.Sprintf("%s/%s/%s", endpoint, bucket, key)
	u, err := url.Parse(uploadURL)
	if err != nil {
		return "", err
	}

	now := time.Now().UTC()
	amzDate := now.Format("20060102T150405Z")
	dateStamp := now.Format("20060102")
	region := "auto"
	service := "s3"

	payloadSum := sha256.Sum256(data)
	payloadHash := hex.EncodeToString(payloadSum[:])

	canonicalHeaders := fmt.Sprintf("host:%s\nx-amz-content-sha256:%s\nx-amz-date:%s\n", u.Host, payloadHash, amzDate)
	signedHeaders := "host;x-amz-content-sha256;x-amz-date"
	canonicalRequest := strings.Join([]string{
		http.MethodPut,
		u.EscapedPath(),
		"",
		canonicalHeaders,
		signedHeaders,
		payloadHash,
	}, "\n")

	crHash := sha256.Sum256([]byte(canonicalRequest))
	credentialScope := fmt.Sprintf("%s/%s/%s/aws4_request", dateStamp, region, service)
	stringToSign := strings.Join([]string{
		"AWS4-HMAC-SHA256",
		amzDate,
		credentialScope,
		hex.EncodeToString(crHash[:]),
	}, "\n")

	kDate := hmacSHA256([]byte("AWS4"+secretKey), dateStamp)
	kRegion := hmacSHA256(kDate, region)
	kService := hmacSHA256(kRegion, service)
	kSigning := hmacSHA256(kService, "aws4_request")
	signature := hex.EncodeToString(hmacSHA256(kSigning, stringToSign))

	authHeader := fmt.Sprintf(
		"AWS4-HMAC-SHA256 Credential=%s/%s, SignedHeaders=%s, Signature=%s",
		accessKey, credentialScope, signedHeaders, signature,
	)

	req, err := http.NewRequestWithContext(ctx, http.MethodPut, uploadURL, bytes.NewReader(data))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("x-amz-date", amzDate)
	req.Header.Set("x-amz-content-sha256", payloadHash)
	req.Header.Set("Authorization", authHeader)

	resp, err := s.mediaClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
		return "", fmt.Errorf("R2 HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(errBody)))
	}

	return fmt.Sprintf("%s/%s", publicBase, key), nil
}

func hmacSHA256(key []byte, data string) []byte {
	mac := hmac.New(sha256.New, key)
	_, _ = mac.Write([]byte(data))
	return mac.Sum(nil)
}

// PushMessage resolves credentials, validates & hosts image assets, and calls LINE Messaging API Push.
func (s *LineService) PushMessage(ctx context.Context, req LinePushRequest) (*LinePushResult, error) {
	creds, credErr := s.resolveCredentials(req.ProfileID, req.ProfileKey, req.OverrideGroupID, req.OverrideToken)
	result := &LinePushResult{
		ProfileID:     creds.ProfileID,
		ProfileKey:    creds.ProfileKey,
		ProfileName:   creds.ProfileName,
		TokenSource:   creds.TokenSource,
		TargetGroupID: creds.GroupID,
		Timestamp:     time.Now(),
	}

	failAndLog := func(httpStatus int, errMsg, lineDetails, rawResp string) (*LinePushResult, error) {
		safeErr := redactTokenInText(errMsg, creds.Token)
		safeRaw := redactTokenInText(rawResp, creds.Token)
		result.Success = false
		result.HTTPStatus = httpStatus
		result.Error = safeErr
		result.LineErrorDetails = lineDetails
		result.RawResponse = safeRaw
		s.saveSendLog(req, creds, result)
		return result, errors.New(safeErr)
	}

	if credErr != nil {
		return failAndLog(400, credErr.Error(), "", "")
	}
	if strings.TrimSpace(creds.Token) == "" {
		return failAndLog(401, "LINE Channel Access Token is not configured. Add a token in the LINE Send profile settings or set LINE_CHANNEL_ACCESS_TOKEN on the server.", "", "")
	}
	if strings.TrimSpace(creds.GroupID) == "" {
		return failAndLog(400, "Target LINE Group ID ('to') is required.", "", "")
	}

	includeText := req.IncludeText == nil || *req.IncludeText
	includeImages := req.IncludeImages == nil || *req.IncludeImages
	validateReachable := req.ValidateReachable == nil || *req.ValidateReachable

	rawLink := strings.TrimSpace(req.LinkURL)
	linkMode := normalizeLineLinkMode(req.LinkMode, rawLink != "")
	var validLinkURL string
	if rawLink != "" && linkMode != LineLinkModeNone {
		requireHTTPS := linkMode == LineLinkModeFlexCard || linkMode == LineLinkModeTemplateButton
		validated, linkErr := validateLineLinkURL(rawLink, requireHTTPS)
		if linkErr != nil {
			return failAndLog(400, linkErr.Error(), "", "")
		}
		validLinkURL = validated
		result.LinkURL = validLinkURL
		result.LinkMode = linkMode
	}

	rawImageInputs := make([]string, 0, len(req.Images)+len(req.ImageItems))
	for _, u := range req.Images {
		if strings.TrimSpace(u) != "" {
			rawImageInputs = append(rawImageInputs, strings.TrimSpace(u))
		}
	}
	for _, item := range req.ImageItems {
		cand := strings.TrimSpace(item.CanvaExportURL)
		if cand == "" {
			cand = strings.TrimSpace(item.URL)
		}
		if cand == "" {
			cand = strings.TrimSpace(item.CanvaURL)
		}
		if cand != "" {
			rawImageInputs = append(rawImageInputs, cand)
		}
	}

	messages := make([]LinePushMessage, 0, LineMaxMessagesPerPush)
	trimmedText := ""
	if includeText {
		trimmedText = strings.TrimSpace(req.Text)
		if validLinkURL != "" && linkMode == LineLinkModeAppendText {
			trimmedText = buildTextWithLink(trimmedText, validLinkURL, req.LinkLabel)
		} else {
			trimmedText = truncateRunes(trimmedText, LineMaxTextLength)
		}
		if trimmedText != "" {
			messages = append(messages, LinePushMessage{
				Type: "text",
				Text: trimmedText,
			})
		}
	} else if validLinkURL != "" && linkMode == LineLinkModeAppendText {
		// Even in images-only toggle, if user explicitly selected "append_text" for a link, emit the link message cleanly.
		linkMsg := buildTextWithLink("", validLinkURL, req.LinkLabel)
		if linkMsg != "" {
			messages = append(messages, LinePushMessage{
				Type: "text",
				Text: linkMsg,
			})
		}
	}

	needsLinkCard := validLinkURL != "" && (linkMode == LineLinkModeFlexCard || linkMode == LineLinkModeTemplateButton)
	reservedLinkCardSlots := 0
	if needsLinkCard {
		reservedLinkCardSlots = 1
	}

	if includeImages && len(rawImageInputs) > 0 {
		remainingSlots := LineMaxMessagesPerPush - len(messages) - reservedLinkCardSlots
		if remainingSlots < 0 {
			remainingSlots = 0
		}
		if len(rawImageInputs) > remainingSlots {
			result.DroppedImageCount = len(rawImageInputs) - remainingSlots
		}
		resolvedURLs := make([]string, 0, remainingSlots)
		for i, rawImg := range rawImageInputs {
			if len(resolvedURLs) >= remainingSlots {
				break
			}
			publicImgURL, imgErr := s.ResolveAndHostImage(ctx, rawImg, validateReachable)
			if imgErr != nil {
				return failAndLog(400, fmt.Sprintf("Image #%d could not be prepared for LINE: %v", i+1, imgErr), "", "")
			}
			resolvedURLs = append(resolvedURLs, publicImgURL)
			messages = append(messages, LinePushMessage{
				Type:               "image",
				OriginalContentURL: publicImgURL,
				PreviewImageURL:    publicImgURL,
			})
		}
		result.ResolvedImageURLs = resolvedURLs
	}

	if needsLinkCard && len(messages) < LineMaxMessagesPerPush {
		messages = append(messages, buildLineLinkCardMessage(linkMode, validLinkURL, req.LinkLabel))
	}

	if len(messages) == 0 {
		return failAndLog(400, "Nothing to send: provide non-empty text, a valid link, or at least one image.", "", "")
	}

	result.MessageCount = len(messages)
	payload := LinePushPayload{
		To:       creds.GroupID,
		Messages: messages,
	}
	payloadBytes, err := json.Marshal(payload)
	if err != nil {
		return failAndLog(500, fmt.Sprintf("failed to marshal LINE payload: %v", err), "", "")
	}

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, s.pushEndpoint, bytes.NewReader(payloadBytes))
	if err != nil {
		return failAndLog(500, fmt.Sprintf("failed to create LINE API request: %v", err), "", "")
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Authorization", "Bearer "+creds.Token)

	resp, err := s.lineClient.Do(httpReq)
	if err != nil {
		return failAndLog(502, fmt.Sprintf("failed calling LINE Push API: %v", err), "", "")
	}
	defer resp.Body.Close()

	respBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 16*1024))
	rawResp := strings.TrimSpace(string(respBytes))
	result.HTTPStatus = resp.StatusCode
	result.LineRequestID = strings.TrimSpace(resp.Header.Get("X-Line-Request-Id"))
	result.RawResponse = redactTokenInText(rawResp, creds.Token)

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		lineMsg, lineDetails := parseLineErrorBody(respBytes)
		errSummary := fmt.Sprintf("LINE API HTTP %d", resp.StatusCode)
		if lineMsg != "" {
			errSummary = fmt.Sprintf("LINE API HTTP %d: %s", resp.StatusCode, lineMsg)
		}
		if lineDetails != "" {
			errSummary = fmt.Sprintf("%s (%s)", errSummary, lineDetails)
		}
		result.Success = false
		result.Error = redactTokenInText(errSummary, creds.Token)
		result.LineErrorDetails = lineDetails
		s.saveSendLog(req, creds, result)
		return result, errors.New(result.Error)
	}

	result.Success = true
	s.saveSendLog(req, creds, result)
	return result, nil
}

// TestConnection verifies Channel Access Token via /v2/bot/info, verifies group access via /v2/bot/group/{id}/summary,
// and optionally pushes a real test message when req.SendTestMessage is true.
func (s *LineService) TestConnection(ctx context.Context, req LineTestRequest) (*LineTestResult, error) {
	creds, credErr := s.resolveCredentials(req.ProfileID, req.ProfileKey, req.OverrideGroupID, req.OverrideToken)
	res := &LineTestResult{
		ProfileName:   creds.ProfileName,
		TokenSource:   creds.TokenSource,
		TokenHint:     TokenHint(creds.Token),
		TargetGroupID: creds.GroupID,
		Timestamp:     time.Now(),
	}

	if credErr != nil {
		res.HTTPStatus = 400
		res.Error = credErr.Error()
		return res, credErr
	}
	if strings.TrimSpace(creds.Token) == "" {
		res.HTTPStatus = 401
		res.Error = "No LINE Channel Access Token configured. Save a token on the profile or set LINE_CHANNEL_ACCESS_TOKEN on the server."
		return res, errors.New(res.Error)
	}

	infoReq, err := http.NewRequestWithContext(ctx, http.MethodGet, s.infoEndpoint, nil)
	if err != nil {
		res.HTTPStatus = 500
		res.Error = err.Error()
		return res, err
	}
	infoReq.Header.Set("Authorization", "Bearer "+creds.Token)

	infoResp, err := s.lineClient.Do(infoReq)
	if err != nil {
		res.HTTPStatus = 502
		res.Error = redactTokenInText(fmt.Sprintf("LINE bot info request failed: %v", err), creds.Token)
		return res, errors.New(res.Error)
	}
	defer infoResp.Body.Close()

	infoBytes, _ := io.ReadAll(io.LimitReader(infoResp.Body, 8192))
	res.HTTPStatus = infoResp.StatusCode
	if infoResp.StatusCode < 200 || infoResp.StatusCode >= 300 {
		lineMsg, _ := parseLineErrorBody(infoBytes)
		res.Error = fmt.Sprintf("LINE token check failed (HTTP %d): %s", infoResp.StatusCode, lineMsg)
		s.updateProfileTestStatus(creds.Profile, "error", res.Error, "", "")
		return res, errors.New(res.Error)
	}

	var botInfo struct {
		UserID      string `json:"userId"`
		BasicID     string `json:"basicId"`
		DisplayName string `json:"displayName"`
		PictureURL  string `json:"pictureUrl"`
	}
	if err := json.Unmarshal(infoBytes, &botInfo); err == nil {
		res.BotDisplayName = botInfo.DisplayName
		res.BotBasicID = botInfo.BasicID
		res.BotPictureURL = botInfo.PictureURL
	}

	// Optional group summary check if group ID looks like a LINE Group ID (C...)
	if strings.HasPrefix(creds.GroupID, "C") {
		summaryURL := fmt.Sprintf("https://api.line.me/v2/bot/group/%s/summary", url.PathEscape(creds.GroupID))
		if gReq, gErr := http.NewRequestWithContext(ctx, http.MethodGet, summaryURL, nil); gErr == nil {
			gReq.Header.Set("Authorization", "Bearer "+creds.Token)
			if gResp, gDoErr := s.lineClient.Do(gReq); gDoErr == nil {
				gBytes, _ := io.ReadAll(io.LimitReader(gResp.Body, 4096))
				gResp.Body.Close()
				if gResp.StatusCode >= 200 && gResp.StatusCode < 300 {
					var gSum struct {
						GroupName string `json:"groupName"`
					}
					if json.Unmarshal(gBytes, &gSum) == nil {
						res.GroupName = gSum.GroupName
						res.GroupVerified = true
					}
				} else {
					lineMsg, _ := parseLineErrorBody(gBytes)
					res.GroupVerifyNote = fmt.Sprintf("Group summary returned HTTP %d (%s). Ensure the bot has been invited to group %s.", gResp.StatusCode, lineMsg, creds.GroupID)
				}
			}
		}
	}

	if req.SendTestMessage {
		testText := strings.TrimSpace(req.TestText)
		if testText == "" {
			testText = fmt.Sprintf("BoltHaven LINE Send test from %s (%s)", creds.ProfileName, time.Now().Format("2006-01-02 15:04:05"))
		}
		var imgs []string
		if strings.TrimSpace(req.TestImageURL) != "" {
			imgs = append(imgs, strings.TrimSpace(req.TestImageURL))
		}
		pushRes, pushErr := s.PushMessage(ctx, LinePushRequest{
			ProfileID:       req.ProfileID,
			ProfileKey:      req.ProfileKey,
			NodeID:          "line-test",
			NodeTitle:       "LINE Connection Test",
			OverrideGroupID: req.OverrideGroupID,
			OverrideToken:   req.OverrideToken,
			Text:            testText,
			Images:          imgs,
			LinkURL:         strings.TrimSpace(req.TestLinkURL),
			LinkMode:        strings.TrimSpace(req.TestLinkMode),
		})
		res.PushTestResult = pushRes
		if pushErr != nil {
			res.HTTPStatus = pushRes.HTTPStatus
			res.Error = pushErr.Error()
			s.updateProfileTestStatus(creds.Profile, "error", res.Error, res.BotDisplayName, res.BotBasicID)
			return res, pushErr
		}
	}

	res.Success = true
	statusMsg := fmt.Sprintf("Verified %s (%s)", res.BotDisplayName, res.BotBasicID)
	if res.GroupName != "" {
		statusMsg += " · Group: " + res.GroupName
	}
	s.updateProfileTestStatus(creds.Profile, "verified", statusMsg, res.BotDisplayName, res.BotBasicID)
	return res, nil
}

func (s *LineService) updateProfileTestStatus(profile *models.LineProfile, status, msg, botName, botBasicID string) {
	if database.DB == nil || profile == nil || profile.ID == 0 {
		return
	}
	now := time.Now()
	updates := map[string]interface{}{
		"last_test_status":  status,
		"last_test_message": msg,
		"last_tested_at":    &now,
	}
	if botName != "" {
		updates["bot_display_name"] = botName
	}
	if botBasicID != "" {
		updates["bot_basic_id"] = botBasicID
	}
	_ = database.DB.Model(&models.LineProfile{}).Where("id = ?", profile.ID).Updates(updates).Error
}

func (s *LineService) saveSendLog(req LinePushRequest, creds resolvedLineCredentials, res *LinePushResult) {
	if database.DB == nil {
		return
	}
	preview := strings.TrimSpace(req.Text)
	if preview == "" && res.LinkURL != "" {
		preview = res.LinkURL
	} else if res.LinkURL != "" && !strings.Contains(preview, res.LinkURL) {
		preview = preview + " · " + res.LinkURL
	}
	preview = truncateRunes(preview, 240)
	imgsJSON, _ := json.Marshal(res.ResolvedImageURLs)
	status := "error"
	if res.Success {
		status = "success"
	}
	entry := models.LineSendLog{
		ProfileID:     creds.ProfileID,
		ProfileKey:    creds.ProfileKey,
		ProfileName:   creds.ProfileName,
		NodeID:        strings.TrimSpace(req.NodeID),
		NodeTitle:     strings.TrimSpace(req.NodeTitle),
		TargetGroupID: creds.GroupID,
		MessageCount:  res.MessageCount,
		TextPreview:   preview,
		ImageURLsJSON: string(imgsJSON),
		HTTPStatus:    res.HTTPStatus,
		Status:        status,
		ErrorMessage:  res.Error,
		LineRequestID: res.LineRequestID,
		RawResponse:   res.RawResponse,
	}
	_ = database.DB.Create(&entry).Error
}

// ListLogs retrieves recent LINE push logs filtered optionally by node_id.
func (s *LineService) ListLogs(nodeID string, limit int) ([]models.LineSendLog, error) {
	if database.DB == nil {
		return []models.LineSendLog{}, nil
	}
	if limit <= 0 || limit > 100 {
		limit = 25
	}
	q := database.DB.Order("created_at desc").Limit(limit)
	if strings.TrimSpace(nodeID) != "" {
		q = q.Where("node_id = ?", strings.TrimSpace(nodeID))
	}
	var logs []models.LineSendLog
	if err := q.Find(&logs).Error; err != nil {
		return nil, err
	}
	for i := range logs {
		if logs[i].ImageURLsJSON != "" {
			_ = json.Unmarshal([]byte(logs[i].ImageURLsJSON), &logs[i].ImageURLs)
		}
	}
	return logs, nil
}

func parseLineErrorBody(body []byte) (string, string) {
	var parsed struct {
		Message string `json:"message"`
		Details []struct {
			Message  string `json:"message"`
			Property string `json:"property"`
		} `json:"details"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		raw := strings.TrimSpace(string(body))
		if len(raw) > 300 {
			raw = raw[:300]
		}
		return raw, ""
	}
	var detailsParts []string
	for _, d := range parsed.Details {
		if d.Property != "" && d.Message != "" {
			detailsParts = append(detailsParts, fmt.Sprintf("%s: %s", d.Property, d.Message))
		} else if d.Message != "" {
			detailsParts = append(detailsParts, d.Message)
		}
	}
	return parsed.Message, strings.Join(detailsParts, "; ")
}

func truncateRunes(s string, maxLen int) string {
	if maxLen <= 0 {
		return ""
	}
	runes := []rune(s)
	if len(runes) <= maxLen {
		return s
	}
	if maxLen <= 3 {
		return string(runes[:maxLen])
	}
	return string(runes[:maxLen-3]) + "..."
}

func normalizeLineLinkMode(raw string, hasLink bool) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "none", "off", "disabled":
		return LineLinkModeNone
	case "flex", "flex_card", "card":
		return LineLinkModeFlexCard
	case "template", "template_button", "button":
		return LineLinkModeTemplateButton
	case "append", "append_text", "text":
		return LineLinkModeAppendText
	default:
		if hasLink {
			return LineLinkModeAppendText
		}
		return LineLinkModeNone
	}
}

func validateLineLinkURL(raw string, requireHTTPS bool) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", nil
	}
	parsed, err := url.ParseRequestURI(trimmed)
	if err != nil {
		return "", fmt.Errorf("invalid Link / Album URL %q: %w", trimmed, err)
	}
	scheme := strings.ToLower(parsed.Scheme)
	if requireHTTPS {
		if scheme != "https" {
			return "", errors.New("LINE link card / URI button requires a valid https:// URL")
		}
	} else if scheme != "https" && scheme != "http" {
		return "", errors.New("Link / Album URL must start with https:// or http://")
	}
	if strings.TrimSpace(parsed.Hostname()) == "" {
		return "", fmt.Errorf("Link / Album URL %q must include a valid host name", trimmed)
	}
	if len(trimmed) > LineMaxLinkURILength {
		return "", fmt.Errorf("Link / Album URL exceeds LINE's %d-character URI limit", LineMaxLinkURILength)
	}
	return trimmed, nil
}

func buildTextWithLink(baseText, linkURL, linkLabel string) string {
	trimmedBase := strings.TrimSpace(baseText)
	trimmedURL := strings.TrimSpace(linkURL)
	if trimmedURL == "" || strings.Contains(trimmedBase, trimmedURL) {
		return truncateRunes(trimmedBase, LineMaxTextLength)
	}

	lbl := strings.TrimSpace(linkLabel)
	if lbl == "" {
		lbl = "Full Photos / Details:"
	}
	var line string
	if strings.HasSuffix(lbl, ":") {
		line = lbl + " " + trimmedURL
	} else {
		line = lbl + ": " + trimmedURL
	}

	if trimmedBase == "" {
		return truncateRunes(line, LineMaxTextLength)
	}

	sepAndLine := "\n\n" + line
	sepLineRunes := len([]rune(sepAndLine))
	if sepLineRunes >= LineMaxTextLength {
		return truncateRunes(line, LineMaxTextLength)
	}

	maxBaseLen := LineMaxTextLength - sepLineRunes
	truncatedBase := truncateRunes(trimmedBase, maxBaseLen)
	return truncatedBase + sepAndLine
}

func buildLineLinkCardMessage(mode, linkURL, linkLabel string) LinePushMessage {
	rawLabel := strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(linkLabel), ":"))
	if rawLabel == "" {
		rawLabel = "View Full Album"
	}
	altText := truncateRunes(fmt.Sprintf("%s: %s", rawLabel, linkURL), LineMaxAltTextLength)

	if mode == LineLinkModeTemplateButton {
		btnLabel := truncateRunes(rawLabel, 20)
		titleText := truncateRunes(rawLabel, 40)
		bodyText := truncateRunes("Open link for full photos & listing details", 60)
		return LinePushMessage{
			Type:    "template",
			AltText: altText,
			Template: map[string]interface{}{
				"type":  "buttons",
				"title": titleText,
				"text":  bodyText,
				"actions": []map[string]interface{}{
					{
						"type":  "uri",
						"label": btnLabel,
						"uri":   linkURL,
					},
				},
			},
		}
	}

	// Default rich Flex Message bubble with green CTA button
	flexBtnLabel := truncateRunes(rawLabel, 40)
	return LinePushMessage{
		Type:    "flex",
		AltText: altText,
		Contents: map[string]interface{}{
			"type": "bubble",
			"size": "kilo",
			"body": map[string]interface{}{
				"type":    "box",
				"layout":  "vertical",
				"spacing": "sm",
				"contents": []map[string]interface{}{
					{
						"type":   "text",
						"text":   rawLabel,
						"weight": "bold",
						"size":   "md",
						"color":  "#111827",
						"wrap":   true,
					},
					{
						"type":     "text",
						"text":     linkURL,
						"size":     "xs",
						"color":    "#6B7280",
						"wrap":     true,
						"maxLines": 2,
					},
				},
			},
			"footer": map[string]interface{}{
				"type":    "box",
				"layout":  "vertical",
				"spacing": "sm",
				"contents": []map[string]interface{}{
					{
						"type":   "button",
						"style":  "primary",
						"color":  "#06C755",
						"height": "sm",
						"action": map[string]interface{}{
							"type":  "uri",
							"label": flexBtnLabel,
							"uri":   linkURL,
						},
					},
				},
			},
		},
	}
}
