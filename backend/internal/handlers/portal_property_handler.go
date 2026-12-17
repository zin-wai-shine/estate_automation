package handlers

import (
	"crypto/sha1"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/zinwaishine/estate-automate/backend/internal/database"
	"github.com/zinwaishine/estate-automate/backend/internal/models"
	"github.com/zinwaishine/estate-automate/backend/internal/services"
	"gorm.io/gorm"
)

type PortalPropertyDTO struct {
	ID              uint      `json:"id"`
	Slug            string    `json:"slug"`
	ListingCode     string    `json:"listing_code"`
	Title           string    `json:"title"`
	CondoName       string    `json:"condo_name"`
	ListingType     string    `json:"listing_type"`
	PropertyType    string    `json:"property_type"`
	Price           float64   `json:"price"`
	Currency        string    `json:"currency"`
	Bedrooms        int       `json:"bedrooms"`
	Bathrooms       int       `json:"bathrooms"`
	SizeSqm         float64   `json:"size_sqm"`
	Floor           string    `json:"floor"`
	District        string    `json:"district"`
	BtsMrt          string    `json:"bts_mrt"`
	Address         string    `json:"address"`
	PetFriendly     bool      `json:"pet_friendly"`
	Furnished       string    `json:"furnished"`
	Highlights      []string  `json:"highlights"`
	Description     string    `json:"description"`
	AISummary       string    `json:"ai_summary"`
	Images          []string  `json:"images"`
	ThumbnailURL    string    `json:"thumbnail_url"`
	ContactLine     string    `json:"contact_line"`
	ContactPhone    string    `json:"contact_phone"`
	ContactWhatsapp string    `json:"contact_whatsapp"`
	SourceCanvasID  string    `json:"source_canvas_id"`
	SourceBoxID     string    `json:"source_box_id"`
	SourceURL       string    `json:"source_url"`
	AIModelUsed     string    `json:"ai_model_used"`
	Status          string    `json:"status"`
	ViewCount       int       `json:"view_count"`
	InquiryCount    int64     `json:"inquiry_count"`
	CreatedAt       time.Time `json:"created_at"`
	UpdatedAt       time.Time `json:"updated_at"`
}

type PublicSearchFilters struct {
	Q            string   `json:"q"`
	ListingType  string   `json:"listing_type"`  // rent | sale | ""
	PropertyType string   `json:"property_type"` // condo | house | townhouse | penthouse | land | ""
	MinPrice     float64  `json:"min_price"`
	MaxPrice     float64  `json:"max_price"`
	Bedrooms     *int     `json:"bedrooms"`
	Bathrooms    *int     `json:"bathrooms"`
	MinSqm       float64  `json:"min_sqm"`
	MaxSqm       float64  `json:"max_sqm"`
	District     string   `json:"district"`
	BtsMrt       string   `json:"bts_mrt"`
	PetFriendly  *bool    `json:"pet_friendly"`
	Sort         string   `json:"sort"`
}

func parseJSONStringSlice(raw string) []string {
	var out []string
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return []string{}
	}
	if err := json.Unmarshal([]byte(trimmed), &out); err == nil && out != nil {
		cleaned := make([]string, 0, len(out))
		for _, item := range out {
			if s := strings.TrimSpace(item); s != "" {
				cleaned = append(cleaned, s)
			}
		}
		return cleaned
	}
	return []string{}
}

func portalPropertyToDTO(p models.PortalProperty, inquiryCount int64) PortalPropertyDTO {
	imgs := parseJSONStringSlice(p.ImagesJSON)
	thumb := strings.TrimSpace(p.ThumbnailURL)
	if thumb == "" && len(imgs) > 0 {
		thumb = imgs[0]
	}
	return PortalPropertyDTO{
		ID:              p.ID,
		Slug:            p.Slug,
		ListingCode:     p.ListingCode,
		Title:           p.Title,
		CondoName:       p.CondoName,
		ListingType:     p.ListingType,
		PropertyType:    p.PropertyType,
		Price:           p.Price,
		Currency:        p.Currency,
		Bedrooms:        p.Bedrooms,
		Bathrooms:       p.Bathrooms,
		SizeSqm:         p.SizeSqm,
		Floor:           p.Floor,
		District:        p.District,
		BtsMrt:          p.BtsMrt,
		Address:         p.Address,
		PetFriendly:     p.PetFriendly,
		Furnished:       p.Furnished,
		Highlights:      parseJSONStringSlice(p.HighlightsJSON),
		Description:     p.Description,
		AISummary:       p.AISummary,
		Images:          imgs,
		ThumbnailURL:    thumb,
		ContactLine:     p.ContactLine,
		ContactPhone:    p.ContactPhone,
		ContactWhatsapp: p.ContactWhatsapp,
		SourceCanvasID:  p.SourceCanvasID,
		SourceBoxID:     p.SourceBoxID,
		SourceURL:       p.SourceURL,
		AIModelUsed:     p.AIModelUsed,
		Status:          p.Status,
		ViewCount:       p.ViewCount,
		InquiryCount:    inquiryCount,
		CreatedAt:       p.CreatedAt,
		UpdatedAt:       p.UpdatedAt,
	}
}

func slugifyPortalTitle(title, condo string) string {
	base := strings.TrimSpace(condo)
	if base == "" {
		base = strings.TrimSpace(title)
	}
	if base == "" {
		base = "property"
	}
	lower := strings.ToLower(base)
	reg := regexp.MustCompile(`[^a-z0-9]+`)
	clean := strings.Trim(reg.ReplaceAllString(lower, "-"), "-")
	if clean == "" {
		clean = "listing"
	}
	if len(clean) > 48 {
		clean = strings.Trim(clean[:48], "-")
	}
	suffix := fmt.Sprintf("%x", time.Now().UnixNano()%0xfffff)
	return fmt.Sprintf("%s-%s", clean, suffix)
}

func savePortalImages(slug string, rawImages []string) []string {
	if len(rawImages) == 0 {
		return []string{}
	}
	dir := filepath.Join("storage", "portal", slug)
	_ = os.MkdirAll(dir, 0755)

	seen := make(map[string]bool)
	result := make([]string, 0, len(rawImages))

	for idx, raw := range rawImages {
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" {
			continue
		}
		if strings.HasPrefix(trimmed, "data:image/") {
			parts := strings.SplitN(trimmed, ",", 2)
			if len(parts) != 2 {
				continue
			}
			header := strings.ToLower(parts[0])
			ext := "jpg"
			if strings.Contains(header, "image/png") {
				ext = "png"
			} else if strings.Contains(header, "image/webp") {
				ext = "webp"
			} else if strings.Contains(header, "image/gif") {
				ext = "gif"
			}
			decoded, err := base64.StdEncoding.DecodeString(parts[1])
			if err != nil || len(decoded) == 0 {
				continue
			}
			sum := sha1.Sum(decoded)
			hashShort := hex.EncodeToString(sum[:])[:10]
			filename := fmt.Sprintf("img_%02d_%s.%s", idx+1, hashShort, ext)
			fullPath := filepath.Join(dir, filename)
			if writeErr := os.WriteFile(fullPath, decoded, 0644); writeErr != nil {
				continue
			}
			publicPath := "/storage/portal/" + slug + "/" + filename
			if !seen[publicPath] {
				seen[publicPath] = true
				result = append(result, publicPath)
			}
			continue
		}

		if strings.HasPrefix(trimmed, "/storage/") || strings.HasPrefix(trimmed, "http://") || strings.HasPrefix(trimmed, "https://") {
			if !seen[trimmed] {
				seen[trimmed] = true
				result = append(result, trimmed)
			}
		}
	}
	return result
}

func callPortalAI(systemPrompt, userContent, providerOverride, modelOverride, apiKeyOverride, baseURLOverride string) (string, string, error) {
	provider := strings.ToLower(strings.TrimSpace(providerOverride))
	model := strings.TrimSpace(modelOverride)
	apiKey := strings.TrimSpace(apiKeyOverride)
	baseURL := strings.TrimSpace(baseURLOverride)

	if provider == "" && model != "" {
		lowerModel := strings.ToLower(model)
		if services.IsRunwareModelID(model) {
			provider = "runware_ai"
		} else if strings.HasPrefix(lowerModel, "gpt-") || strings.HasPrefix(lowerModel, "o1") || strings.HasPrefix(lowerModel, "o3") || strings.HasPrefix(lowerModel, "o4") {
			provider = "openai"
		} else if strings.HasPrefix(lowerModel, "gemini") {
			provider = "google_ai"
		}
	}

	var lastErr error
	if provider == "custom_openai" || baseURL != "" {
		out, err := googleAIService.GenerateContentWithCustomOpenAI(systemPrompt, userContent, apiKey, baseURL, model)
		if err == nil && strings.TrimSpace(out) != "" {
			return out, model, nil
		}
		lastErr = err
		fmt.Printf("[PortalAI] custom_openai failed (model=%s, base_url=%s): %v\n", model, baseURL, err)
	} else if provider == "laozhang_ai" || provider == "laozhang" {
		if model == "" {
			model = "deepseek-v3"
		}
		out, err := googleAIService.GenerateContentWithLaoZhangAI(systemPrompt, userContent, apiKey, model)
		if err == nil && strings.TrimSpace(out) != "" {
			return out, model, nil
		}
		lastErr = err
		fmt.Printf("[PortalAI] laozhang_ai failed (model=%s): %v\n", model, err)
	} else if provider == "runware_ai" || provider == "runware" || services.IsRunwareModelID(model) {
		runwareSvc := services.NewRunwareService()
		out, err := runwareSvc.GenerateTextWithRunware(systemPrompt, userContent, apiKey, model)
		if err == nil && strings.TrimSpace(out) != "" {
			return out, model, nil
		}
		lastErr = err
		fmt.Printf("[PortalAI] runware_ai failed (model=%s): %v\n", model, err)
	} else if provider == "openai" {
		if model == "" {
			model = os.Getenv("OPENAI_MODEL")
			if model == "" {
				model = "gpt-4o-mini"
			}
		}
		out, err := googleAIService.GenerateContentWithOpenAI(systemPrompt, userContent, apiKey, model)
		if err == nil && strings.TrimSpace(out) != "" {
			return out, model, nil
		}
		lastErr = err
		fmt.Printf("[PortalAI] openai failed (model=%s): %v\n", model, err)
	} else if provider == "google_ai" && model != "" {
		out, err := googleAIService.GenerateContent(systemPrompt, userContent, apiKey, model)
		if err == nil && strings.TrimSpace(out) != "" {
			return out, model, nil
		}
		lastErr = err
		fmt.Printf("[PortalAI] google_ai failed (model=%s): %v\n", model, err)
	}

	// Fallback routing if primary failed or provider was unspecified: Gemini -> LaoZhang -> OpenAI
	if strings.TrimSpace(os.Getenv("GEMINI_API_KEY")) != "" || (provider == "" && apiKey != "") {
		gemModel := os.Getenv("GEMINI_MODEL")
		if gemModel == "" {
			gemModel = "gemini-flash-latest"
		}
		if provider == "google_ai" && model != "" {
			gemModel = model
		}
		out, err := googleAIService.GenerateContent(systemPrompt, userContent, "", gemModel)
		if err == nil && strings.TrimSpace(out) != "" {
			return out, gemModel, nil
		}
		lastErr = err
	}
	if strings.TrimSpace(os.Getenv("LAOZHANG_API_KEY")) != "" {
		lzModel := os.Getenv("LAOZHANG_MODEL")
		if lzModel == "" {
			lzModel = "deepseek-v3"
		}
		out, err := googleAIService.GenerateContentWithLaoZhangAI(systemPrompt, userContent, "", lzModel)
		if err == nil && strings.TrimSpace(out) != "" {
			return out, lzModel, nil
		}
		lastErr = err
	}
	if strings.TrimSpace(os.Getenv("OPENAI_API_KEY")) != "" {
		oaModel := os.Getenv("OPENAI_MODEL")
		if oaModel == "" {
			oaModel = "gpt-4o-mini"
		}
		out, err := googleAIService.GenerateContentWithOpenAI(systemPrompt, userContent, "", oaModel)
		if err == nil && strings.TrimSpace(out) != "" {
			return out, oaModel, nil
		}
		lastErr = err
	}
	if lastErr == nil {
		lastErr = fmt.Errorf("no AI key configured")
	}
	return "", model, lastErr
}

