package handlers

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/zinwaishine/estate-automate/backend/internal/database"
	"github.com/zinwaishine/estate-automate/backend/internal/models"
	"github.com/zinwaishine/estate-automate/backend/internal/services"
	"github.com/zinwaishine/estate-automate/backend/internal/utils"
)

var (
	urlResolver     = services.NewFacebookURLResolver()
	sourceDetector  = services.NewFacebookSourceDetector()
	graphClient     = services.NewFacebookGraphClient()
	openClawClient  = services.NewOpenClawFacebookExtractor()
	mediaDownloader = services.NewFacebookMediaDownloader("./storage/uploads/facebook-import")
	aiExtractor     = services.NewPropertyAIExtractor()
	importRepo      = services.GetFacebookImportRepository()
	googleAIService = services.NewGoogleAIService()
	tiktokExtractor = services.NewTikTokExtractor()
)

// ResolveFacebookURL validates and resolves canonical Facebook or TikTok URLs
func ResolveFacebookURL(c *fiber.Ctx) error {
	var req models.ResolveURLRequest
	if err := c.BodyParser(&req); err != nil || strings.TrimSpace(req.URL) == "" {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success":       false,
			"error_code":    models.ErrCodeInvalidURL,
			"error_message": "Please provide a valid URL",
		})
	}

	targetURL := strings.TrimSpace(req.URL)

	// Check TikTok URL
	if tiktokExtractor.IsTikTokURL(targetURL) {
		canonicalURL, err := tiktokExtractor.ResolveCanonicalURL(targetURL)
		if err != nil {
			canonicalURL = targetURL
		}
		postID := tiktokExtractor.ExtractPostID(canonicalURL)
		username := tiktokExtractor.ExtractUsername(canonicalURL)
		sourceName := "TikTok Post"
		if username != "" {
			sourceName = "@" + username
		}

		return c.JSON(fiber.Map{
			"success":       true,
			"platform":      "tiktok",
			"original_url":  targetURL,
			"canonical_url": canonicalURL,
			"source_type":   "tiktok_post",
			"source_name":   sourceName,
			"post_id":       postID,
		})
	}

	// Check Facebook URL
	if urlResolver.IsFacebookURL(targetURL) {
		canonicalURL, err := urlResolver.ResolveCanonicalURL(targetURL)
		if err != nil {
			canonicalURL = targetURL
		}

		sourceType, sourceName := sourceDetector.DetectSource(canonicalURL)
		postID := urlResolver.ExtractPostID(canonicalURL)

		return c.JSON(fiber.Map{
			"success":       true,
			"platform":      "facebook",
			"original_url":  targetURL,
			"canonical_url": canonicalURL,
			"source_type":   sourceType,
			"source_name":   sourceName,
			"post_id":       postID,
		})
	}

	return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
		"success":       false,
		"error_code":    models.ErrCodeInvalidURL,
		"error_message": "Supplied URL is not a valid Facebook or TikTok post link",
	})
}

