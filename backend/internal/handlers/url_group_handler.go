package handlers

import (
	"encoding/json"
	"fmt"
	"html"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/zinwaishine/estate-automate/backend/internal/database"
	"github.com/zinwaishine/estate-automate/backend/internal/models"
)

type CreateUrlGroupRequest struct {
	RawText string `json:"raw_text"`
}

// GetUrlGroups handles GET /api/url-groups
func GetUrlGroups(c *fiber.Ctx) error {
	var groups []models.UrlGroup
	if err := database.DB.Order("id asc").Find(&groups).Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status": "error",
			"error":  "Failed to load URL groups",
		})
	}

	return c.Status(http.StatusOK).JSON(fiber.Map{
		"status": "success",
		"data":   groups,
	})
}

// CreateUrlGroup handles POST /api/url-groups
func CreateUrlGroup(c *fiber.Ctx) error {
	var req CreateUrlGroupRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status": "error",
			"error":  "Invalid request body",
		})
	}

	trimmedText := strings.TrimSpace(req.RawText)
	if trimmedText == "" {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status": "error",
			"error":  "Links text cannot be empty",
		})
	}

	// Extract individual URLs from the raw text
	re := regexp.MustCompile(`https?://[^\s,;]+`)
	extractedUrls := re.FindAllString(trimmedText, -1)

	var finalUrls []string
	if len(extractedUrls) > 0 {
		for _, u := range extractedUrls {
			cleaned := strings.TrimSpace(u)
			if cleaned != "" {
				finalUrls = append(finalUrls, cleaned)
			}
		}
	} else {
		// Fallback: split by lines
		lines := strings.Split(trimmedText, "\n")
		for _, l := range lines {
			cleaned := strings.TrimSpace(l)
			if cleaned != "" {
				finalUrls = append(finalUrls, cleaned)
			}
		}
	}

	urlsJSON, _ := json.Marshal(finalUrls)
	urlCount := len(finalUrls)
	if urlCount == 0 {
		urlCount = 1
	}

	var totalCount int64
	database.DB.Model(&models.UrlGroup{}).Count(&totalCount)
	serial := fmt.Sprintf("%02d", totalCount+1)

	now := time.Now()
	group := models.UrlGroup{
		Serial:    serial,
		RawText:   trimmedText,
		UrlsJSON:  string(urlsJSON),
		UrlCount:  urlCount,
		CreatedAt: now,
		UpdatedAt: now,
	}

	if err := database.DB.Create(&group).Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status": "error",
			"error":  fmt.Sprintf("Failed to save URL group: %v", err),
		})
	}

	return c.Status(http.StatusCreated).JSON(fiber.Map{
		"status":  "success",
		"message": "URL group saved successfully",
		"data":    group,
	})
}

// DeleteUrlGroup handles DELETE /api/url-groups/:id
func DeleteUrlGroup(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status": "error",
			"error":  "Invalid group ID",
		})
	}

	if err := database.DB.Delete(&models.UrlGroup{}, id).Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status": "error",
			"error":  "Failed to delete URL group",
		})
	}

	return c.Status(http.StatusOK).JSON(fiber.Map{
		"status":  "success",
		"message": "URL group deleted successfully",
	})
}

// ClearUrlGroups handles DELETE /api/url-groups
func ClearUrlGroups(c *fiber.Ctx) error {
	if err := database.DB.Exec("DELETE FROM url_groups").Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status": "error",
			"error":  "Failed to clear URL groups",
		})
	}

	return c.Status(http.StatusOK).JSON(fiber.Map{
		"status":  "success",
		"message": "All URL groups cleared successfully",
	})
}

// ── Saved Facebook Group Links CRUD (/api/group-links) ────────────────────────

type GroupLinkInputItem struct {
	URL  string `json:"url"`
	Name string `json:"name"`
}

type CreateGroupLinksRequest struct {
	RawText  string               `json:"raw_text"`
	URLs     []string             `json:"urls"`
	Items    []GroupLinkInputItem `json:"items"`
	Name     string               `json:"name"`
	Category string               `json:"category"`
}

type ResolveGroupLinkNamesRequest struct {
	URLs []string `json:"urls"`
}

type UpdateGroupLinkRequest struct {
	Name     string `json:"name"`
	Category string `json:"category"`
	URL      string `json:"url"`
}

type BulkDeleteGroupLinksRequest struct {
	IDs []uint `json:"ids"`
}