func extractJSONObject(raw string) string {
	trimmed := strings.TrimSpace(raw)
	trimmed = strings.TrimPrefix(trimmed, "```json")
	trimmed = strings.TrimPrefix(trimmed, "```")
	trimmed = strings.TrimSuffix(trimmed, "```")
	trimmed = strings.TrimSpace(trimmed)
	start := strings.Index(trimmed, "{")
	end := strings.LastIndex(trimmed, "}")
	if start >= 0 && end > start {
		return trimmed[start : end+1]
	}
	return trimmed
}

func normalizeListingType(v string) string {
	l := strings.ToLower(strings.TrimSpace(v))
	if strings.Contains(l, "sale") || strings.Contains(l, "sell") || strings.Contains(l, "buy") {
		return "sale"
	}
	return "rent"
}

func normalizePropertyType(v string) string {
	l := strings.ToLower(strings.TrimSpace(v))
	switch {
	case strings.Contains(l, "house") || strings.Contains(l, "villa") || strings.Contains(l, "home"):
		return "house"
	case strings.Contains(l, "townhouse") || strings.Contains(l, "townhome"):
		return "townhouse"
	case strings.Contains(l, "penthouse"):
		return "penthouse"
	case strings.Contains(l, "land") || strings.Contains(l, "plot"):
		return "land"
	case strings.Contains(l, "office") || strings.Contains(l, "commercial") || strings.Contains(l, "retail"):
		return "commercial"
	default:
		return "condo"
	}
}

func fallbackExtractPropertyFromText(rawText string) map[string]interface{} {
	text := strings.TrimSpace(rawText)
	lower := strings.ToLower(text)

	listingType := "rent"
	if strings.Contains(lower, "for sale") || strings.Contains(lower, "selling price") || regexp.MustCompile(`\b\d+(\.\d+)?\s*(m|mb|million)\b`).MatchString(lower) {
		listingType = "sale"
	}

	propType := "condo"
	if strings.Contains(lower, "townhouse") || strings.Contains(lower, "townhome") {
		propType = "townhouse"
	} else if strings.Contains(lower, "detached house") || strings.Contains(lower, "single house") || strings.Contains(lower, "villa") || regexp.MustCompile(`\bhouse\b`).MatchString(lower) {
		propType = "house"
	} else if strings.Contains(lower, "penthouse") {
		propType = "penthouse"
	}

	var price float64
	if m := regexp.MustCompile(`(?i)(\d+(?:\.\d+)?)\s*(?:mb|m\b|million)`).FindStringSubmatch(text); len(m) == 2 {
		if val, err := strconv.ParseFloat(m[1], 64); err == nil {
			price = val * 1000000
			listingType = "sale"
		}
	} else if m := regexp.MustCompile(`(?i)(?:฿|thb|baht|rent|price|sale)[:\s]*([0-9][0-9,]{2,})`).FindStringSubmatch(text); len(m) == 2 {
		numStr := strings.ReplaceAll(m[1], ",", "")
		if val, err := strconv.ParseFloat(numStr, 64); err == nil {
			price = val
		}
	} else if m := regexp.MustCompile(`([0-9][0-9,]{3,})\s*(?:thb|baht|/\s*mo|per month)`).FindStringSubmatch(lower); len(m) == 2 {
		numStr := strings.ReplaceAll(m[1], ",", "")
		if val, err := strconv.ParseFloat(numStr, 64); err == nil {
			price = val
		}
	}

	bedrooms := 1
	if strings.Contains(lower, "studio") {
		bedrooms = 0
	} else if m := regexp.MustCompile(`(?i)(\d+)\s*(?:bed|bedroom|bedrooms|br)\b`).FindStringSubmatch(text); len(m) == 2 {
		if val, err := strconv.Atoi(m[1]); err == nil {
			bedrooms = val
		}
	}

	bathrooms := 1
	if m := regexp.MustCompile(`(?i)(\d+)\s*(?:bath|bathroom|bathrooms|ba)\b`).FindStringSubmatch(text); len(m) == 2 {
		if val, err := strconv.Atoi(m[1]); err == nil && val > 0 {
			bathrooms = val
		}
	}

	var sizeSqm float64
	if m := regexp.MustCompile(`(?i)(\d+(?:\.\d+)?)\s*(?:sq\.?\s*m|sqm|ตร\.?ม\.?)`).FindStringSubmatch(text); len(m) == 2 {
		if val, err := strconv.ParseFloat(m[1], 64); err == nil {
			sizeSqm = val
		}
	}

	floor := ""
	if m := regexp.MustCompile(`(?i)(?:floor|fl\.?|ชั้น)\s*[:#]?\s*(\d{1,3}[a-z]?)`).FindStringSubmatch(text); len(m) == 2 {
		floor = m[1]
	}

	btsMrt := ""
	if m := regexp.MustCompile(`(?i)\b((?:bts|mrt|arl)\s+[a-z][a-z0-9\s\-]{1,28})`).FindStringSubmatch(text); len(m) == 2 {
		rawStation := strings.TrimSpace(strings.Split(m[1], "\n")[0])
		rawStation = regexp.MustCompile(`(?i)\s+(?:price|rent|sale|floor|fl|sqm|bed|bedroom|bath|bathroom|pet|for|with|only|thb|baht|\d{3,}).*$`).ReplaceAllString(rawStation, "")
		btsMrt = strings.TrimSpace(rawStation)
		if len(btsMrt) > 40 {
			btsMrt = btsMrt[:40]
		}
	}

	petFriendly := strings.Contains(lower, "pet friendly") || strings.Contains(lower, "pets allowed") || strings.Contains(lower, "pet-friendly")

	firstLine := ""
	for _, line := range strings.Split(text, "\n") {
		clean := strings.TrimSpace(line)
		if len(clean) >= 6 {
			firstLine = clean
			break
		}
	}
	if len(firstLine) > 100 {
		firstLine = firstLine[:100]
	}
	if firstLine == "" {
		firstLine = "Bangkok Residential Property"
	}

	condoName := ""
	if m := regexp.MustCompile(`(?i)(?:project|condo|building|residence)[:\s]+([^\n\r,]{3,60})`).FindStringSubmatch(text); len(m) == 2 {
		condoName = strings.TrimSpace(m[1])
	}

	return map[string]interface{}{
		"title":        firstLine,
		"condo_name":   condoName,
		"listing_type": listingType,
		"property_type": propType,
		"price":        price,
		"currency":     "THB",
		"bedrooms":     bedrooms,
		"bathrooms":    bathrooms,
		"size_sqm":     sizeSqm,
		"floor":        floor,
		"district":     "",
		"bts_mrt":      btsMrt,
		"pet_friendly": petFriendly,
		"furnished":    "Fully Furnished",
		"highlights":   []string{},
		"description":  text,
		"ai_summary":   firstLine,
	}
}