// ExtractFacebookPost coordinates hybrid extraction pipeline (TikTok / Facebook Meta API -> OpenClaw -> Downloader -> AI)
func ExtractFacebookPost(c *fiber.Ctx) error {
	var req models.ExtractRequest
	if err := c.BodyParser(&req); err != nil || strings.TrimSpace(req.URL) == "" {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success":       false,
			"error_code":    models.ErrCodeInvalidURL,
			"error_message": "Please provide a Facebook or TikTok URL",
		})
	}

	rawURL := strings.TrimSpace(req.URL)

	// Handle TikTok URL
	if tiktokExtractor.IsTikTokURL(rawURL) {
		canonicalURL, _ := tiktokExtractor.ResolveCanonicalURL(rawURL)
		if canonicalURL == "" {
			canonicalURL = rawURL
		}
		postID := tiktokExtractor.ExtractPostID(canonicalURL)
		username := tiktokExtractor.ExtractUsername(canonicalURL)
		sourceName := "TikTok Post"
		if username != "" {
			sourceName = "@" + username
		}

		job := importRepo.CreateJob(rawURL, canonicalURL, "tiktok_direct", "tiktok_post")
		jobID := job.JobID
		workerJobID := strings.TrimSpace(req.JobID)
		if workerJobID == "" {
			workerJobID = jobID
		}

		importRepo.UpdateJobStatus(jobID, models.JobStateResolvingURL)
		importRepo.AddJobLog(jobID, "info", fmt.Sprintf("TikTok URL verified: %s", canonicalURL))

		importRepo.UpdateJobStatus(jobID, models.JobStateDetectingSource)
		importRepo.AddJobLog(jobID, "info", fmt.Sprintf("Source detected: %s", sourceName))

		importRepo.UpdateJobStatus(jobID, models.JobStateOpeningBrowser)
		importRepo.AddJobLog(jobID, "info", "Extracting TikTok photos and caption content...")

		rawResult, errCode, err := tiktokExtractor.ExtractPostWithJob(canonicalURL, req.MaxImages, workerJobID)
		if err != nil {
			importRepo.SetJobError(jobID, errCode, err.Error())
			updatedJob, _ := importRepo.GetJob(jobID)
			return c.Status(fiber.StatusOK).JSON(fiber.Map{
				"success": false,
				"job":     updatedJob,
			})
		}

		rawResult.Source.OriginalURL = rawURL
		rawResult.Source.CanonicalURL = canonicalURL
		rawResult.Source.SourceType = "tiktok_post"
		rawResult.Source.SourceName = sourceName
		rawResult.Source.Platform = "tiktok"
		if postID != "" && rawResult.Source.PostID == "" {
			rawResult.Source.PostID = postID
		}

		importRepo.UpdateJobStatus(jobID, models.JobStateExtractingCaption)
		if rawResult.Caption.Original != "" {
			importRepo.AddJobLog(jobID, "info", fmt.Sprintf("TikTok caption extracted (%d characters)", len(rawResult.Caption.Original)))
		} else {
			importRepo.AddJobLog(jobID, "warn", "No caption text detected in TikTok post")
		}

		importRepo.UpdateJobStatus(jobID, models.JobStateDownloadingMedia)
		importRepo.AddJobLog(jobID, "info", fmt.Sprintf("%d photos/media detected in TikTok post", len(rawResult.Images)))

		downloadedImages, dlErr := mediaDownloader.DownloadPostImages(jobID, rawResult.Images)
		if dlErr == nil && len(downloadedImages) > 0 {
			rawResult.Images = downloadedImages
			importRepo.AddJobLog(jobID, "success", fmt.Sprintf("%d TikTok photos downloaded & stored locally", len(downloadedImages)))
		} else {
			importRepo.AddJobLog(jobID, "warn", "Photos could not be downloaded locally; retaining source URLs")
		}

		importRepo.UpdateJobStatus(jobID, models.JobStateAnalyzing)
		importRepo.AddJobLog(jobID, "info", "Running AI property extraction on TikTok caption & media...")

		finalResult, aiErr := aiExtractor.ExtractPropertyDetails(rawResult.Caption.Original, rawResult.Images, &rawResult.Source)
		if aiErr == nil && finalResult != nil {
			finalResult.Source.Platform = "tiktok"
			finalResult.Source.SourceType = "tiktok_post"
			finalResult.Source.ExtractionMethod = "tiktok_direct"
			rawResult = finalResult
			importRepo.AddJobLog(jobID, "success", "AI property analysis complete")
		}

		importRepo.SetJobResult(jobID, rawResult)
		importRepo.AddJobLog(jobID, "success", "Ready for review")

		updatedJob, _ := importRepo.GetJob(jobID)
		return c.JSON(fiber.Map{
			"success": true,
			"job":     updatedJob,
			"result":  rawResult,
		})
	}

	// Handle Facebook URL
	if !urlResolver.IsFacebookURL(rawURL) {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success":       false,
			"error_code":    models.ErrCodeInvalidURL,
			"error_message": "Supplied URL is not a recognized Facebook or TikTok post link",
		})
	}

	canonicalURL, _ := urlResolver.ResolveCanonicalURL(rawURL)
	if canonicalURL == "" {
		canonicalURL = rawURL
	}

	sourceType, sourceName := sourceDetector.DetectSource(canonicalURL)
	postID := urlResolver.ExtractPostID(canonicalURL)

	// Create new job
	method := models.ExtractionMethodOpenClawBrowser
	if req.PreferredMethod == models.ExtractionMethodMetaAPI {
		method = models.ExtractionMethodMetaAPI
	} else if req.PreferredMethod == models.ExtractionMethodManualFallback {
		method = models.ExtractionMethodManualFallback
	}

	job := importRepo.CreateJob(rawURL, canonicalURL, method, sourceType)
	jobID := job.JobID
	workerJobID := strings.TrimSpace(req.JobID)
	if workerJobID == "" {
		workerJobID = jobID
	}

	// Execute extraction pipeline synchronously for immediate review screen response
	importRepo.UpdateJobStatus(jobID, models.JobStateResolvingURL)
	importRepo.AddJobLog(jobID, "info", fmt.Sprintf("Facebook share URL resolved: %s", canonicalURL))

	importRepo.UpdateJobStatus(jobID, models.JobStateDetectingSource)
	importRepo.AddJobLog(jobID, "info", fmt.Sprintf("Source detected: %s", sourceName))

	var rawResult *models.FacebookImportResult
	var extractionMethodUsed = method

	// Step 1: Method 1 (Meta Graph API if not forced browser and postID available)
	if req.PreferredMethod != models.ExtractionMethodOpenClawBrowser && postID != "" {
		importRepo.UpdateJobStatus(jobID, models.JobStateCheckingAPI)
		importRepo.AddJobLog(jobID, "info", "Checking authorized Meta API access...")

		graphResult, errCode, err := graphClient.ExtractPost(postID)
		if err == nil && graphResult != nil {
			rawResult = graphResult
			rawResult.Source.Platform = "facebook"
			rawResult.Source.OriginalURL = rawURL
			rawResult.Source.CanonicalURL = canonicalURL
			rawResult.Source.SourceType = sourceType
			rawResult.Source.SourceName = sourceName
			extractionMethodUsed = models.ExtractionMethodMetaAPI
			importRepo.AddJobLog(jobID, "success", "Extracted content via Meta Graph API")
		} else {
			importRepo.AddJobLog(jobID, "warn", fmt.Sprintf("Meta API not available (%s). Continuing to OpenClaw browser fallback.", errCode))
		}
	}

	// Step 2: Method 2 (OpenClaw Live Browser fallback)
	if rawResult == nil {
		importRepo.UpdateJobStatus(jobID, models.JobStateOpeningBrowser)
		importRepo.AddJobLog(jobID, "info", "Opening authorized Facebook browser session...")

		browserResult, errCode, err := openClawClient.ExtractPostWithJob(canonicalURL, req.MaxImages, workerJobID)
		if err != nil {
			if errCode == "LOGIN_REQUIRED" || errCode == "RECONNECT_REQUIRED" {
				currentSessionState = models.SessionReconnectRequired
				if database.DB != nil {
					database.DB.Model(&models.BrowserSession{}).Where("user_id = ?", 1).Update("session_status", models.SessionReconnectRequired)
				}
			}
			importRepo.SetJobError(jobID, errCode, err.Error())
			updatedJob, _ := importRepo.GetJob(jobID)
			return c.Status(fiber.StatusOK).JSON(fiber.Map{
				"success": false,
				"job":     updatedJob,
			})
		}

		rawResult = browserResult
		rawResult.Source.Platform = "facebook"
		rawResult.Source.OriginalURL = rawURL
		rawResult.Source.CanonicalURL = canonicalURL
		rawResult.Source.SourceType = sourceType
		rawResult.Source.SourceName = sourceName
		if postID != "" && rawResult.Source.PostID == "" {
			rawResult.Source.PostID = postID
		}
		extractionMethodUsed = models.ExtractionMethodOpenClawBrowser
		importRepo.AddJobLog(jobID, "success", "Target post identified in browser")
	}

	// Step 3: Caption processing
	importRepo.UpdateJobStatus(jobID, models.JobStateExtractingCaption)
	if rawResult.Caption.Original != "" {
		importRepo.AddJobLog(jobID, "info", fmt.Sprintf("Caption extracted (%d characters)", len(rawResult.Caption.Original)))
	} else {
		importRepo.AddJobLog(jobID, "warn", "No caption text detected in target post")
	}

	// Step 4: Photo Downloading & Deduplication
	importRepo.UpdateJobStatus(jobID, models.JobStateDownloadingMedia)
	importRepo.AddJobLog(jobID, "info", fmt.Sprintf("%d photos detected in post container", len(rawResult.Images)))

	downloadedImages, dlErr := mediaDownloader.DownloadPostImages(jobID, rawResult.Images)
	if dlErr == nil && len(downloadedImages) > 0 {
		rawResult.Images = downloadedImages
		importRepo.AddJobLog(jobID, "success", fmt.Sprintf("%d photos downloaded & stored locally", len(downloadedImages)))
	} else {
		importRepo.AddJobLog(jobID, "warn", "Photos could not be downloaded locally; retaining source URLs")
	}

	// Step 5: AI Property Structuring
	importRepo.UpdateJobStatus(jobID, models.JobStateAnalyzing)
	importRepo.AddJobLog(jobID, "info", "Running AI property extraction on caption & media...")

	finalResult, aiErr := aiExtractor.ExtractPropertyDetails(rawResult.Caption.Original, rawResult.Images, &rawResult.Source)
	if aiErr == nil && finalResult != nil {
		finalResult.Source.ExtractionMethod = extractionMethodUsed
		rawResult = finalResult
		importRepo.AddJobLog(jobID, "success", "AI property analysis complete")
	}

	// Finalize Job
	importRepo.SetJobResult(jobID, rawResult)
	importRepo.AddJobLog(jobID, "success", "Ready for review")

	updatedJob, _ := importRepo.GetJob(jobID)
	return c.JSON(fiber.Map{
		"success": true,
		"job":     updatedJob,
		"result":  rawResult,
	})
}