var gluedHTTPRe = regexp.MustCompile(`([^\s])(https?://)`)
var urlTokenRe = regexp.MustCompile(`https?://[^\s,;]+`)
var fbGroupSlugRe = regexp.MustCompile(`(?i)(?:facebook|fb)\.com/groups/([^/?#]+)`)
var genericGroupPathRe = regexp.MustCompile(`(?i)/groups/([^/?#]+)`)
var ogTitleRe1 = regexp.MustCompile(`(?is)<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']`)
var ogTitleRe2 = regexp.MustCompile(`(?is)<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']`)
var htmlTitleRe = regexp.MustCompile(`(?is)<title[^>]*>(.*?)</title>`)
var multiSpaceRe = regexp.MustCompile(`\s+`)

var groupTitleHTTPClient = &http.Client{
	Timeout: 8 * time.Second,
}

var unresolvedGroupCooldown sync.Map // url -> time.Time

func isPlaceholderGroupName(raw string) bool {
	s := strings.TrimSpace(raw)
	if s == "" {
		return true
	}
	low := strings.ToLower(s)
	return strings.HasPrefix(low, "group · ") ||
		strings.HasPrefix(low, "group #") ||
		strings.HasPrefix(low, "facebook group #") ||
		low == "facebook" ||
		low == "groups"
}

func cleanResolvedGroupTitle(raw string) string {
	s := strings.TrimSpace(html.UnescapeString(raw))
	s = multiSpaceRe.ReplaceAllString(s, " ")
	for _, suffix := range []string{" | Facebook", " - Facebook", " • Facebook", " · Facebook", " บน Facebook"} {
		if strings.HasSuffix(strings.ToLower(s), strings.ToLower(suffix)) {
			s = strings.TrimSpace(s[:len(s)-len(suffix)])
		}
	}
	lower := strings.ToLower(s)
	if s == "" || lower == "facebook" || lower == "groups" || lower == "error" ||
		strings.Contains(lower, "log in to facebook") || strings.Contains(lower, "log into facebook") ||
		strings.Contains(lower, "page not found") || strings.Contains(lower, "content isn't available") {
		return ""
	}
	return s
}

func fetchGroupNameFromURL(rawURL string) string {
	req, err := http.NewRequest("GET", rawURL, nil)
	if err != nil {
		return ""
	}
	// Facebook serves public group/page og:title cleanly to crawler/link-preview user agents
	req.Header.Set("User-Agent", "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)")
	req.Header.Set("Accept", "text/html,application/xhtml+xml")
	req.Header.Set("Accept-Language", "en-US,en;q=0.9")

	resp, err := groupTitleHTTPClient.Do(req)
	if err != nil || resp == nil {
		return ""
	}
	defer resp.Body.Close()

	bodyBytes, err := io.ReadAll(io.LimitReader(resp.Body, 160*1024))
	if err != nil || len(bodyBytes) == 0 {
		return ""
	}
	headStr := string(bodyBytes)

	if m := ogTitleRe1.FindStringSubmatch(headStr); len(m) > 1 {
		if cleaned := cleanResolvedGroupTitle(m[1]); cleaned != "" {
			return cleaned
		}
	}
	if m := ogTitleRe2.FindStringSubmatch(headStr); len(m) > 1 {
		if cleaned := cleanResolvedGroupTitle(m[1]); cleaned != "" {
			return cleaned
		}
	}
	if m := htmlTitleRe.FindStringSubmatch(headStr); len(m) > 1 {
		if cleaned := cleanResolvedGroupTitle(m[1]); cleaned != "" {
			return cleaned
		}
	}
	return ""
}

func resolveGroupNamesConcurrently(urls []string) map[string]string {
	result := make(map[string]string, len(urls))
	var mu sync.Mutex
	sem := make(chan struct{}, 8)
	var wg sync.WaitGroup

	for _, u := range urls {
		rawU := strings.TrimSpace(u)
		if rawU == "" {
			continue
		}
		wg.Add(1)
		go func(targetURL string) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			title := fetchGroupNameFromURL(targetURL)
			if title != "" {
				mu.Lock()
				result[targetURL] = title
				mu.Unlock()
			}
		}(rawU)
	}
	wg.Wait()
	return result
}