// ExtractPortalPropertyDetails uses the user-selected AI model to convert raw connected text into clean structured property fields.
func ExtractPortalPropertyDetails(c *fiber.Ctx) error {
	var req struct {
		RawText  string `json:"raw_text"`
		Model    string `json:"model"`
		Provider string `json:"provider"`
		APIKey   string `json:"api_key"`
		BaseURL  string `json:"base_url"`
	}
	if err := c.BodyParser(&req); err != nil || strings.TrimSpace(req.RawText) == "" {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   "raw_text is required",
		})
	}

	systemPrompt := `You are a professional real-estate data extraction engine. Extract structured property listing fields from the user text.
CRITICAL RULES:
- Return ONLY a single valid JSON object. No markdown fences, no commentary.
- Never include emojis anywhere in any field.
- Keep title concise, clean, and informative (e.g. "2 Bed Residence at Ideo Q Sukhumvit 36").
- Use THB integer/number for price (if 12.5M or 12.5 MB, output 12500000 and set listing_type to "sale").
- bedrooms: integer (0 for Studio). bathrooms: integer (default 1). size_sqm: number.
- listing_type: "rent" or "sale".
- property_type: one of "condo", "house", "townhouse", "penthouse", "land", "commercial".
- highlights: array of 3 to 6 short factual feature tags without emojis (e.g. "5 min walk to BTS Thong Lo", "Corner Unit", "Washer & Dryer").
- ai_summary: 1 clean sentence summarizing the property cleanly without emojis.
- description: clean well-formatted property description without emojis or spam hashtags.

JSON schema:
{
  "title": "string",
  "condo_name": "string",
  "listing_type": "rent|sale",
  "property_type": "condo|house|townhouse|penthouse|land|commercial",
  "price": 0,
  "currency": "THB",
  "bedrooms": 1,
  "bathrooms": 1,
  "size_sqm": 0,
  "floor": "string",
  "district": "string",
  "bts_mrt": "string",
  "address": "string",
  "pet_friendly": false,
  "furnished": "Fully Furnished",
  "highlights": ["string"],
  "description": "string",
  "ai_summary": "string"
}`

	aiOut, modelUsed, err := callPortalAI(systemPrompt, req.RawText, req.Provider, req.Model, req.APIKey, req.BaseURL)
	if err == nil && strings.TrimSpace(aiOut) != "" {
		jsonStr := extractJSONObject(aiOut)
		var parsed map[string]interface{}
		if jsonErr := json.Unmarshal([]byte(jsonStr), &parsed); jsonErr == nil {
			if lt, ok := parsed["listing_type"].(string); ok {
				parsed["listing_type"] = normalizeListingType(lt)
			}
			if pt, ok := parsed["property_type"].(string); ok {
				parsed["property_type"] = normalizePropertyType(pt)
			}
			parsed["ai_used"] = true
			parsed["model_used"] = modelUsed
			parsed["success"] = true
			return c.Status(http.StatusOK).JSON(parsed)
		}
	}

	fallback := fallbackExtractPropertyFromText(req.RawText)
	fallback["ai_used"] = false
	fallback["model_used"] = "fallback_parser"
	fallback["success"] = true
	if err != nil {
		fallback["warning"] = err.Error()
	}
	return c.Status(http.StatusOK).JSON(fallback)
}

// ListPortalProperties returns all saved properties for the Desktop Properties List view.
func ListPortalProperties(c *fiber.Ctx) error {
	if database.DB == nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": "Database unavailable"})
	}

	statusFilter := strings.TrimSpace(strings.ToLower(c.Query("status")))
	listingTypeFilter := strings.TrimSpace(strings.ToLower(c.Query("listing_type")))
	qStr := strings.TrimSpace(c.Query("q"))

	tx := database.DB.Model(&models.PortalProperty{})
	if statusFilter != "" && statusFilter != "all" {
		tx = tx.Where("LOWER(status) = ?", statusFilter)
	}
	if listingTypeFilter != "" && listingTypeFilter != "all" {
		tx = tx.Where("LOWER(listing_type) = ?", listingTypeFilter)
	}
	if qStr != "" {
		like := "%" + strings.ToLower(qStr) + "%"
		tx = tx.Where(
			"LOWER(title) LIKE ? OR LOWER(condo_name) LIKE ? OR LOWER(district) LIKE ? OR LOWER(bts_mrt) LIKE ? OR LOWER(listing_code) LIKE ? OR LOWER(description) LIKE ?",
			like, like, like, like, like, like,
		)
	}

	var rows []models.PortalProperty
	if err := tx.Order("updated_at DESC, id DESC").Find(&rows).Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": err.Error()})
	}

	// Count inquiries per property
	type inqCountRow struct {
		PropertyID uint
		Total      int64
	}
	var inqCounts []inqCountRow
	database.DB.Model(&models.PortalInquiry{}).Select("property_id, COUNT(*) as total").Group("property_id").Scan(&inqCounts)
	inqMap := make(map[uint]int64, len(inqCounts))
	for _, r := range inqCounts {
		inqMap[r.PropertyID] = r.Total
	}

	dtos := make([]PortalPropertyDTO, 0, len(rows))
	for _, r := range rows {
		dtos = append(dtos, portalPropertyToDTO(r, inqMap[r.ID]))
	}

	var totalCount, publishedCount, draftCount, newInqCount, rawTotalCount int64
	database.DB.Model(&models.PortalProperty{}).Count(&totalCount)
	database.DB.Model(&models.PortalProperty{}).Where("status = ?", "published").Count(&publishedCount)
	database.DB.Model(&models.PortalProperty{}).Where("status = ?", "draft").Count(&draftCount)
	database.DB.Model(&models.PortalInquiry{}).Where("status = ?", "new").Count(&newInqCount)
	database.DB.Model(&models.PortalRawProperty{}).Count(&rawTotalCount)

	return c.Status(http.StatusOK).JSON(fiber.Map{
		"success":    true,
		"properties": dtos,
		"stats": fiber.Map{
			"total":         totalCount,
			"published":     publishedCount,
			"draft":         draftCount,
			"new_inquiries": newInqCount,
			"raw_total":     rawTotalCount,
		},
	})
}

// CreatePortalProperty saves a property from the Workflow Receiver Box or Desktop Properties List.
func CreatePortalProperty(c *fiber.Ctx) error {
	if database.DB == nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": "Database unavailable"})
	}

	var req struct {
		ListingCode     string   `json:"listing_code"`
		Title           string   `json:"title"`
		CondoName       string   `json:"condo_name"`
		ListingType     string   `json:"listing_type"`
		PropertyType    string   `json:"property_type"`
		Price           float64  `json:"price"`
		Currency        string   `json:"currency"`
		Bedrooms        int      `json:"bedrooms"`
		Bathrooms       int      `json:"bathrooms"`
		SizeSqm         float64  `json:"size_sqm"`
		Floor           string   `json:"floor"`
		District        string   `json:"district"`
		BtsMrt          string   `json:"bts_mrt"`
		Address         string   `json:"address"`
		PetFriendly     bool     `json:"pet_friendly"`
		Furnished       string   `json:"furnished"`
		Highlights      []string `json:"highlights"`
		Description     string   `json:"description"`
		AISummary       string   `json:"ai_summary"`
		Images          []string `json:"images"`
		ContactLine     string   `json:"contact_line"`
		ContactPhone    string   `json:"contact_phone"`
		ContactWhatsapp string   `json:"contact_whatsapp"`
		SourceCanvasID  string   `json:"source_canvas_id"`
		SourceBoxID     string   `json:"source_box_id"`
		SourceURL       string   `json:"source_url"`
		AIModelUsed     string   `json:"ai_model_used"`
		Status          string   `json:"status"`
	}
	if err := c.BodyParser(&req); err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "Invalid JSON payload"})
	}

	title := strings.TrimSpace(req.Title)
	if title == "" {
		title = strings.TrimSpace(req.CondoName)
	}
	if title == "" {
		title = "Untitled Property"
	}

	slug := slugifyPortalTitle(title, req.CondoName)
	savedImages := savePortalImages(slug, req.Images)
	imgsJSON, _ := json.Marshal(savedImages)
	hlJSON, _ := json.Marshal(req.Highlights)

	thumb := ""
	if len(savedImages) > 0 {
		thumb = savedImages[0]
	}

	status := strings.ToLower(strings.TrimSpace(req.Status))
	if status != "published" && status != "draft" && status != "rented" && status != "sold" {
		status = "published"
	}
	currency := strings.TrimSpace(req.Currency)
	if currency == "" {
		currency = "THB"
	}
	furnished := strings.TrimSpace(req.Furnished)
	if furnished == "" {
		furnished = "Fully Furnished"
	}
	bathrooms := req.Bathrooms
	if bathrooms <= 0 {
		bathrooms = 1
	}

	prop := models.PortalProperty{
		Slug:            slug,
		ListingCode:     strings.TrimSpace(req.ListingCode),
		Title:           title,
		CondoName:       strings.TrimSpace(req.CondoName),
		ListingType:     normalizeListingType(req.ListingType),
		PropertyType:    normalizePropertyType(req.PropertyType),
		Price:           req.Price,
		Currency:        currency,
		Bedrooms:        req.Bedrooms,
		Bathrooms:       bathrooms,
		SizeSqm:         req.SizeSqm,
		Floor:           strings.TrimSpace(req.Floor),
		District:        strings.TrimSpace(req.District),
		BtsMrt:          strings.TrimSpace(req.BtsMrt),
		Address:         strings.TrimSpace(req.Address),
		PetFriendly:     req.PetFriendly,
		Furnished:       furnished,
		HighlightsJSON:  string(hlJSON),
		Description:     strings.TrimSpace(req.Description),
		AISummary:       strings.TrimSpace(req.AISummary),
		ImagesJSON:      string(imgsJSON),
		ThumbnailURL:    thumb,
		ContactLine:     strings.TrimSpace(req.ContactLine),
		ContactPhone:    strings.TrimSpace(req.ContactPhone),
		ContactWhatsapp: strings.TrimSpace(req.ContactWhatsapp),
		SourceCanvasID:  strings.TrimSpace(req.SourceCanvasID),
		SourceBoxID:     strings.TrimSpace(req.SourceBoxID),
		SourceURL:       strings.TrimSpace(req.SourceURL),
		AIModelUsed:     strings.TrimSpace(req.AIModelUsed),
		Status:          status,
	}

	if err := database.DB.Create(&prop).Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": err.Error()})
	}

	return c.Status(http.StatusCreated).JSON(fiber.Map{
		"success":  true,
		"property": portalPropertyToDTO(prop, 0),
	})
}