type clientExtractedImageReq struct {
	Index           int    `json:"index"`
	FacebookPhotoID string `json:"facebook_photo_id"`
	SourceURL       string `json:"source_url"`
	Width           int    `json:"width"`
	Height          int    `json:"height"`
}

type clientIngestExtractRequest struct {
	URL          string                    `json:"url"`
	CanonicalURL string                    `json:"canonical_url"`
	Caption      string                    `json:"caption"`
	Author       string                    `json:"author"`
	PostID       string                    `json:"post_id"`
	Images       []clientExtractedImageReq `json:"images"`
}

// IngestClientExtractedPost downloads media & runs AI property structuring for posts extracted natively inside Desktop Electron.
func IngestClientExtractedPost(c *fiber.Ctx) error {
	var req clientIngestExtractRequest
	if err := c.BodyParser(&req); err != nil || strings.TrimSpace(req.URL) == "" {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success":       false,
			"error_code":    models.ErrCodeInvalidURL,
			"error_message": "Invalid extracted payload",
		})
	}

	rawURL := strings.TrimSpace(req.URL)
	canonicalURL := strings.TrimSpace(req.CanonicalURL)
	if canonicalURL == "" {
		canonicalURL, _ = urlResolver.ResolveCanonicalURL(rawURL)
		if canonicalURL == "" {
			canonicalURL = rawURL
		}
	}

	sourceType, sourceName := sourceDetector.DetectSource(canonicalURL)
	if strings.TrimSpace(req.Author) != "" {
		sourceName = strings.TrimSpace(req.Author)
	}
	postID := strings.TrimSpace(req.PostID)
	if postID == "" {
		postID = urlResolver.ExtractPostID(canonicalURL)
	}

	job := importRepo.CreateJob(rawURL, canonicalURL, models.ExtractionMethodOpenClawBrowser, sourceType)
	jobID := job.JobID

	src := models.SourceDetails{
		Platform:         "facebook",
		OriginalURL:      rawURL,
		CanonicalURL:     canonicalURL,
		SourceType:       sourceType,
		SourceName:       sourceName,
		PostID:           postID,
		ExtractionMethod: models.ExtractionMethodOpenClawBrowser,
	}

	rawImages := make([]models.ExtractedImage, 0, len(req.Images))
	for i, img := range req.Images {
		u := strings.TrimSpace(img.SourceURL)
		if u == "" {
			continue
		}
		idx := img.Index
		if idx <= 0 {
			idx = i + 1
		}
		rawImages = append(rawImages, models.ExtractedImage{
			Index:           idx,
			FacebookPhotoID: strings.TrimSpace(img.FacebookPhotoID),
			SourceURL:       u,
			Width:           img.Width,
			Height:          img.Height,
			Status:          "pending",
		})
	}

	importRepo.UpdateJobStatus(jobID, models.JobStateDownloadingMedia)
	downloadedImages, dlErr := mediaDownloader.DownloadPostImages(jobID, rawImages)
	if dlErr == nil && len(downloadedImages) > 0 {
		rawImages = downloadedImages
		importRepo.AddJobLog(jobID, "success", fmt.Sprintf("%d photos downloaded & stored locally", len(downloadedImages)))
	}

	importRepo.UpdateJobStatus(jobID, models.JobStateAnalyzing)
	finalResult, aiErr := aiExtractor.ExtractPropertyDetails(req.Caption, rawImages, &src)
	if aiErr != nil || finalResult == nil {
		finalResult = &models.FacebookImportResult{
			Source: src,
			Caption: models.CaptionDetails{
				Original: req.Caption,
				Cleaned:  strings.TrimSpace(req.Caption),
			},
			Images: rawImages,
		}
	} else {
		finalResult.Source.ExtractionMethod = models.ExtractionMethodOpenClawBrowser
	}

	importRepo.SetJobResult(jobID, finalResult)
	importRepo.AddJobLog(jobID, "success", "Ready for review (In-App Electron)")

	updatedJob, _ := importRepo.GetJob(jobID)
	return c.JSON(fiber.Map{
		"success": true,
		"job":     updatedJob,
		"result":  finalResult,
	})
}

// StartFacebookBrowser launches or focuses the persistent browser worker
func StartFacebookBrowser(c *fiber.Ctx) error {
	if err := openClawClient.LaunchBrowser(); err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"success": false,
			"error":   err.Error(),
		})
	}
	return c.JSON(fiber.Map{
		"success": true,
		"message": "OpenClaw browser initialized",
	})
}

// GetFacebookBrowserStatus returns the live status of the browser worker
func GetFacebookBrowserStatus(c *fiber.Ctx) error {
	status, err := openClawClient.GetBrowserStatus()
	if err != nil {
		return c.JSON(fiber.Map{
			"status":         "Disconnected",
			"worker_running": false,
			"session_state":  "DISCONNECTED",
		})
	}
	return c.JSON(fiber.Map{
		"status":         status.Status,
		"worker_running": status.WorkerRunning,
		"session_state":  status.SessionState,
		"lock_active":    status.LockActive,
	})
}