func parseIndividualGroupUrls(rawText string, explicit []string) []string {
	seen := map[string]bool{}
	var out []string
	addURL := func(raw string) {
		u := strings.TrimSpace(raw)
		if u == "" {
			return
		}
		if !strings.HasPrefix(strings.ToLower(u), "http://") && !strings.HasPrefix(strings.ToLower(u), "https://") {
			u = "https://" + u
		}
		key := strings.ToLower(strings.TrimRight(u, "/"))
		if !seen[key] {
			seen[key] = true
			out = append(out, u)
		}
	}

	for _, u := range explicit {
		addURL(u)
	}

	if strings.TrimSpace(rawText) != "" {
		separated := gluedHTTPRe.ReplaceAllString(rawText, "$1\n$2")
		matches := urlTokenRe.FindAllString(separated, -1)
		if len(matches) > 0 {
			for _, m := range matches {
				addURL(m)
			}
		} else {
			for _, line := range strings.FieldsFunc(separated, func(r rune) bool {
				return r == '\n' || r == '\r' || r == ',' || r == ';' || r == ' ' || r == '\t'
			}) {
				addURL(line)
			}
		}
	}
	return out
}

func extractGroupCanonicalKey(rawURL string) (string, string) {
	clean := strings.TrimSpace(rawURL)
	if clean == "" {
		return "", ""
	}
	if m := genericGroupPathRe.FindStringSubmatch(clean); len(m) > 1 && strings.TrimSpace(m[1]) != "" {
		gid := strings.TrimSpace(m[1])
		return gid, "fb_group:" + strings.ToLower(gid)
	}
	norm := strings.ToLower(strings.TrimRight(clean, "/"))
	return "", "url:" + norm
}

func deriveGroupName(rawURL string, fallback string, idx int) string {
	if m := fbGroupSlugRe.FindStringSubmatch(rawURL); len(m) > 1 && m[1] != "" {
		return "Group · " + m[1]
	}
	if strings.TrimSpace(fallback) != "" {
		return strings.TrimSpace(fallback)
	}
	return fmt.Sprintf("Group #%d", idx+1)
}

func resolveAndBackfillPlaceholderGroupLinks(links []models.GroupLink) []models.GroupLink {
	now := time.Now()
	var urlsToResolve []string
	seen := make(map[string]bool)
	for _, item := range links {
		if !isPlaceholderGroupName(item.Name) {
			continue
		}
		u := strings.TrimSpace(item.URL)
		if u == "" || seen[u] {
			continue
		}
		if lastFail, ok := unresolvedGroupCooldown.Load(u); ok {
			if t, okT := lastFail.(time.Time); okT && now.Sub(t) < 5*time.Minute {
				continue
			}
		}
		seen[u] = true
		urlsToResolve = append(urlsToResolve, u)
	}
	if len(urlsToResolve) == 0 {
		return links
	}

	resolved := resolveGroupNamesConcurrently(urlsToResolve)
	for _, u := range urlsToResolve {
		if strings.TrimSpace(resolved[u]) == "" || isPlaceholderGroupName(resolved[u]) {
			unresolvedGroupCooldown.Store(u, now)
		}
	}

	for i := range links {
		if !isPlaceholderGroupName(links[i].Name) {
			continue
		}
		u := strings.TrimSpace(links[i].URL)
		if title := strings.TrimSpace(resolved[u]); title != "" && !isPlaceholderGroupName(title) {
			links[i].Name = title
			links[i].UpdatedAt = now
			_ = database.DB.Model(&models.GroupLink{}).
				Where("id = ?", links[i].ID).
				Updates(map[string]interface{}{
					"name":       title,
					"updated_at": now,
				}).Error
		}
	}
	return links
}

// GetGroupLinks handles GET /api/group-links
func GetGroupLinks(c *fiber.Ctx) error {
	var links []models.GroupLink
	if err := database.DB.Order("id asc").Find(&links).Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status": "error",
			"error":  "Failed to load saved group links",
		})
	}
	links = resolveAndBackfillPlaceholderGroupLinks(links)
	return c.Status(http.StatusOK).JSON(fiber.Map{
		"status": "success",
		"data":   links,
	})
}

// ResolveGroupLinkNames handles POST /api/group-links/resolve-names
func ResolveGroupLinkNames(c *fiber.Ctx) error {
	var req ResolveGroupLinkNamesRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status": "error",
			"error":  "Invalid request body",
		})
	}
	parsed := parseIndividualGroupUrls("", req.URLs)
	resolved := resolveGroupNamesConcurrently(parsed)
	names := make(map[string]string, len(parsed))
	for idx, u := range parsed {
		if title := strings.TrimSpace(resolved[u]); title != "" {
			names[u] = title
		} else {
			names[u] = deriveGroupName(u, "", idx)
		}
	}
	return c.Status(http.StatusOK).JSON(fiber.Map{
		"status": "success",
		"names":  names,
	})
}