// UpdatePortalProperty updates fields or status of a saved property.
func UpdatePortalProperty(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil || id <= 0 {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "Invalid property ID"})
	}

	var prop models.PortalProperty
	if err := database.DB.First(&prop, id).Error; err != nil {
		return c.Status(http.StatusNotFound).JSON(fiber.Map{"success": false, "error": "Property not found"})
	}

	var req struct {
		ListingCode     *string  `json:"listing_code"`
		Title           *string  `json:"title"`
		CondoName       *string  `json:"condo_name"`
		ListingType     *string  `json:"listing_type"`
		PropertyType    *string  `json:"property_type"`
		Price           *float64 `json:"price"`
		Currency        *string  `json:"currency"`
		Bedrooms        *int     `json:"bedrooms"`
		Bathrooms       *int     `json:"bathrooms"`
		SizeSqm         *float64 `json:"size_sqm"`
		Floor           *string  `json:"floor"`
		District        *string  `json:"district"`
		BtsMrt          *string  `json:"bts_mrt"`
		Address         *string  `json:"address"`
		PetFriendly     *bool    `json:"pet_friendly"`
		Furnished       *string  `json:"furnished"`
		Highlights      []string `json:"highlights"`
		HasHighlights   bool     `json:"has_highlights"`
		Description     *string  `json:"description"`
		AISummary       *string  `json:"ai_summary"`
		Images          []string `json:"images"`
		HasImages       bool     `json:"has_images"`
		ContactLine     *string  `json:"contact_line"`
		ContactPhone    *string  `json:"contact_phone"`
		ContactWhatsapp *string  `json:"contact_whatsapp"`
		Status          *string  `json:"status"`
	}
	if err := c.BodyParser(&req); err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "Invalid JSON payload"})
	}

	if req.ListingCode != nil {
		prop.ListingCode = strings.TrimSpace(*req.ListingCode)
	}
	if req.Title != nil && strings.TrimSpace(*req.Title) != "" {
		prop.Title = strings.TrimSpace(*req.Title)
	}
	if req.CondoName != nil {
		prop.CondoName = strings.TrimSpace(*req.CondoName)
	}
	if req.ListingType != nil {
		prop.ListingType = normalizeListingType(*req.ListingType)
	}
	if req.PropertyType != nil {
		prop.PropertyType = normalizePropertyType(*req.PropertyType)
	}
	if req.Price != nil {
		prop.Price = *req.Price
	}
	if req.Currency != nil && strings.TrimSpace(*req.Currency) != "" {
		prop.Currency = strings.TrimSpace(*req.Currency)
	}
	if req.Bedrooms != nil {
		prop.Bedrooms = *req.Bedrooms
	}
	if req.Bathrooms != nil && *req.Bathrooms > 0 {
		prop.Bathrooms = *req.Bathrooms
	}
	if req.SizeSqm != nil {
		prop.SizeSqm = *req.SizeSqm
	}
	if req.Floor != nil {
		prop.Floor = strings.TrimSpace(*req.Floor)
	}
	if req.District != nil {
		prop.District = strings.TrimSpace(*req.District)
	}
	if req.BtsMrt != nil {
		prop.BtsMrt = strings.TrimSpace(*req.BtsMrt)
	}
	if req.Address != nil {
		prop.Address = strings.TrimSpace(*req.Address)
	}
	if req.PetFriendly != nil {
		prop.PetFriendly = *req.PetFriendly
	}
	if req.Furnished != nil {
		prop.Furnished = strings.TrimSpace(*req.Furnished)
	}
	if req.Highlights != nil || req.HasHighlights {
		hlJSON, _ := json.Marshal(req.Highlights)
		prop.HighlightsJSON = string(hlJSON)
	}
	if req.Description != nil {
		prop.Description = strings.TrimSpace(*req.Description)
	}
	if req.AISummary != nil {
		prop.AISummary = strings.TrimSpace(*req.AISummary)
	}
	if req.Images != nil || req.HasImages {
		savedImgs := savePortalImages(prop.Slug, req.Images)
		imgsJSON, _ := json.Marshal(savedImgs)
		prop.ImagesJSON = string(imgsJSON)
		if len(savedImgs) > 0 {
			prop.ThumbnailURL = savedImgs[0]
		} else {
			prop.ThumbnailURL = ""
		}
	}
	if req.ContactLine != nil {
		prop.ContactLine = strings.TrimSpace(*req.ContactLine)
	}
	if req.ContactPhone != nil {
		prop.ContactPhone = strings.TrimSpace(*req.ContactPhone)
	}
	if req.ContactWhatsapp != nil {
		prop.ContactWhatsapp = strings.TrimSpace(*req.ContactWhatsapp)
	}
	if req.Status != nil {
		st := strings.ToLower(strings.TrimSpace(*req.Status))
		if st == "published" || st == "draft" || st == "rented" || st == "sold" {
			prop.Status = st
		}
	}

	if err := database.DB.Save(&prop).Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": err.Error()})
	}

	var inqCount int64
	database.DB.Model(&models.PortalInquiry{}).Where("property_id = ?", prop.ID).Count(&inqCount)

	return c.Status(http.StatusOK).JSON(fiber.Map{
		"success":  true,
		"property": portalPropertyToDTO(prop, inqCount),
	})
}

// DeletePortalProperty deletes a saved property record.
func DeletePortalProperty(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil || id <= 0 {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "Invalid property ID"})
	}
	if err := database.DB.Delete(&models.PortalProperty{}, id).Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": err.Error()})
	}
	database.DB.Where("property_id = ?", id).Delete(&models.PortalInquiry{})
	return c.Status(http.StatusOK).JSON(fiber.Map{"success": true})
}

// ListPortalInquiries returns customer inquiries for Desktop review.
func ListPortalInquiries(c *fiber.Ctx) error {
	if database.DB == nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": "Database unavailable"})
	}
	var rows []models.PortalInquiry
	if err := database.DB.Order("created_at DESC").Find(&rows).Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": err.Error()})
	}
	return c.Status(http.StatusOK).JSON(fiber.Map{
		"success":   true,
		"inquiries": rows,
	})
}

// UpdatePortalInquiryStatus updates an inquiry's follow-up status.
func UpdatePortalInquiryStatus(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil || id <= 0 {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "Invalid inquiry ID"})
	}
	var req struct {
		Status string `json:"status"`
	}
	if err := c.BodyParser(&req); err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "Invalid JSON"})
	}
	st := strings.ToLower(strings.TrimSpace(req.Status))
	if st != "new" && st != "contacted" && st != "closed" {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "Invalid status"})
	}
	database.DB.Model(&models.PortalInquiry{}).Where("id = ?", id).Update("status", st)
	return c.Status(http.StatusOK).JSON(fiber.Map{"success": true})
}

func applyPublicPropertyFilters(tx *gorm.DB, f PublicSearchFilters) *gorm.DB {
	tx = tx.Where("status = ?", "published")

	if lt := strings.ToLower(strings.TrimSpace(f.ListingType)); lt == "rent" || lt == "sale" {
		tx = tx.Where("LOWER(listing_type) = ?", lt)
	}
	if pt := strings.ToLower(strings.TrimSpace(f.PropertyType)); pt != "" && pt != "all" {
		tx = tx.Where("LOWER(property_type) = ?", pt)
	}
	if f.MinPrice > 0 {
		tx = tx.Where("price >= ?", f.MinPrice)
	}
	if f.MaxPrice > 0 {
		tx = tx.Where("price > 0 AND price <= ?", f.MaxPrice)
	}
	if f.Bedrooms != nil && *f.Bedrooms >= 0 {
		if *f.Bedrooms >= 4 {
			tx = tx.Where("bedrooms >= ?", 4)
		} else {
			tx = tx.Where("bedrooms = ?", *f.Bedrooms)
		}
	}
	if f.Bathrooms != nil && *f.Bathrooms > 0 {
		tx = tx.Where("bathrooms >= ?", *f.Bathrooms)
	}
	if f.MinSqm > 0 {
		tx = tx.Where("size_sqm >= ?", f.MinSqm)
	}
	if f.MaxSqm > 0 {
		tx = tx.Where("size_sqm > 0 AND size_sqm <= ?", f.MaxSqm)
	}
	if d := strings.TrimSpace(f.District); d != "" {
		like := "%" + strings.ToLower(d) + "%"
		tx = tx.Where("(LOWER(district) LIKE ? OR LOWER(address) LIKE ? OR LOWER(title) LIKE ? OR LOWER(description) LIKE ?)", like, like, like, like)
	}
	if bts := strings.TrimSpace(f.BtsMrt); bts != "" {
		like := "%" + strings.ToLower(bts) + "%"
		tx = tx.Where("(LOWER(bts_mrt) LIKE ? OR LOWER(district) LIKE ? OR LOWER(address) LIKE ? OR LOWER(title) LIKE ? OR LOWER(description) LIKE ?)", like, like, like, like, like)
	}
	if f.PetFriendly != nil && *f.PetFriendly {
		tx = tx.Where("pet_friendly = ?", true)
	}
	if q := strings.TrimSpace(f.Q); q != "" {
		for _, tok := range strings.Fields(q) {
			if len(tok) < 2 {
				continue
			}
			like := "%" + strings.ToLower(tok) + "%"
			tx = tx.Where(
				"(LOWER(title) LIKE ? OR LOWER(condo_name) LIKE ? OR LOWER(district) LIKE ? OR LOWER(bts_mrt) LIKE ? OR LOWER(highlights_json) LIKE ? OR LOWER(description) LIKE ? OR LOWER(listing_code) LIKE ?)",
				like, like, like, like, like, like, like,
			)
		}
	}
	return tx
}

func sortOrderClause(sortKey string) string {
	switch strings.ToLower(strings.TrimSpace(sortKey)) {
	case "price_asc":
		return "CASE WHEN price <= 0 THEN 1 ELSE 0 END ASC, price ASC, updated_at DESC"
	case "price_desc":
		return "price DESC, updated_at DESC"
	case "size_desc":
		return "size_sqm DESC, updated_at DESC"
	default:
		return "created_at DESC, id DESC"
	}
}

func queryPublicFacets() fiber.Map {
	var districts []string
	var stations []string
	database.DB.Model(&models.PortalProperty{}).Where("status = ? AND district <> ''", "published").Distinct().Pluck("district", &districts)
	database.DB.Model(&models.PortalProperty{}).Where("status = ? AND bts_mrt <> ''", "published").Distinct().Pluck("bts_mrt", &stations)
	var totalPublished int64
	database.DB.Model(&models.PortalProperty{}).Where("status = ?", "published").Count(&totalPublished)
	return fiber.Map{
		"districts":       districts,
		"bts_stations":    stations,
		"total_published": totalPublished,
	}
}