// GetFacebookExtractProgress proxies progress updates from the browser worker
func GetFacebookExtractProgress(c *fiber.Ctx) error {
	workerURL := utils.GetBrowserWorkerURL()
	progressURL := workerURL + "/facebook-extract-progress"
	if jobID := strings.TrimSpace(c.Query("job_id")); jobID != "" {
		progressURL += "?job_id=" + url.QueryEscape(jobID)
	}
	resp, err := http.Get(progressURL)
	if err != nil {
		return c.JSON(fiber.Map{
			"phase": "idle",
			"error": err.Error(),
		})
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return c.JSON(fiber.Map{"phase": "idle"})
	}

	c.Set("Content-Type", "application/json")
	return c.Send(body)
}

// ContinueFacebookBrowser resumes extraction after user manual login
func ContinueFacebookBrowser(c *fiber.Ctx) error {
	var req models.ExtractRequest
	_ = c.BodyParser(&req)
	return ExtractFacebookPost(c)
}

// AnalyzePropertyContent re-runs the AI analysis on caption and media
func AnalyzePropertyContent(c *fiber.Ctx) error {
	var req models.AnalyzeRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "Invalid request body"})
	}

	res, err := aiExtractor.ExtractPropertyDetails(req.Caption, req.Images, req.Source)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": err.Error()})
	}

	return c.JSON(fiber.Map{
		"success": true,
		"result":  res,
	})
}

// SaveToPropertyInbox saves reviewed Facebook import data into EstateAutomate's Property structure
func SaveToPropertyInbox(c *fiber.Ctx) error {
	var req models.SaveToInboxRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "Invalid request payload"})
	}

	res := req.Result
	now := time.Now()
	todayStr := now.Format("060102")
	refCode := fmt.Sprintf("BH%s-%04d", todayStr, (now.UnixNano()%9000)+1000)

	platform := "facebook"
	if res.Source.Platform == "tiktok" || strings.Contains(strings.ToLower(res.Source.SourceType), "tiktok") || strings.Contains(strings.ToLower(res.Source.CanonicalURL), "tiktok") {
		platform = "tiktok"
	}

	projectName := "Bangkok Property"
	if res.Property.ProjectName != nil && *res.Property.ProjectName != "" {
		projectName = *res.Property.ProjectName
	} else if res.Source.PostID != "" {
		if platform == "tiktok" {
			projectName = fmt.Sprintf("TikTok Post #%s", res.Source.PostID)
		} else {
			projectName = fmt.Sprintf("Facebook Post #%s", res.Source.PostID)
		}
	}

	listingType := "RENT"
	if res.Property.ListingType != nil && *res.Property.ListingType != "" {
		listingType = *res.Property.ListingType
	}

	title := fmt.Sprintf("%s - %s", projectName, listingType)
	if res.Property.Bedrooms != nil {
		title = fmt.Sprintf("%s (%d Bed)", title, *res.Property.Bedrooms)
	}

	var rentPrice float64 = 0
	var salePrice float64 = 0
	if res.Property.Price != nil {
		if listingType == "SALE" {
			salePrice = *res.Property.Price
		} else {
			rentPrice = *res.Property.Price
		}
	}

	var originalImages []string
	for _, img := range res.Images {
		if img.StoredURL != "" {
			originalImages = append(originalImages, img.StoredURL)
		} else if img.SourceURL != "" {
			originalImages = append(originalImages, img.SourceURL)
		}
	}

	contactStr := ""
	if res.Contact.Phone != nil && *res.Contact.Phone != "" {
		contactStr += "Tel: " + *res.Contact.Phone + " "
	}
	if res.Contact.Line != nil && *res.Contact.Line != "" {
		contactStr += "Line: " + *res.Contact.Line
	}

	// Create Property record for frontend / database
	propertyRecord := fiber.Map{
		"id":              time.Now().UnixMilli(),
		"code":            refCode,
		"projectName":     projectName,
		"propertyType":    "CONDO",
		"listingType":     listingType,
		"platform":        platform,
		"socialMediaType": platform,
		"sourcePlatform":  platform,
		"sourceType":      res.Source.SourceType,
		"title":           title,
		"description":     res.Caption.Original,
		"rentPrice":       rentPrice,
		"salePrice":       salePrice,
		"bedrooms":        res.Property.Bedrooms,
		"bathrooms":       res.Property.Bathrooms,
		"sizeSqm":         res.Property.SizeSqm,
		"floor":           res.Property.Floor,
		"btsMrt":          res.Property.NearestTransit,
		"contactInfo":     contactStr,
		"status":          "NEW",
		"sourceUrl":       res.Source.CanonicalURL,
		"sourceAuthor":    res.Source.SourceName,
		"originalImages":  originalImages,
		"enhancedImages":  originalImages,
		"finalImages":     originalImages,
		"createdAt":       "Just now",
	}

	// Persist to database if DB connected
	if database.DB != nil {
		importSource := models.ImportSource{
			FacebookURL:     res.Source.OriginalURL,
			NormalizedURL:   res.Source.CanonicalURL,
			FacebookPostID:  res.Source.PostID,
			Platform:        platform,
			SourceType:      res.Source.SourceType,
			SourceName:      res.Source.SourceName,
			OriginalContent: res.Caption.Original,
			ImportTimestamp: now,
			Provider:        res.Source.ExtractionMethod,
			ImportStatus:    models.ImportSuccess,
		}
		_ = database.DB.Create(&importSource)
	}

	return c.JSON(fiber.Map{
		"success":  true,
		"property": propertyRecord,
		"message":  "Property successfully saved to Property Inbox",
	})
}

// GetFacebookImportJob returns the current status and logs for a job
func GetFacebookImportJob(c *fiber.Ctx) error {
	id := c.Params("id")
	job, exists := importRepo.GetJob(id)
	if !exists {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"error": "Job not found"})
	}
	return c.JSON(fiber.Map{
		"success": true,
		"job":     job,
	})
}