// CreateGroupLinks handles POST /api/group-links (auto-splits multiple links into individual CRUD rows and resolves real page names)
func CreateGroupLinks(c *fiber.Ctx) error {
	var req CreateGroupLinksRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status": "error",
			"error":  "Invalid request body",
		})
	}

	preNamed := make(map[string]string)
	explicitUrls := append([]string{}, req.URLs...)
	for _, it := range req.Items {
		u := strings.TrimSpace(it.URL)
		if u == "" {
			continue
		}
		explicitUrls = append(explicitUrls, u)
		if nm := strings.TrimSpace(it.Name); nm != "" {
			norm := strings.ToLower(strings.TrimRight(u, "/"))
			preNamed[norm] = nm
		}
	}

	parsed := parseIndividualGroupUrls(req.RawText, explicitUrls)
	if len(parsed) == 0 {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status": "error",
			"error":  "Enter at least one group URL",
		})
	}

	category := strings.TrimSpace(req.Category)
	if category == "" {
		category = "General"
	}
	customName := strings.TrimSpace(req.Name)

	var existing []models.GroupLink
	database.DB.Find(&existing)
	existingByKey := make(map[string]models.GroupLink, len(existing))
	for _, ex := range existing {
		if _, key := extractGroupCanonicalKey(ex.URL); key != "" {
			if _, exists := existingByKey[key]; !exists {
				existingByKey[key] = ex
			}
		}
	}

	// Reject and stop immediately if any submitted link shares an existing or duplicate Group ID
	rawTokens := parseIndividualGroupUrls(req.RawText, explicitUrls)
	if len(rawTokens) == 0 {
		rawTokens = parsed
	}
	seenInReq := make(map[string]bool, len(rawTokens))
	var dupMsgs []string
	var dupIds []string
	seenMsg := make(map[string]bool)
	for _, u := range append([]string{}, explicitUrls...) {
		gid, key := extractGroupCanonicalKey(u)
		if key == "" {
			continue
		}
		label := gid
		if label == "" {
			label = strings.TrimSpace(u)
		}
		if ex, ok := existingByKey[key]; ok {
			msg := fmt.Sprintf("%s (%s)", label, ex.Name)
			if !seenMsg[msg] {
				seenMsg[msg] = true
				dupMsgs = append(dupMsgs, msg)
				dupIds = append(dupIds, label)
			}
		} else if seenInReq[key] {
			msg := fmt.Sprintf("%s (duplicate in input)", label)
			if !seenMsg[msg] {
				seenMsg[msg] = true
				dupMsgs = append(dupMsgs, msg)
				dupIds = append(dupIds, label)
			}
		} else {
			seenInReq[key] = true
		}
	}
	if len(dupMsgs) == 0 {
		for _, u := range parsed {
			gid, key := extractGroupCanonicalKey(u)
			if key == "" {
				continue
			}
			if ex, ok := existingByKey[key]; ok {
				label := gid
				if label == "" {
					label = strings.TrimSpace(u)
				}
				msg := fmt.Sprintf("%s (%s)", label, ex.Name)
				if !seenMsg[msg] {
					seenMsg[msg] = true
					dupMsgs = append(dupMsgs, msg)
					dupIds = append(dupIds, label)
				}
			}
		}
	}
	if len(dupMsgs) > 0 {
		return c.Status(http.StatusConflict).JSON(fiber.Map{
			"status":              "error",
			"error":               fmt.Sprintf("Duplicate Group ID already exists: %s", strings.Join(dupMsgs, ", ")),
			"duplicate_group_ids": dupIds,
		})
	}

	var toCreateUrls []string
	toCreateUrls = append(toCreateUrls, parsed...)

	// Only fetch names for new URLs that do not already have a resolved/custom name
	var urlsNeedingFetch []string
	for _, u := range toCreateUrls {
		normKey := strings.ToLower(strings.TrimRight(strings.TrimSpace(u), "/"))
		if customName != "" && len(parsed) == 1 {
			continue
		}
		if isPlaceholderGroupName(preNamed[normKey]) {
			urlsNeedingFetch = append(urlsNeedingFetch, u)
		}
	}
	fetchedNames := map[string]string{}
	if len(urlsNeedingFetch) > 0 {
		fetchedNames = resolveGroupNamesConcurrently(urlsNeedingFetch)
	}

	var created []models.GroupLink
	skipped := 0
	now := time.Now()
	for idx, u := range parsed {
		_, canonKey := extractGroupCanonicalKey(u)
		normKey := strings.ToLower(strings.TrimRight(strings.TrimSpace(u), "/"))
		if _, exists := existingByKey[canonKey]; exists {
			skipped++
			continue
		}
		existingByKey[canonKey] = models.GroupLink{URL: u}

		rowName := ""
		if customName != "" && len(parsed) == 1 {
			rowName = customName
		} else if !isPlaceholderGroupName(preNamed[normKey]) {
			rowName = preNamed[normKey]
		} else if !isPlaceholderGroupName(fetchedNames[u]) {
			rowName = fetchedNames[u]
		} else {
			rowName = deriveGroupName(u, customName, len(existing)+len(created)+idx)
		}
		item := models.GroupLink{
			Name:      rowName,
			Category:  category,
			URL:       u,
			CreatedAt: now,
			UpdatedAt: now,
		}
		if err := database.DB.Create(&item).Error; err == nil {
			created = append(created, item)
		}
	}

	var all []models.GroupLink
	database.DB.Order("id asc").Find(&all)

	return c.Status(http.StatusCreated).JSON(fiber.Map{
		"status":  "success",
		"created": created,
		"skipped": skipped,
		"data":    all,
	})
}