// PublicListProperties serves fast filtered property listings for the Public Web App Site Mode.
func PublicListProperties(c *fiber.Ctx) error {
	if database.DB == nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": "Database unavailable"})
	}

	var f PublicSearchFilters
	f.Q = c.Query("q")
	f.ListingType = c.Query("listing_type")
	f.PropertyType = c.Query("property_type")
	f.District = c.Query("district")
	f.BtsMrt = c.Query("bts_mrt")
	f.Sort = c.Query("sort", "newest")

	if v, err := strconv.ParseFloat(c.Query("min_price"), 64); err == nil && v > 0 {
		f.MinPrice = v
	}
	if v, err := strconv.ParseFloat(c.Query("max_price"), 64); err == nil && v > 0 {
		f.MaxPrice = v
	}
	if rawBeds := c.Query("bedrooms"); rawBeds != "" {
		if v, err := strconv.Atoi(rawBeds); err == nil && v >= 0 {
			f.Bedrooms = &v
		}
	}
	if rawBaths := c.Query("bathrooms"); rawBaths != "" {
		if v, err := strconv.Atoi(rawBaths); err == nil && v > 0 {
			f.Bathrooms = &v
		}
	}
	if v, err := strconv.ParseFloat(c.Query("min_sqm"), 64); err == nil && v > 0 {
		f.MinSqm = v
	}
	if v, err := strconv.ParseFloat(c.Query("max_sqm"), 64); err == nil && v > 0 {
		f.MaxSqm = v
	}
	if strings.EqualFold(c.Query("pet_friendly"), "true") || c.Query("pet_friendly") == "1" {
		t := true
		f.PetFriendly = &t
	}

	page, _ := strconv.Atoi(c.Query("page", "1"))
	if page < 1 {
		page = 1
	}
	limit, _ := strconv.Atoi(c.Query("limit", "24"))
	if limit < 1 || limit > 60 {
		limit = 24
	}
	offset := (page - 1) * limit

	tx := applyPublicPropertyFilters(database.DB.Model(&models.PortalProperty{}), f)
	var total int64
	tx.Count(&total)

	var rows []models.PortalProperty
	if err := tx.Order(sortOrderClause(f.Sort)).Limit(limit).Offset(offset).Find(&rows).Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": err.Error()})
	}

	dtos := make([]PortalPropertyDTO, 0, len(rows))
	for _, r := range rows {
		dtos = append(dtos, portalPropertyToDTO(r, 0))
	}

	return c.Status(http.StatusOK).JSON(fiber.Map{
		"success":    true,
		"properties": dtos,
		"total":      total,
		"page":       page,
		"limit":      limit,
		"facets":     queryPublicFacets(),
	})
}

// PublicGetProperty returns a single published listing by slug and increments view_count.
func PublicGetProperty(c *fiber.Ctx) error {
	if database.DB == nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": "Database unavailable"})
	}
	slug := strings.TrimSpace(c.Params("slug"))
	if slug == "" {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "Slug required"})
	}
	var prop models.PortalProperty
	if err := database.DB.Where("slug = ? AND status = ?", slug, "published").First(&prop).Error; err != nil {
		return c.Status(http.StatusNotFound).JSON(fiber.Map{"success": false, "error": "Property not found"})
	}
	database.DB.Model(&models.PortalProperty{}).Where("id = ?", prop.ID).UpdateColumn("view_count", gorm.Expr("view_count + 1"))
	prop.ViewCount++
	return c.Status(http.StatusOK).JSON(fiber.Map{
		"success":  true,
		"property": portalPropertyToDTO(prop, 0),
	})
}

func fallbackParseSearchFilters(message string, prev PublicSearchFilters) (PublicSearchFilters, string) {
	lower := strings.ToLower(strings.TrimSpace(message))
	// Only preserve old filters when the message is unmistakably a short follow-up modifier
	isFollowUpModifier := strings.Contains(lower, "instead") ||
		strings.Contains(lower, "cheaper") ||
		strings.Contains(lower, "smaller") ||
		strings.Contains(lower, "bigger") ||
		strings.Contains(lower, "also") ||
		strings.HasPrefix(lower, "what about") ||
		strings.HasPrefix(lower, "how about") ||
		strings.HasPrefix(lower, "make it") ||
		strings.HasPrefix(lower, "with ")

	var next PublicSearchFilters
	if isFollowUpModifier {
		next = prev
	}

	if strings.Contains(lower, "reset") || strings.Contains(lower, "clear all") || strings.Contains(lower, "show all") || strings.Contains(lower, "all properties") || strings.Contains(lower, "everything") {
		next = PublicSearchFilters{}
		return next, "Cleared previous filters and showing all available listings."
	}

	if strings.Contains(lower, "buy") || strings.Contains(lower, "sale") || strings.Contains(lower, "purchase") {
		next.ListingType = "sale"
	} else if strings.Contains(lower, "rent") || strings.Contains(lower, "lease") || strings.Contains(lower, "monthly") {
		next.ListingType = "rent"
	}

	if strings.Contains(lower, "townhouse") || strings.Contains(lower, "townhome") {
		next.PropertyType = "townhouse"
	} else if strings.Contains(lower, "house") || strings.Contains(lower, "villa") {
		next.PropertyType = "house"
	} else if strings.Contains(lower, "penthouse") {
		next.PropertyType = "penthouse"
	} else if strings.Contains(lower, "condo") || strings.Contains(lower, "apartment") {
		next.PropertyType = "condo"
	}

	if strings.Contains(lower, "studio") {
		b := 0
		next.Bedrooms = &b
	} else if m := regexp.MustCompile(`(\d+)\s*(?:bed|bedroom|bedrooms|br)\b`).FindStringSubmatch(lower); len(m) == 2 {
		if v, err := strconv.Atoi(m[1]); err == nil {
			next.Bedrooms = &v
		}
	}

	// Budget detection (supports "between 9000 to 10000", "35k", "35,000", "12m", "12 million")
	if m := regexp.MustCompile(`(?:between\s+)?([0-9][0-9,]{2,})\s*(?:to|and|-|–)\s*([0-9][0-9,]{2,})`).FindStringSubmatch(lower); len(m) == 3 {
		vMin, e1 := strconv.ParseFloat(strings.ReplaceAll(m[1], ",", ""), 64)
		vMax, e2 := strconv.ParseFloat(strings.ReplaceAll(m[2], ",", ""), 64)
		if e1 == nil && e2 == nil && vMax >= vMin {
			next.MinPrice = vMin
			next.MaxPrice = vMax
		}
	} else if m := regexp.MustCompile(`(?:under|below|max|less than|<=|<|budget|around|within)?\s*(\d+(?:\.\d+)?)\s*(?:m|mb|million)\b`).FindStringSubmatch(lower); len(m) == 2 {
		if v, err := strconv.ParseFloat(m[1], 64); err == nil {
			next.MaxPrice = v * 1000000
			if next.ListingType == "" {
				next.ListingType = "sale"
			}
		}
	} else if m := regexp.MustCompile(`(\d+(?:\.\d+)?)\s*k\b`).FindStringSubmatch(lower); len(m) == 2 {
		if v, err := strconv.ParseFloat(m[1], 64); err == nil {
			next.MaxPrice = v * 1000
			if next.ListingType == "" {
				next.ListingType = "rent"
			}
		}
	} else if m := regexp.MustCompile(`(?:under|below|max|<=|<|budget|around)\s*([0-9][0-9,]{3,})`).FindStringSubmatch(lower); len(m) == 2 {
		num := strings.ReplaceAll(m[1], ",", "")
		if v, err := strconv.ParseFloat(num, 64); err == nil {
			next.MaxPrice = v
		}
	}

	if strings.Contains(lower, "pet") || strings.Contains(lower, "dog") || strings.Contains(lower, "cat") {
		t := true
		next.PetFriendly = &t
	}

	knownAreas := []string{
		"asok", "asoke", "thong lo", "thonglor", "ekkamai", "phrom phong", "nana", "siam", "chit lom",
		"phloen chit", "on nut", "phra khanong", "ari", "silom", "sathorn", "rama 9", "rama9",
		"ratchada", "ladprao", "bangna", "sukhumvit", "saladaeng", "riverside", "charoen nakhon",
		"chang erawan", "erawan", "saint louis",
	}
	for _, area := range knownAreas {
		if strings.Contains(lower, area) {
			next.BtsMrt = area
			next.District = ""
			break
		}
	}

	if next.BtsMrt == "" && next.District == "" && next.MinPrice == 0 && next.MaxPrice == 0 && next.Bedrooms == nil && next.PropertyType == "" && next.ListingType == "" && next.PetFriendly == nil {
		next.Q = strings.TrimSpace(message)
	} else {
		next.Q = ""
	}

	return next, ""
}

// GetPortalAISettings returns the active AI model configured for Public Portal Chat Search.
func GetPortalAISettings(c *fiber.Ctx) error {
	if database.DB == nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": "Database unavailable"})
	}
	var cfg models.PortalSearchConfig
	if err := database.DB.Order("id ASC").First(&cfg).Error; err != nil {
		return c.Status(http.StatusOK).JSON(fiber.Map{
			"success":     true,
			"model":       "",
			"provider":    "",
			"base_url":    "",
			"has_api_key": false,
		})
	}
	return c.Status(http.StatusOK).JSON(fiber.Map{
		"success":     true,
		"model":       cfg.Model,
		"provider":    cfg.Provider,
		"base_url":    cfg.BaseURL,
		"has_api_key": strings.TrimSpace(cfg.APIKey) != "",
		"updated_at":  cfg.UpdatedAt,
	})
}

// UpdatePortalAISettings saves the chosen AI model + provider credentials from Desktop Properties List for Public Chat Search.
func UpdatePortalAISettings(c *fiber.Ctx) error {
	if database.DB == nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": "Database unavailable"})
	}
	var req struct {
		Model    string `json:"model"`
		Provider string `json:"provider"`
		APIKey   string `json:"api_key"`
		BaseURL  string `json:"base_url"`
	}
	if err := c.BodyParser(&req); err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "Invalid JSON payload"})
	}

	var cfg models.PortalSearchConfig
	err := database.DB.Order("id ASC").First(&cfg).Error
	cfg.Model = strings.TrimSpace(req.Model)
	cfg.Provider = strings.TrimSpace(req.Provider)
	cfg.APIKey = strings.TrimSpace(req.APIKey)
	cfg.BaseURL = strings.TrimSpace(req.BaseURL)
	cfg.UpdatedAt = time.Now()

	if err != nil {
		cfg.ID = 1
		if createErr := database.DB.Create(&cfg).Error; createErr != nil {
			return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": createErr.Error()})
		}
	} else {
		if saveErr := database.DB.Save(&cfg).Error; saveErr != nil {
			return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": saveErr.Error()})
		}
	}

	return c.Status(http.StatusOK).JSON(fiber.Map{
		"success":     true,
		"model":       cfg.Model,
		"provider":    cfg.Provider,
		"base_url":    cfg.BaseURL,
		"has_api_key": strings.TrimSpace(cfg.APIKey) != "",
		"updated_at":  cfg.UpdatedAt,
	})
}