// UploadFacebookImportPhotos handles manual fallback photo uploads
func UploadFacebookImportPhotos(c *fiber.Ctx) error {
	form, err := c.MultipartForm()
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "Failed to parse multipart form"})
	}

	files := form.File["photos"]
	jobID := c.FormValue("job_id")
	if jobID == "" {
		jobID = fmt.Sprintf("MANUAL-%s", time.Now().Format("20060102-150405"))
	}

	var savedImages []models.ExtractedImage
	for idx, file := range files {
		f, err := file.Open()
		if err != nil {
			continue
		}
		bytes, err := io.ReadAll(f)
		f.Close()
		if err != nil {
			continue
		}

		img, err := mediaDownloader.SaveUploadedFile(jobID, idx+1, file.Filename, bytes)
		if err == nil && img != nil {
			savedImages = append(savedImages, *img)
		}
	}

	return c.JSON(fiber.Map{
		"success": true,
		"job_id":  jobID,
		"images":  savedImages,
	})
}

// ProxyFacebookImage streams an image through the backend with permissive CORS for clipboard copy
func ProxyFacebookImage(c *fiber.Ctx) error {
	targetURL := c.Query("url")
	if strings.TrimSpace(targetURL) == "" {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "url parameter required"})
	}

	req, err := http.NewRequest("GET", targetURL, nil)
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "Invalid URL"})
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
	req.Header.Set("Accept", "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8")

	client := &http.Client{Timeout: 15 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return c.Status(fiber.StatusBadGateway).JSON(fiber.Map{"error": "Failed to fetch image"})
	}
	defer resp.Body.Close()

	bodyBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": "Failed to read image"})
	}

	contentType := resp.Header.Get("Content-Type")
	if contentType == "" {
		contentType = "image/jpeg"
	}

	c.Set("Content-Type", contentType)
	c.Set("Access-Control-Allow-Origin", "*")
	c.Set("Cache-Control", "public, max-age=86400")
	return c.Send(bodyBytes)
}

type GenerateAICopyRequest struct {
	Provider     string `json:"provider"` // "google_ai", "openai", "laozhang_ai", "runware_ai", or "custom_openai"
	TemplateID   string `json:"template_id"`
	TemplateName string `json:"template_name"`
	TemplateText string `json:"template_text"`
	RawContent   string `json:"raw_content"`
	CustomPrompt string `json:"custom_prompt"`
	APIKey       string `json:"api_key"`
	BaseURL      string `json:"base_url,omitempty"`
	Model        string `json:"model"`
	ListingCode  string `json:"listing_code,omitempty"`
}

// GenerateAICopy modifies raw content using Google AI (Gemini) or OpenAI and the selected prompt template
func GenerateAICopy(c *fiber.Ctx) error {
	var req GenerateAICopyRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   "Invalid request payload",
		})
	}

	if strings.TrimSpace(req.RawContent) == "" {
		if strings.TrimSpace(req.TemplateText) != "" || strings.TrimSpace(req.CustomPrompt) != "" {
			req.RawContent = "No raw content extracted. Generate a standard high-quality property listing template based on prompt instructions."
		} else {
			req.RawContent = "Featured Luxury Condo in Bangkok. Modern amenities, convenient transit location, full furnishings."
		}
	}

	prompt := req.TemplateText
	if strings.TrimSpace(req.CustomPrompt) != "" {
		if strings.TrimSpace(prompt) != "" {
			prompt = req.CustomPrompt + "\n\n" + prompt
		} else {
			prompt = req.CustomPrompt
		}
	}
	if strings.TrimSpace(prompt) == "" {
		prompt = "Create a professional real estate rental listing copy. Highlight key property features, monthly price, location, bedrooms, and contact details."
	}

	// Dynamic unique listing code replacement
	if strings.TrimSpace(req.ListingCode) != "" {
		code := strings.TrimSpace(req.ListingCode)
		codePlaceholderRegex := regexp.MustCompile(`(?i)\[(?:NEW\s+)?(?:RANDOM\s+)?CODE\]|\[(?:NEW\s+)?(?:GENERATED\s+)?CODE\]|\[(?:LISTING|PROPERTY)\s*CODE\]|\[(?:LISTING\s*ID|REF|CODE_FORMAT)\]|\{(?:NEW\s+)?(?:RANDOM\s+)?CODE\}|\{(?:LISTING|PROPERTY)\s*CODE\}|\<(?:NEW\s+)?(?:RANDOM\s+)?CODE\>|\[(?:CODE|LISTING\s*CODE|LISTING\s*ID|PROPERTY\s*CODE|REF|CODE_FORMAT)\]|\{(?:CODE|LISTING\s*CODE|LISTING\s*ID|PROPERTY\s*CODE|REF|CODE_FORMAT)\}|<(?:CODE|LISTING\s*CODE|LISTING\s*ID|PROPERTY\s*CODE|REF|CODE_FORMAT)>`)
		prompt = codePlaceholderRegex.ReplaceAllString(prompt, code)

		codeLineRegex := regexp.MustCompile(`(?i)((?:•\s*)?(?:Property\s*Code|Listing\s*Code|Unit\s*Code|Code|Ref|Listing\s*ID):\s*)(?:\[[^\]\r\n]*\]|N/A|null|none|\.{3}|—|-)`)
		prompt = codeLineRegex.ReplaceAllString(prompt, fmt.Sprintf("${1}%s", code))

		codeInstructionRegex := regexp.MustCompile(`(?i)Always\s+include\s+one\s+newly\s+generated\s+property\s+code\.?`)
		prompt = codeInstructionRegex.ReplaceAllString(prompt, fmt.Sprintf(`Always use the authorized property code "%s". Do not invent or generate a different code.`, code))

		detectCodeRegex := regexp.MustCompile(`(?i)(?:Property\s*Code|Listing\s*Code|Listing\s*ID|\bCode\b)`)
		if detectCodeRegex.MatchString(prompt) {
			prompt = prompt + fmt.Sprintf("\n\n[Property Code Requirement: The authorized unique code for this listing is \"%s\". Whenever \"Property Code\" or \"Code\" is output, strictly use \"%s\". Do not generate or invent a different code.]", code, code)
		}
	}

	var generatedText string
	var err error
	provider := strings.ToLower(strings.TrimSpace(req.Provider))
	if provider == "custom_openai" || strings.TrimSpace(req.BaseURL) != "" {
		if provider == "" {
			provider = "custom_openai"
		}
		generatedText, err = googleAIService.GenerateContentWithCustomOpenAI(prompt, req.RawContent, req.APIKey, req.BaseURL, req.Model)
	} else if provider == "laozhang_ai" || provider == "laozhang" {
		provider = "laozhang_ai"
		generatedText, err = googleAIService.GenerateContentWithLaoZhangAI(prompt, req.RawContent, req.APIKey, req.Model)
	} else if provider == "openai" {
		generatedText, err = googleAIService.GenerateContentWithOpenAI(prompt, req.RawContent, req.APIKey, req.Model)
	} else if provider == "runware_ai" || provider == "runware" || services.IsRunwareModelID(req.Model) {
		provider = "runware_ai"
		runwareSvc := services.NewRunwareService()
		generatedText, err = runwareSvc.GenerateTextWithRunware(prompt, req.RawContent, req.APIKey, req.Model)
	} else {
		provider = "google_ai"
		generatedText, err = googleAIService.GenerateContent(prompt, req.RawContent, req.APIKey, req.Model)
	}

	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"success": false,
			"error":   fmt.Sprintf("Failed to generate AI copy: %v", err),
		})
	}

	if strings.TrimSpace(req.ListingCode) != "" {
		code := strings.TrimSpace(req.ListingCode)
		codePlaceholderRegex := regexp.MustCompile(`(?i)\[(?:NEW\s+)?(?:RANDOM\s+)?CODE\]|\[(?:NEW\s+)?(?:GENERATED\s+)?CODE\]|\[(?:LISTING|PROPERTY)\s*CODE\]|\[(?:LISTING\s*ID|REF|CODE_FORMAT)\]|\{(?:NEW\s+)?(?:RANDOM\s+)?CODE\}|\{(?:LISTING|PROPERTY)\s*CODE\}|\<(?:NEW\s+)?(?:RANDOM\s+)?CODE\>|\[(?:CODE|LISTING\s*CODE|LISTING\s*ID|PROPERTY\s*CODE|REF|CODE_FORMAT)\]|\{(?:CODE|LISTING\s*CODE|LISTING\s*ID|PROPERTY\s*CODE|REF|CODE_FORMAT)\}|<(?:CODE|LISTING\s*CODE|LISTING\s*ID|PROPERTY\s*CODE|REF|CODE_FORMAT)>`)
		generatedText = codePlaceholderRegex.ReplaceAllString(generatedText, code)

		propertyCodeLineRegex := regexp.MustCompile(`(?i)((?:•\s*)?(?:Property\s*Code|Listing\s*Code|Unit\s*Code):\s*)([^\r\n]+)`)
		generatedText = propertyCodeLineRegex.ReplaceAllString(generatedText, fmt.Sprintf("${1}%s", code))

		codeNaRegex := regexp.MustCompile(`(?i)(?:Code|Listing\s*Code|Listing\s*ID|Ref):\s*\[?(?:N/A|null|none|\.{3}|—|-)\]?`)
		generatedText = codeNaRegex.ReplaceAllString(generatedText, fmt.Sprintf("Code: %s", code))
	}

	return c.JSON(fiber.Map{
		"success":           true,
		"generated_content": generatedText,
		"template_name":     req.TemplateName,
		"provider":          provider,
	})
}