// UpdateGroupLink handles PUT /api/group-links/:id
func UpdateGroupLink(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status": "error",
			"error":  "Invalid group link ID",
		})
	}

	var item models.GroupLink
	if err := database.DB.First(&item, id).Error; err != nil {
		return c.Status(http.StatusNotFound).JSON(fiber.Map{
			"status": "error",
			"error":  "Group link not found",
		})
	}

	var req UpdateGroupLinkRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status": "error",
			"error":  "Invalid request body",
		})
	}

	if nextURL := strings.TrimSpace(req.URL); nextURL != "" {
		if !strings.HasPrefix(strings.ToLower(nextURL), "http://") && !strings.HasPrefix(strings.ToLower(nextURL), "https://") {
			nextURL = "https://" + nextURL
		}
		gid, canonKey := extractGroupCanonicalKey(nextURL)
		if canonKey != "" {
			var others []models.GroupLink
			database.DB.Where("id <> ?", item.ID).Find(&others)
			for _, other := range others {
				if _, okKey := extractGroupCanonicalKey(other.URL); okKey == canonKey {
					label := gid
					if label == "" {
						label = nextURL
					}
					return c.Status(http.StatusConflict).JSON(fiber.Map{
						"status": "error",
						"error":  fmt.Sprintf("Duplicate Group ID already exists: %s (%s)", label, other.Name),
					})
				}
			}
		}
		item.URL = nextURL
	}
	if nextName := strings.TrimSpace(req.Name); nextName != "" {
		item.Name = nextName
	} else if item.Name == "" {
		item.Name = deriveGroupName(item.URL, "", int(item.ID))
	}
	if nextCat := strings.TrimSpace(req.Category); nextCat != "" {
		item.Category = nextCat
	}
	item.UpdatedAt = time.Now()

	if err := database.DB.Save(&item).Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status": "error",
			"error":  "Failed to update group link",
		})
	}

	return c.Status(http.StatusOK).JSON(fiber.Map{
		"status": "success",
		"data":   item,
	})
}

// DeleteGroupLink handles DELETE /api/group-links/:id
func DeleteGroupLink(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status": "error",
			"error":  "Invalid group link ID",
		})
	}

	if err := database.DB.Delete(&models.GroupLink{}, id).Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status": "error",
			"error":  "Failed to delete group link",
		})
	}

	return c.Status(http.StatusOK).JSON(fiber.Map{
		"status":  "success",
		"message": "Group link deleted successfully",
	})
}

// BulkDeleteGroupLinks handles POST /api/group-links/bulk-delete
func BulkDeleteGroupLinks(c *fiber.Ctx) error {
	var req BulkDeleteGroupLinksRequest
	if err := c.BodyParser(&req); err != nil || len(req.IDs) == 0 {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status": "error",
			"error":  "No group link IDs provided",
		})
	}

	if err := database.DB.Delete(&models.GroupLink{}, req.IDs).Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status": "error",
			"error":  "Failed to delete selected group links",
		})
	}

	return c.Status(http.StatusOK).JSON(fiber.Map{
		"status": "success",
	})
}

// ClearGroupLinks handles DELETE /api/group-links
func ClearGroupLinks(c *fiber.Ctx) error {
	if err := database.DB.Exec("DELETE FROM group_links").Error; err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status": "error",
			"error":  "Failed to clear group links",
		})
	}

	return c.Status(http.StatusOK).JSON(fiber.Map{
		"status":  "success",
		"message": "All group links cleared successfully",
	})
}