// PublicGetSearchModel returns only the public display name/model powering AI Chat Search (never keys).
func PublicGetSearchModel(c *fiber.Ctx) error {
	if database.DB == nil {
		return c.Status(http.StatusOK).JSON(fiber.Map{"success": true, "model": "", "provider": ""})
	}
	var cfg models.PortalSearchConfig
	if err := database.DB.Order("id ASC").First(&cfg).Error; err != nil {
		return c.Status(http.StatusOK).JSON(fiber.Map{"success": true, "model": "", "provider": ""})
	}
	return c.Status(http.StatusOK).JSON(fiber.Map{
		"success":  true,
		"model":    cfg.Model,
		"provider": cfg.Provider,
	})
}

// PublicChatSearch converts natural language property requests into structured Postgres filters via the selected AI model and analyzes live published listings.
func PublicChatSearch(c *fiber.Ctx) error {
	if database.DB == nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": "Database unavailable"})
	}

	type chatHistMsg struct {
		Role string `json:"role"`
		Text string `json:"text"`
	}
	var req struct {
		Message       string              `json:"message"`
		ActiveFilters PublicSearchFilters `json:"active_filters"`
		History       []chatHistMsg       `json:"history"`
		Reset         bool                `json:"reset"`
		Model         string              `json:"model"`
		Provider      string              `json:"provider"`
		APIKey        string              `json:"api_key"`
		BaseURL       string              `json:"base_url"`
	}
	if err := c.BodyParser(&req); err != nil || strings.TrimSpace(req.Message) == "" {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "message is required"})
	}

	// Resolve admin-configured model from Desktop Properties List if request does not specify one
	useModel := strings.TrimSpace(req.Model)
	useProvider := strings.TrimSpace(req.Provider)
	useAPIKey := strings.TrimSpace(req.APIKey)
	useBaseURL := strings.TrimSpace(req.BaseURL)
	if useModel == "" {
		var savedCfg models.PortalSearchConfig
		if err := database.DB.Order("id ASC").First(&savedCfg).Error; err == nil && strings.TrimSpace(savedCfg.Model) != "" {
			useModel = strings.TrimSpace(savedCfg.Model)
			useProvider = strings.TrimSpace(savedCfg.Provider)
			useAPIKey = strings.TrimSpace(savedCfg.APIKey)
			useBaseURL = strings.TrimSpace(savedCfg.BaseURL)
		}
	}

	prevFilters := req.ActiveFilters
	if req.Reset {
		prevFilters = PublicSearchFilters{}
	}

	// Load compact live inventory snapshot so the selected AI model can directly research real listings
	var allPublished []models.PortalProperty
	database.DB.Where("status = ?", "published").Order("updated_at DESC, id DESC").Limit(40).Find(&allPublished)

	inventoryLines := make([]string, 0, len(allPublished))
	for _, p := range allPublished {
		petTag := "no-pets"
		if p.PetFriendly {
			petTag = "pet-friendly"
		}
		summary := strings.TrimSpace(p.AISummary)
		if summary == "" {
			summary = strings.TrimSpace(p.Description)
		}
		if len(summary) > 140 {
			summary = summary[:140] + "..."
		}
		highlightsStr := strings.Join(parseJSONStringSlice(p.HighlightsJSON), ", ")
		inventoryLines = append(inventoryLines, fmt.Sprintf(
			"ID:%d | %s | Condo:%s | %s | Type:%s | %.0f %s | %d Bed/%d Bath | %.0f sqm | Floor:%s | BTS:%s | District:%s | %s | Highlights:%s | Summary:%s",
			p.ID, p.Title, p.CondoName, p.ListingType, p.PropertyType, p.Price, p.Currency,
			p.Bedrooms, p.Bathrooms, p.SizeSqm, p.Floor, p.BtsMrt, p.District, petTag, highlightsStr, summary,
		))
	}
	inventoryBlock := "No published properties currently in inventory."
	if len(inventoryLines) > 0 {
		inventoryBlock = strings.Join(inventoryLines, "\n")
	}

	histLines := make([]string, 0, len(req.History))
	for _, h := range req.History {
		t := strings.TrimSpace(h.Text)
		if t != "" {
			histLines = append(histLines, fmt.Sprintf("%s: %s", h.Role, t))
		}
	}
	histBlock := "(none)"
	if len(histLines) > 0 {
		histBlock = strings.Join(histLines, "\n")
	}

	prevJSON, _ := json.Marshal(prevFilters)
	systemPrompt := `You are an accurate real-estate AI search & research assistant for a property portal.
You are given LIVE INVENTORY of real published properties, the recent conversation, previous active filters (for context only), and the user's current message.
Analyze what the user is asking RIGHT NOW, match real listings from LIVE INVENTORY, extract clean structured filters, and write a concise direct reply.

CRITICAL INTENT & FILTER RULES:
1. TREAT STANDALONE QUERIES AS A FRESH SEARCH (CLEAR PREVIOUS FILTERS):
   - Whenever the user writes a new search request (e.g., "Give me condo that price between 9000 to 10000", "Show me 1 bed near BTS", "Condo for sale", "Looking for a house"), IGNORE and CLEAR all previous active filters that the user did NOT mention in their current message! Never carry over old location ("Thong Lo"), old "pet_friendly", or old bedrooms into a new standalone search.
2. SHOW ALL / RESET:
   - Whenever the user asks "show all", "show all of properties", "all properties", "all listings", "everything", or "reset": clear ALL filters ("", 0, null) and return EVERY listing ID from LIVE INVENTORY in "matched_ids".
3. ONLY REFINE WHEN EXPLICITLY MODIFYING PREVIOUS RESULTS:
   - Only keep unaffected previous filters when the message is unmistakably a short modifier referring to the prior turn (e.g., "cheaper", "under 15k instead", "make it 2 beds", "near Sathorn instead", "pet friendly ones").
4. ACCURATE PRICE & RANGE MATCHING:
   - "between 9000 to 10000" means min_price = 9000, max_price = 10000 (inclusive: a 9,000 THB condo IS a match!).
5. STRICT OUTPUT FORMAT:
   - Return ONLY a valid raw JSON object. No markdown fences, no emojis, never invent fake listings.
   - "matched_ids": array of matching integer IDs from LIVE INVENTORY strictly matching the criteria for THIS query (sorted best match first). Return [] ONLY if zero properties in LIVE INVENTORY satisfy the current request.
   - "reply": 1-2 clear neutral sentences summarizing the matching listings or answering the user's question.
   - Use null for bedrooms/bathrooms/pet_friendly when unspecified, 0 for numeric bounds when unspecified.

Output schema:
{
  "reply": "1-2 concise sentences without emojis",
  "matched_ids": [1, 2],
  "filters": {
    "q": "short keyword only if no specific location/type field captures it, else empty string",
    "listing_type": "rent|sale|",
    "property_type": "condo|house|townhouse|penthouse|land|commercial|",
    "min_price": 0,
    "max_price": 0,
    "bedrooms": null,
    "bathrooms": null,
    "min_sqm": 0,
    "max_sqm": 0,
    "district": "string",
    "bts_mrt": "string",
    "pet_friendly": null,
    "sort": "newest|price_asc|price_desc|size_desc"
  }
}`

	userPrompt := fmt.Sprintf("Previous active filters (clear unless current message is a direct modifier): %s\n\nRecent conversation:\n%s\n\nLIVE INVENTORY (%d published listings):\n%s\n\nCurrent User message: %s", string(prevJSON), histBlock, len(allPublished), inventoryBlock, req.Message)

	resolvedFilters := prevFilters
	replyText := ""
	aiUsed := false
	modelUsed := useModel
	var aiMatchedIDs []uint
	hasExplicitMatchedIDs := false

	aiOut, usedName, err := callPortalAI(systemPrompt, userPrompt, useProvider, useModel, useAPIKey, useBaseURL)
	if strings.TrimSpace(usedName) != "" {
		modelUsed = usedName
	}
	if err == nil && strings.TrimSpace(aiOut) != "" {
		jsonStr := extractJSONObject(aiOut)
		var parsed struct {
			Reply      string              `json:"reply"`
			MatchedIDs []uint              `json:"matched_ids"`
			Filters    PublicSearchFilters `json:"filters"`
		}
		if jsonErr := json.Unmarshal([]byte(jsonStr), &parsed); jsonErr == nil {
			resolvedFilters = parsed.Filters
			replyText = strings.TrimSpace(parsed.Reply)
			aiUsed = true
			if parsed.MatchedIDs != nil {
				hasExplicitMatchedIDs = true
				aiMatchedIDs = parsed.MatchedIDs
			}
		}
	}

	if !aiUsed {
		fbFilters, fbReply := fallbackParseSearchFilters(req.Message, prevFilters)
		resolvedFilters = fbFilters
		replyText = fbReply
		modelUsed = "fallback_parser"
	}

	var rows []models.PortalProperty
	var total int64

	if aiUsed && hasExplicitMatchedIDs {
		if len(aiMatchedIDs) > 0 {
			var foundRows []models.PortalProperty
			database.DB.Where("status = ? AND id IN ?", "published", aiMatchedIDs).Find(&foundRows)
			byID := make(map[uint]models.PortalProperty, len(foundRows))
			for _, r := range foundRows {
				byID[r.ID] = r
			}
			for _, mid := range aiMatchedIDs {
				if r, ok := byID[mid]; ok {
					rows = append(rows, r)
				}
			}
			total = int64(len(rows))
		} else {
			// AI intentionally returned 0 matched_ids
			total = 0
		}
	} else {
		tx := applyPublicPropertyFilters(database.DB.Model(&models.PortalProperty{}), resolvedFilters)
		tx.Count(&total)
		tx.Order(sortOrderClause(resolvedFilters.Sort)).Limit(12).Find(&rows)
	}

	dtos := make([]PortalPropertyDTO, 0, len(rows))
	for _, r := range rows {
		dtos = append(dtos, portalPropertyToDTO(r, 0))
	}

	// If no exact matches, find closest suggestions by relaxing price/beds while keeping published status
	var nearbyDTOs []PortalPropertyDTO
	if total == 0 {
		relaxed := resolvedFilters
		if relaxed.MaxPrice > 0 {
			relaxed.MaxPrice = relaxed.MaxPrice * 1.35
		}
		relaxed.Bedrooms = nil
		relaxed.PetFriendly = nil
		relaxed.Q = ""
		var nearRows []models.PortalProperty
		applyPublicPropertyFilters(database.DB.Model(&models.PortalProperty{}), relaxed).Order(sortOrderClause("newest")).Limit(3).Find(&nearRows)
		if len(nearRows) == 0 {
			database.DB.Where("status = ?", "published").Order("created_at DESC").Limit(3).Find(&nearRows)
		}
		for _, r := range nearRows {
			nearbyDTOs = append(nearbyDTOs, portalPropertyToDTO(r, 0))
		}
	}

	if replyText == "" {
		if total > 0 {
			replyText = fmt.Sprintf("Found %d matching propert%s.", total, map[bool]string{true: "y", false: "ies"}[total == 1])
		} else {
			replyText = "No exact matches found for those filters. Closest available listings are shown below."
		}
	}

	return c.Status(http.StatusOK).JSON(fiber.Map{
		"success":           true,
		"reply":             replyText,
		"filters":           resolvedFilters,
		"properties":        dtos,
		"nearby_properties": nearbyDTOs,
		"total":             total,
		"ai_used":           aiUsed,
		"model_used":        modelUsed,
	})
}