type LocalFolderFile struct {
	Filename string `json:"filename"`
	Data     string `json:"data"` // base64 data-url or http url
}

type SaveToFolderRequest struct {
	TargetDirectory string            `json:"target_directory"`
	FolderName      string            `json:"folder_name"`
	Files           []LocalFolderFile `json:"files"`
}

// SavePhotosToLocalFolder saves photo files directly into the user's Downloads or specified local folder
func SavePhotosToLocalFolder(c *fiber.Ctx) error {
	var req SaveToFolderRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   "Invalid request payload",
		})
	}

	homeDir, err := os.UserHomeDir()
	if err != nil {
		homeDir = "/tmp"
	}

	baseDir := filepath.Join(homeDir, "Downloads")
	if req.TargetDirectory != "" && req.TargetDirectory != "/Downloads" && req.TargetDirectory != "Downloads" {
		expanded := req.TargetDirectory
		if strings.HasPrefix(expanded, "~/") {
			expanded = filepath.Join(homeDir, expanded[2:])
		} else if strings.HasPrefix(expanded, "/Downloads") {
			expanded = filepath.Join(homeDir, expanded[1:])
		} else if !filepath.IsAbs(expanded) {
			expanded = filepath.Join(homeDir, expanded)
		}
		baseDir = expanded
	}

	folderName := strings.TrimSpace(req.FolderName)
	if folderName == "" {
		folderName = "Photos"
	}
	invalidChars := regexp.MustCompile(`[/\\?%*:|"<>]+`)
	cleanFolderName := invalidChars.ReplaceAllString(folderName, "-")
	cleanFolderName = strings.Trim(cleanFolderName, " .-")
	if cleanFolderName == "" {
		cleanFolderName = "Photos"
	}

	targetFolder := filepath.Join(baseDir, cleanFolderName)
	if err := os.MkdirAll(targetFolder, 0755); err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"success": false,
			"error":   fmt.Sprintf("Failed to create folder: %v", err),
		})
	}

	savedCount := 0
	usedNames := make(map[string]int)
	for _, f := range req.Files {
		if f.Filename == "" || f.Data == "" {
			continue
		}
		cleanName := filepath.Base(invalidChars.ReplaceAllString(f.Filename, "-"))
		if count, exists := usedNames[cleanName]; exists {
			usedNames[cleanName] = count + 1
			ext := filepath.Ext(cleanName)
			base := strings.TrimSuffix(cleanName, ext)
			cleanName = fmt.Sprintf("%s_%d%s", base, count+1, ext)
		} else {
			usedNames[cleanName] = 1
		}
		filePath := filepath.Join(targetFolder, cleanName)

		var fileBytes []byte
		if strings.HasPrefix(f.Data, "data:") {
			parts := strings.SplitN(f.Data, ",", 2)
			if len(parts) == 2 {
				b, err := base64.StdEncoding.DecodeString(parts[1])
				if err == nil {
					fileBytes = b
				}
			}
		} else if strings.HasPrefix(f.Data, "http://") || strings.HasPrefix(f.Data, "https://") {
			resp, err := http.Get(f.Data)
			if err == nil && resp.StatusCode == 200 {
				b, _ := io.ReadAll(resp.Body)
				resp.Body.Close()
				fileBytes = b
			}
		} else if strings.HasPrefix(f.Data, "/storage/") {
			candidates := []string{
				filepath.Join("storage", strings.TrimPrefix(f.Data, "/storage/")),
				filepath.Join("backend", "storage", strings.TrimPrefix(f.Data, "/storage/")),
			}
			for _, c := range candidates {
				if b, err := os.ReadFile(c); err == nil && len(b) > 0 {
					fileBytes = b
					break
				}
			}
		}

		if len(fileBytes) > 0 {
			realExt := ""
			if len(fileBytes) >= 8 && fileBytes[0] == 0x89 && fileBytes[1] == 0x50 && fileBytes[2] == 0x4E && fileBytes[3] == 0x47 {
				realExt = ".png"
			} else if len(fileBytes) >= 3 && fileBytes[0] == 0xFF && fileBytes[1] == 0xD8 && fileBytes[2] == 0xFF {
				realExt = ".jpg"
			} else if len(fileBytes) >= 12 && string(fileBytes[0:4]) == "RIFF" && string(fileBytes[8:12]) == "WEBP" {
				realExt = ".webp"
			}
			if realExt != "" {
				extRe := regexp.MustCompile(`(?i)\.(png|jpe?g|webp|gif)$`)
				if extRe.MatchString(cleanName) {
					cleanName = extRe.ReplaceAllString(cleanName, realExt)
				} else {
					cleanName += realExt
				}
				filePath = filepath.Join(targetFolder, cleanName)
			}
			if err := os.WriteFile(filePath, fileBytes, 0644); err == nil {
				savedCount++
			}
		}
	}

	// Reveal in Finder if possible
	_ = exec.Command("open", targetFolder).Start()

	return c.JSON(fiber.Map{
		"success":     true,
		"folder_path": targetFolder,
		"saved_count": savedCount,
	})
}

type InspectAIKeyRequest struct {
	Engine  string `json:"engine"`
	BaseURL string `json:"base_url"`
	APIKey  string `json:"api_key"`
}

type InspectedAIModel struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Purpose string `json:"purpose"` // "text" or "all"
	OwnedBy string `json:"owned_by,omitempty"`
}

func inferModelPurpose(modelID string) string {
	if services.IsImageGenerationModelID(modelID) && !services.IsTextLLMModelID(modelID) {
		return "all"
	}
	return "text"
}

func normalizeAIGatewayURLs(engine string, rawBaseURL string) (origin string, v1Base string) {
	trimmed := strings.TrimSpace(rawBaseURL)
	if trimmed == "" {
		switch strings.ToLower(strings.TrimSpace(engine)) {
		case "openai":
			return "https://api.openai.com", "https://api.openai.com/v1"
		case "laozhang_ai":
			return "https://api.laozhang.ai", "https://api.laozhang.ai/v1"
		default:
			return "", ""
		}
	}
	if !strings.HasPrefix(trimmed, "http://") && !strings.HasPrefix(trimmed, "https://") {
		trimmed = "https://" + trimmed
	}
	u, err := url.Parse(trimmed)
	if err != nil || u.Host == "" {
		cleaned := strings.TrimRight(trimmed, "/")
		return cleaned, cleaned
	}
	origin = u.Scheme + "://" + u.Host
	p := strings.TrimRight(u.Path, "/")
	// If user pasted dashboard/key-check URL like https://api.xpiki.com/key?fbclid=...
	if p == "" || p == "/key" || strings.HasPrefix(p, "/key/") || strings.HasPrefix(p, "/personal") {
		return origin, origin + "/v1"
	}
	p = strings.TrimSuffix(p, "/chat/completions")
	p = strings.TrimSuffix(p, "/models")
	if p == "" {
		return origin, origin + "/v1"
	}
	return origin, origin + p
}