// PublicCreateInquiry records a customer viewing/contact request for a published listing.
func PublicCreateInquiry(c *fiber.Ctx) error {
	if database.DB == nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": "Database unavailable"})
	}
	var req struct {
		PropertyID   uint   `json:"property_id"`
		PropertySlug string `json:"property_slug"`
		Name         string `json:"name"`
		Contact      string `json:"contact"`
		Message      string `json:"message"`
	}
	if err := c.BodyParser(&req); err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "Invalid JSON payload"})
	}
	if strings.TrimSpace(req.Name) == "" || strings.TrimSpace(req.Contact) == "" {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "Name and contact information are required"})
	}

	var prop models.PortalProperty
	if req.PropertyID > 0 {
		_ = database.DB.Where("id = ?", req.PropertyID).First(&prop).Error
	} else if strings.TrimSpace(req.PropertySlug) != "" {
		_ = database.DB.Where("slug = ?", strings.TrimSpace(req.PropertySlug)).First(&prop).Error
	}

	inq := models.PortalInquiry{
		PropertyID:    prop.ID,
		PropertySlug:  prop.Slug,
		PropertyTitle: prop.Title,
		Name:          strings.TrimSpace(req.Name),
		Contact:       strings.TrimSpace(req.Contact),
		Message:       strings.TrimSpace(req.Message),
		Status:        "new",
	}
	if err := database.DB.Create(&inq).Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": err.Error()})
	}

	return c.Status(http.StatusCreated).JSON(fiber.Map{
		"success": true,
		"inquiry": inq,
		"message": "Your inquiry has been submitted. Our team will reach out shortly.",
	})
}

func normalizeOwnerAgentVal(v string) string {
	l := strings.ToLower(strings.TrimSpace(v))
	if strings.Contains(l, "owner") || strings.Contains(l, "direct") || strings.Contains(l, "เจ้าของ") {
		return "Owner"
	}
	return "Agent"
}

func normalizePetAllowedVal(v string) string {
	l := strings.ToLower(strings.TrimSpace(v))
	if l == "yes" || l == "true" || strings.Contains(l, "allow") || strings.Contains(l, "pet friendly") || strings.Contains(l, "pet-friendly") || strings.Contains(l, "welcome") {
		return "Yes"
	}
	return "No"
}

func fallbackExtractRawRowFromText(rawText, condoName, sourceURL, sourceFrom, listingCode string) map[string]string {
	fb := fallbackExtractPropertyFromText(rawText)
	project := strings.TrimSpace(condoName)
	if project == "" {
		if s, ok := fb["condo_name"].(string); ok && strings.TrimSpace(s) != "" {
			project = strings.TrimSpace(s)
		} else if t, ok := fb["title"].(string); ok {
			project = strings.TrimSpace(t)
		}
	}

	roomType := "1 Bed"
	if b, ok := fb["bedrooms"].(int); ok {
		if b == 0 {
			roomType = "Studio"
		} else {
			roomType = fmt.Sprintf("%d Bed", b)
		}
	}
	if pt, ok := fb["property_type"].(string); ok && pt != "" && pt != "condo" {
		roomType = strings.ToUpper(pt[:1]) + pt[1:]
	}

	sizeStr := ""
	if sz, ok := fb["size_sqm"].(float64); ok && sz > 0 {
		if sz == float64(int(sz)) {
			sizeStr = fmt.Sprintf("%d", int(sz))
		} else {
			sizeStr = fmt.Sprintf("%.1f", sz)
		}
	}

	priceStr := ""
	if pr, ok := fb["price"].(float64); ok && pr > 0 {
		priceStr = fmt.Sprintf("%.0f", pr)
	}

	floorStr, _ := fb["floor"].(string)
	btsStr, _ := fb["bts_mrt"].(string)
	petAllowed := "No"
	if pf, ok := fb["pet_friendly"].(bool); ok && pf {
		petAllowed = "Yes"
	}

	lower := strings.ToLower(rawText)
	ownerAgent := "Agent"
	if strings.Contains(lower, "owner post") || strings.Contains(lower, "direct owner") || strings.Contains(lower, "by owner") || strings.Contains(lower, "เจ้าของ") {
		ownerAgent = "Owner"
	}

	var contactParts []string
	if m := regexp.MustCompile(`(?i)(?:line(?:\s*id)?|ไลน์)\s*[:@]?\s*(@?[a-z0-9._\-]{3,40})`).FindStringSubmatch(rawText); len(m) == 2 {
		contactParts = append(contactParts, "Line: "+strings.TrimSpace(m[1]))
	}
	if m := regexp.MustCompile(`(?:\+?66|0)[-\s]?\d{1,2}[-\s]?\d{3}[-\s]?\d{3,4}`).FindString(rawText); strings.TrimSpace(m) != "" {
		contactParts = append(contactParts, "Tel: "+strings.TrimSpace(m))
	}

	fromVal := strings.TrimSpace(sourceFrom)
	if fromVal == "" {
		fromVal = "Facebook"
	}

	return map[string]string{
		"code":          strings.TrimSpace(listingCode),
		"project":       project,
		"room_type":     roomType,
		"size":          sizeStr,
		"floor":         strings.TrimSpace(floorStr),
		"price":         priceStr,
		"bts_mrt":       strings.TrimSpace(btsStr),
		"owner_agent":   ownerAgent,
		"pet_allowed":   petAllowed,
		"from_source":   fromVal,
		"contact_info":  strings.Join(contactParts, ", "),
		"original_link": strings.TrimSpace(sourceURL),
	}
}