// InspectAIKey validates an API key/token against its provider or gateway, fetches available models,
// and retrieves quota/usage telemetry (supporting both standard /v1/models and gateway /api/public/key-status).
func InspectAIKey(c *fiber.Ctx) error {
	var req InspectAIKeyRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   "Invalid request payload",
		})
	}

	apiKey := strings.TrimSpace(req.APIKey)
	if apiKey == "" {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   "API key/token is required",
		})
	}

	engine := strings.ToLower(strings.TrimSpace(req.Engine))
	origin, v1Base := normalizeAIGatewayURLs(engine, req.BaseURL)
	client := &http.Client{Timeout: 20 * time.Second}

	models := make([]InspectedAIModel, 0)
	seenModels := make(map[string]bool)
	appendModel := func(id, name, ownedBy string) {
		cleanID := strings.TrimSpace(id)
		if cleanID == "" {
			return
		}
		key := strings.ToLower(cleanID)
		if seenModels[key] {
			return
		}
		seenModels[key] = true
		cleanName := strings.TrimSpace(name)
		if cleanName == "" {
			cleanName = cleanID
		}
		models = append(models, InspectedAIModel{
			ID:      cleanID,
			Name:    cleanName,
			Purpose: inferModelPurpose(cleanID),
			OwnedBy: ownedBy,
		})
	}

	var modelFetchErr string
	if engine == "google_ai" && strings.TrimSpace(req.BaseURL) == "" {
		gURL := "https://generativelanguage.googleapis.com/v1beta/models?key=" + url.QueryEscape(apiKey)
		resp, err := client.Get(gURL)
		if err != nil {
			modelFetchErr = err.Error()
		} else {
			defer resp.Body.Close()
			bodyBytes, _ := io.ReadAll(resp.Body)
			if resp.StatusCode >= 200 && resp.StatusCode < 300 {
				var gRes struct {
					Models []struct {
						Name                       string   `json:"name"`
						DisplayName                string   `json:"displayName"`
						SupportedGenerationMethods []string `json:"supportedGenerationMethods"`
					} `json:"models"`
				}
				if json.Unmarshal(bodyBytes, &gRes) == nil {
					for _, m := range gRes.Models {
						shortID := strings.TrimPrefix(m.Name, "models/")
						appendModel(shortID, m.DisplayName, "google")
					}
				}
			} else {
				modelFetchErr = fmt.Sprintf("Google API returned HTTP %d", resp.StatusCode)
			}
		}
	} else if v1Base != "" {
		httpReq, err := http.NewRequest("GET", strings.TrimRight(v1Base, "/")+"/models", nil)
		if err != nil {
			modelFetchErr = err.Error()
		} else {
			httpReq.Header.Set("Authorization", "Bearer "+apiKey)
			resp, err := client.Do(httpReq)
			if err != nil {
				modelFetchErr = err.Error()
			} else {
				defer resp.Body.Close()
				bodyBytes, _ := io.ReadAll(resp.Body)
				if resp.StatusCode >= 200 && resp.StatusCode < 300 {
					var oaiRes struct {
						Data []struct {
							ID      string `json:"id"`
							OwnedBy string `json:"owned_by"`
						} `json:"data"`
					}
					if json.Unmarshal(bodyBytes, &oaiRes) == nil {
						for _, m := range oaiRes.Data {
							appendModel(m.ID, m.ID, m.OwnedBy)
						}
					}
				} else {
					var errObj struct {
						Error *struct {
							Message string `json:"message"`
						} `json:"error"`
						Message string `json:"message"`
					}
					_ = json.Unmarshal(bodyBytes, &errObj)
					if errObj.Error != nil && errObj.Error.Message != "" {
						modelFetchErr = errObj.Error.Message
					} else if errObj.Message != "" {
						modelFetchErr = errObj.Message
					} else {
						modelFetchErr = fmt.Sprintf("Provider returned HTTP %d", resp.StatusCode)
					}
				}
			}
		}
	}

	// Probe public gateway key-status & usage telemetry if origin is available (e.g. https://api.xpiki.com)
	var quotaSummary map[string]interface{}
	if origin != "" && engine != "google_ai" {
		statusReq, err := http.NewRequest("POST", origin+"/api/public/key-status", nil)
		if err == nil {
			statusReq.Header.Set("Authorization", "Bearer "+apiKey)
			statusResp, err := client.Do(statusReq)
			if err == nil {
				statusBody, _ := io.ReadAll(statusResp.Body)
				statusResp.Body.Close()
				if statusResp.StatusCode >= 200 && statusResp.StatusCode < 300 {
					var ksRes struct {
						Code    int                    `json:"code"`
						Message string                 `json:"message"`
						Data    map[string]interface{} `json:"data"`
					}
					if json.Unmarshal(statusBody, &ksRes) == nil && ksRes.Code == 0 && ksRes.Data != nil {
						quotaSummary = ksRes.Data
					}
				}
			}
		}

		// Fetch usage + conversion models breakdown
		usageReq, err := http.NewRequest("GET", origin+"/api/public/key-status/usage?days=14&top_n=25", nil)
		if err == nil {
			usageReq.Header.Set("Authorization", "Bearer "+apiKey)
			usageResp, err := client.Do(usageReq)
			if err == nil {
				usageBody, _ := io.ReadAll(usageResp.Body)
				usageResp.Body.Close()
				if usageResp.StatusCode >= 200 && usageResp.StatusCode < 300 {
					var kuRes struct {
						Code int                    `json:"code"`
						Data map[string]interface{} `json:"data"`
					}
					if json.Unmarshal(usageBody, &kuRes) == nil && kuRes.Code == 0 && kuRes.Data != nil {
						if quotaSummary == nil {
							quotaSummary = make(map[string]interface{})
						}
						if totalReqs, ok := kuRes.Data["total_requests"]; ok {
							quotaSummary["total_requests"] = totalReqs
						}
						if convRaw, ok := kuRes.Data["conversion"].(map[string]interface{}); ok {
							quotaSummary["conversion"] = convRaw
							if convModels, ok := convRaw["models"].([]interface{}); ok {
								for _, cm := range convModels {
									if item, ok := cm.(map[string]interface{}); ok {
										slug, _ := item["slug"].(string)
										name, _ := item["name"].(string)
										if slug != "" {
											appendModel(slug, name, "gateway")
										}
									}
								}
							}
						}
						if usedModels, ok := kuRes.Data["models"].([]interface{}); ok {
							quotaSummary["used_models"] = usedModels
						}
					}
				}
			}
		}
	}

	if len(models) == 0 && quotaSummary == nil {
		msg := modelFetchErr
		if msg == "" {
			msg = "No models or key quota information returned for this token."
		}
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   msg,
		})
	}

	return c.JSON(fiber.Map{
		"success":          true,
		"normalized_base":  v1Base,
		"origin":           origin,
		"models":           models,
		"quota":            quotaSummary,
		"model_fetch_note": modelFetchErr,
	})
}

// CheckProviderImageModels queries the active provider for supported models and strictly partitions
// image generation / editing models from Text LLMs so image enhancement never misroutes Text LLMs.
func CheckProviderImageModels(c *fiber.Ctx) error {
	var req InspectAIKeyRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   "Invalid request payload",
		})
	}

	engine := strings.ToLower(strings.TrimSpace(req.Engine))
	if engine == "runware_ai" || engine == "runware" {
		builtIns := []InspectedAIModel{
			{ID: "runware:101@1", Name: "FLUX.1 Schnell", Purpose: "all", OwnedBy: "runware"},
			{ID: "runware:100@1", Name: "SDXL Realism", Purpose: "all", OwnedBy: "runware"},
			{ID: "runware:102@1", Name: "FLUX.1 Dev", Purpose: "all", OwnedBy: "runware"},
			{ID: "civitai:133005@782002", Name: "Juggernaut XL", Purpose: "all", OwnedBy: "runware"},
			{ID: "google:nano-banana@2.1", Name: "Nano Banana 2.1", Purpose: "all", OwnedBy: "runware"},
			{ID: "google:nano-banana@2-lite", Name: "Nano Banana 2 Lite", Purpose: "all", OwnedBy: "runware"},
			{ID: "runware:upscale", Name: "Upscale & Restore (2x)", Purpose: "upscale", OwnedBy: "runware"},
		}
		return c.JSON(fiber.Map{
			"success":         true,
			"normalized_base": "https://api.runware.ai/v1",
			"image_models":    builtIns,
			"text_models":     []InspectedAIModel{},
			"total_models":    len(builtIns),
		})
	}

	catalog, err := services.DiscoverProviderModels(c.Context(), engine, req.BaseURL, req.APIKey)
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   err.Error(),
		})
	}

	imageModels := make([]InspectedAIModel, 0, len(catalog.ImageModels))
	for _, id := range catalog.ImageModels {
		imageModels = append(imageModels, InspectedAIModel{ID: id, Name: id, Purpose: "all"})
	}
	textModels := make([]InspectedAIModel, 0, len(catalog.TextModels))
	for _, id := range catalog.TextModels {
		textModels = append(textModels, InspectedAIModel{ID: id, Name: id, Purpose: "text"})
	}

	return c.JSON(fiber.Map{
		"success":         true,
		"normalized_base": catalog.NormalizedBase,
		"origin":          catalog.Origin,
		"image_models":    imageModels,
		"text_models":     textModels,
		"total_models":    len(catalog.AllModels),
	})
}