// ExtractPortalRawPropertyDetails extracts the 12-column sheet-format raw listing fields using the chosen AI model.
func ExtractPortalRawPropertyDetails(c *fiber.Ctx) error {
	var req struct {
		RawText     string `json:"raw_text"`
		CondoName   string `json:"condo_name"`
		SourceURL   string `json:"source_url"`
		SourceFrom  string `json:"source_from"`
		ListingCode string `json:"listing_code"`
		Model       string `json:"model"`
		Provider    string `json:"provider"`
		APIKey      string `json:"api_key"`
		BaseURL     string `json:"base_url"`
	}
	if err := c.BodyParser(&req); err != nil || strings.TrimSpace(req.RawText) == "" {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   "raw_text is required",
		})
	}

	fromVal := strings.TrimSpace(req.SourceFrom)
	if fromVal == "" {
		fromVal = "Facebook"
	}

	systemPrompt := fmt.Sprintf(`You are an expert real-estate listing data parser.
Extract the listing content into a clean JSON object with EXACTLY these 12 keys:
"code", "project", "room_type", "size", "floor", "price", "bts_mrt", "owner_agent", "pet_allowed", "from_source", "contact_info", "original_link"

Context provided:
- Condo / Project hint: "%s"
- Known Code: "%s"
- Source platform (From): "%s"
- Original Link: "%s"

Rules:
1. Return ONLY a valid JSON object. No markdown fences, no commentary, no emojis.
2. "project": clean English condo/project name.
3. "room_type": short English label like "1 Bed", "Studio", "2 Bed 2 Bath", or "House".
4. "size": clean number or size string in sqm (e.g. "30" or "30.5").
5. "floor": floor number/label (e.g. "16", "Bldg B").
6. "price": clean numeric price string (e.g. "9,000" or "3,500,000").
7. "bts_mrt": nearest English BTS/MRT station (e.g. "BTS Chang Erawan", "MRT Rama 9").
8. "owner_agent": strictly "Owner" or "Agent" (Output "Owner" only if listing says owner/direct owner/เจ้าของ; otherwise "Agent").
9. "pet_allowed": strictly "Yes" or "No".
10. "from_source": keep "%s" unless clearly overridden.
11. "contact_info": clean phone number, Line ID, or contact name in English/Romanized text.
12. "original_link": preserve the provided Original Link if non-empty.
13. Translate any Thai/Myanmar/Chinese text values to English (except URL).`, strings.TrimSpace(req.CondoName), strings.TrimSpace(req.ListingCode), fromVal, strings.TrimSpace(req.SourceURL), fromVal)

	fb := fallbackExtractRawRowFromText(req.RawText, req.CondoName, req.SourceURL, fromVal, req.ListingCode)

	aiOut, usedModel, aiErr := callPortalAI(systemPrompt, req.RawText, req.Provider, req.Model, req.APIKey, req.BaseURL)
	if aiErr != nil || strings.TrimSpace(aiOut) == "" {
		return c.Status(http.StatusOK).JSON(fiber.Map{
			"success":       true,
			"ai_used":       false,
			"model_used":    req.Model,
			"code":          fb["code"],
			"project":       fb["project"],
			"room_type":     fb["room_type"],
			"size":          fb["size"],
			"floor":         fb["floor"],
			"price":         fb["price"],
			"bts_mrt":       fb["bts_mrt"],
			"owner_agent":   fb["owner_agent"],
			"pet_allowed":   fb["pet_allowed"],
			"from_source":   fb["from_source"],
			"contact_info":  fb["contact_info"],
			"original_link": fb["original_link"],
		})
	}

	var parsed map[string]interface{}
	if jsonErr := json.Unmarshal([]byte(extractJSONObject(aiOut)), &parsed); jsonErr != nil {
		return c.Status(http.StatusOK).JSON(fiber.Map{
			"success":       true,
			"ai_used":       false,
			"model_used":    usedModel,
			"code":          fb["code"],
			"project":       fb["project"],
			"room_type":     fb["room_type"],
			"size":          fb["size"],
			"floor":         fb["floor"],
			"price":         fb["price"],
			"bts_mrt":       fb["bts_mrt"],
			"owner_agent":   fb["owner_agent"],
			"pet_allowed":   fb["pet_allowed"],
			"from_source":   fb["from_source"],
			"contact_info":  fb["contact_info"],
			"original_link": fb["original_link"],
		})
	}

	getStr := func(key, fallback string) string {
		if v, ok := parsed[key]; ok && v != nil {
			s := strings.TrimSpace(fmt.Sprintf("%v", v))
			if s != "" && s != "<nil>" {
				return s
			}
		}
		return fallback
	}

	code := strings.TrimSpace(req.ListingCode)
	if code == "" {
		code = getStr("code", fb["code"])
	}
	origLink := strings.TrimSpace(req.SourceURL)
	if origLink == "" {
		origLink = getStr("original_link", fb["original_link"])
	}

	return c.Status(http.StatusOK).JSON(fiber.Map{
		"success":       true,
		"ai_used":       true,
		"model_used":    usedModel,
		"code":          code,
		"project":       getStr("project", fb["project"]),
		"room_type":     getStr("room_type", fb["room_type"]),
		"size":          getStr("size", fb["size"]),
		"floor":         getStr("floor", fb["floor"]),
		"price":         getStr("price", fb["price"]),
		"bts_mrt":       getStr("bts_mrt", fb["bts_mrt"]),
		"owner_agent":   normalizeOwnerAgentVal(getStr("owner_agent", fb["owner_agent"])),
		"pet_allowed":   normalizePetAllowedVal(getStr("pet_allowed", fb["pet_allowed"])),
		"from_source":   fromVal,
		"contact_info":  getStr("contact_info", fb["contact_info"]),
		"original_link": origLink,
	})
}

// ListPortalRawProperties returns 12-column raw data rows for the Properties List -> Raw Data table.
func ListPortalRawProperties(c *fiber.Ctx) error {
	if database.DB == nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": "Database unavailable"})
	}
	qStr := strings.TrimSpace(c.Query("q"))
	ownerFilter := strings.TrimSpace(strings.ToLower(c.Query("owner_agent")))
	petFilter := strings.TrimSpace(strings.ToLower(c.Query("pet_allowed")))

	tx := database.DB.Model(&models.PortalRawProperty{})
	if ownerFilter != "" && ownerFilter != "all" {
		tx = tx.Where("LOWER(owner_agent) = ?", ownerFilter)
	}
	if petFilter != "" && petFilter != "all" {
		tx = tx.Where("LOWER(pet_allowed) = ?", petFilter)
	}
	if qStr != "" {
		like := "%" + strings.ToLower(qStr) + "%"
		tx = tx.Where(
			"LOWER(code) LIKE ? OR LOWER(project) LIKE ? OR LOWER(room_type) LIKE ? OR LOWER(bts_mrt) LIKE ? OR LOWER(from_source) LIKE ? OR LOWER(contact_info) LIKE ? OR LOWER(original_link) LIKE ?",
			like, like, like, like, like, like, like,
		)
	}

	var rows []models.PortalRawProperty
	if err := tx.Order("id DESC").Find(&rows).Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": err.Error()})
	}

	return c.Status(http.StatusOK).JSON(fiber.Map{
		"success":        true,
		"raw_properties": rows,
		"total":          len(rows),
	})
}

// CreatePortalRawProperty creates a new 12-column raw data row.
func CreatePortalRawProperty(c *fiber.Ctx) error {
	if database.DB == nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": "Database unavailable"})
	}
	var req struct {
		Code           string `json:"code"`
		Project        string `json:"project"`
		RoomType       string `json:"room_type"`
		Size           string `json:"size"`
		Floor          string `json:"floor"`
		Price          string `json:"price"`
		BtsMrt         string `json:"bts_mrt"`
		OwnerAgent     string `json:"owner_agent"`
		PetAllowed     string `json:"pet_allowed"`
		FromSource     string `json:"from_source"`
		ContactInfo    string `json:"contact_info"`
		OriginalLink   string `json:"original_link"`
		RawText        string `json:"raw_text"`
		SourceCanvasID string `json:"source_canvas_id"`
		SourceBoxID    string `json:"source_box_id"`
		AIModelUsed    string `json:"ai_model_used"`
	}
	if err := c.BodyParser(&req); err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "Invalid JSON payload"})
	}
	fromVal := strings.TrimSpace(req.FromSource)
	if fromVal == "" {
		fromVal = "Facebook"
	}
	row := models.PortalRawProperty{
		Code:           strings.TrimSpace(req.Code),
		Project:        strings.TrimSpace(req.Project),
		RoomType:       strings.TrimSpace(req.RoomType),
		Size:           strings.TrimSpace(req.Size),
		Floor:          strings.TrimSpace(req.Floor),
		Price:          strings.TrimSpace(req.Price),
		BtsMrt:         strings.TrimSpace(req.BtsMrt),
		OwnerAgent:     normalizeOwnerAgentVal(req.OwnerAgent),
		PetAllowed:     normalizePetAllowedVal(req.PetAllowed),
		FromSource:     fromVal,
		ContactInfo:    strings.TrimSpace(req.ContactInfo),
		OriginalLink:   strings.TrimSpace(req.OriginalLink),
		RawText:        strings.TrimSpace(req.RawText),
		SourceCanvasID: strings.TrimSpace(req.SourceCanvasID),
		SourceBoxID:    strings.TrimSpace(req.SourceBoxID),
		AIModelUsed:    strings.TrimSpace(req.AIModelUsed),
	}
	if err := database.DB.Create(&row).Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": err.Error()})
	}
	return c.Status(http.StatusCreated).JSON(fiber.Map{
		"success":      true,
		"raw_property": row,
	})
}

// UpdatePortalRawProperty updates an existing 12-column raw data row.
func UpdatePortalRawProperty(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil || id <= 0 {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "Invalid raw property ID"})
	}
	var row models.PortalRawProperty
	if err := database.DB.First(&row, id).Error; err != nil {
		return c.Status(http.StatusNotFound).JSON(fiber.Map{"success": false, "error": "Raw property not found"})
	}
	var req struct {
		Code         *string `json:"code"`
		Project      *string `json:"project"`
		RoomType     *string `json:"room_type"`
		Size         *string `json:"size"`
		Floor        *string `json:"floor"`
		Price        *string `json:"price"`
		BtsMrt       *string `json:"bts_mrt"`
		OwnerAgent   *string `json:"owner_agent"`
		PetAllowed   *string `json:"pet_allowed"`
		FromSource   *string `json:"from_source"`
		ContactInfo  *string `json:"contact_info"`
		OriginalLink *string `json:"original_link"`
		RawText      *string `json:"raw_text"`
	}
	if err := c.BodyParser(&req); err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "Invalid JSON payload"})
	}
	if req.Code != nil {
		row.Code = strings.TrimSpace(*req.Code)
	}
	if req.Project != nil {
		row.Project = strings.TrimSpace(*req.Project)
	}
	if req.RoomType != nil {
		row.RoomType = strings.TrimSpace(*req.RoomType)
	}
	if req.Size != nil {
		row.Size = strings.TrimSpace(*req.Size)
	}
	if req.Floor != nil {
		row.Floor = strings.TrimSpace(*req.Floor)
	}
	if req.Price != nil {
		row.Price = strings.TrimSpace(*req.Price)
	}
	if req.BtsMrt != nil {
		row.BtsMrt = strings.TrimSpace(*req.BtsMrt)
	}
	if req.OwnerAgent != nil {
		row.OwnerAgent = normalizeOwnerAgentVal(*req.OwnerAgent)
	}
	if req.PetAllowed != nil {
		row.PetAllowed = normalizePetAllowedVal(*req.PetAllowed)
	}
	if req.FromSource != nil {
		row.FromSource = strings.TrimSpace(*req.FromSource)
	}
	if req.ContactInfo != nil {
		row.ContactInfo = strings.TrimSpace(*req.ContactInfo)
	}
	if req.OriginalLink != nil {
		row.OriginalLink = strings.TrimSpace(*req.OriginalLink)
	}
	if req.RawText != nil {
		row.RawText = strings.TrimSpace(*req.RawText)
	}
	if err := database.DB.Save(&row).Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": err.Error()})
	}
	return c.Status(http.StatusOK).JSON(fiber.Map{
		"success":      true,
		"raw_property": row,
	})
}

// DeletePortalRawProperty deletes a 12-column raw data row.
func DeletePortalRawProperty(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil || id <= 0 {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "Invalid raw property ID"})
	}
	res := database.DB.Delete(&models.PortalRawProperty{}, id)
	if res.Error != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{"success": false, "error": res.Error.Error()})
	}
	if res.RowsAffected == 0 {
		return c.Status(http.StatusNotFound).JSON(fiber.Map{"success": false, "error": "Raw property not found"})
	}
	return c.Status(http.StatusOK).JSON(fiber.Map{"success": true})
}
