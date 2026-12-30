package handlers

import (
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"github.com/gofiber/fiber/v2"
	"github.com/zinwaishine/estate-automate/backend/internal/models"
	"github.com/zinwaishine/estate-automate/backend/internal/services"
	"github.com/zinwaishine/estate-automate/backend/internal/utils"
)

// ListBrowserProfiles handles GET /api/browser/profiles
func ListBrowserProfiles(c *fiber.Ctx) error {
	if isBrowserSyncDisabled() {
		return c.JSON(fiber.Map{
			"status":                "success",
			"profiles":              []interface{}{},
			"browser_sync_disabled": true,
		})
	}
	svc := services.GetBrowserProfileService()
	profiles, err := svc.ListProfiles()
	if err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": fmt.Sprintf("Failed to list browser profiles: %v", err),
		})
	}
	return c.JSON(fiber.Map{
		"status":   "success",
		"profiles": profiles,
	})
}

// RegisterBrowserProfile handles POST /api/browser/profiles/register
func RegisterBrowserProfile(c *fiber.Ctx) error {
	if isBrowserSyncDisabled() {
		return c.Status(http.StatusOK).JSON(fiber.Map{
			"status":                "error",
			"browser_sync_disabled": true,
			"message":               "Browser sync is disabled on VPS.",
		})
	}
	var body struct {
		ProfileKey  string `json:"profile_key"`
		DisplayName string `json:"display_name"`
		Email       string `json:"email"`
	}
	if err := c.BodyParser(&body); err != nil || body.ProfileKey == "" {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status":  "error",
			"message": "profile_key and display_name are required",
		})
	}

	svc := services.GetBrowserProfileService()
	profile, err := svc.RegisterProfile(body.ProfileKey, body.DisplayName, body.Email)
	if err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": fmt.Sprintf("Failed to register profile: %v", err),
		})
	}
	return c.JSON(fiber.Map{
		"status":  "success",
		"profile": profile,
	})
}

// SyncBrowserProfiles handles POST /api/browser/profiles/sync
func SyncBrowserProfiles(c *fiber.Ctx) error {
	if isBrowserSyncDisabled() {
		return c.JSON(fiber.Map{
			"status":                "success",
			"added_count":           0,
			"profiles":              []interface{}{},
			"browser_sync_disabled": true,
		})
	}
	svc := services.GetBrowserProfileService()
	profiles, addedCount, err := svc.SyncDiscoveredProfiles()
	if err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": fmt.Sprintf("Failed to sync browser profiles: %v", err),
		})
	}
	return c.JSON(fiber.Map{
		"status":      "success",
		"added_count": addedCount,
		"profiles":    profiles,
	})
}

// OpenBrowserProfile handles POST /api/browser/profiles/:id/open
func OpenBrowserProfile(c *fiber.Ctx) error {
	if isBrowserSyncDisabled() {
		return c.Status(http.StatusOK).JSON(fiber.Map{
			"status":                "error",
			"browser_sync_disabled": true,
			"message":               "Browser sync is disabled on VPS.",
		})
	}
	idStr := c.Params("id")
	id, err := strconv.ParseUint(idStr, 10, 32)
	if err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status":  "error",
			"message": "Invalid profile ID",
		})
	}

	var body struct {
		ProfileKey string `json:"profile_key"`
	}
	_ = c.BodyParser(&body)

	svc := services.GetBrowserProfileService()
	targetKey := body.ProfileKey
	if targetKey == "" {
		profiles, err := svc.ListProfiles()
		if err != nil {
			return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
				"status":  "error",
				"message": "Failed to locate profile",
			})
		}

		for _, p := range profiles {
			if p.ID == uint(id) {
				targetKey = p.ProfileKey
				break
			}
		}
	}

	if targetKey == "" {
		targetKey = "Default"
	}

	if err := svc.LaunchOrFocusProfile(targetKey); err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": fmt.Sprintf("Failed to launch/focus profile %s: %v", targetKey, err),
		})
	}
	return c.JSON(fiber.Map{
		"status":      "success",
		"message":     fmt.Sprintf("Chrome profile %s focused/launched", targetKey),
		"profile_key": targetKey,
	})
}

// OpenBrowserProfileURL handles POST /api/browser/profiles/:id/open-url
// Opens a specific URL in the correct external Chrome profile (not the web app browser).
func OpenBrowserProfileURL(c *fiber.Ctx) error {
	if isBrowserSyncDisabled() {
		return c.Status(http.StatusOK).JSON(fiber.Map{
			"status":                "error",
			"browser_sync_disabled": true,
			"message":               "Browser sync is disabled on VPS.",
		})
	}
	idStr := c.Params("id")
	id, err := strconv.ParseUint(idStr, 10, 32)
	if err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status":  "error",
			"message": "Invalid profile ID",
		})
	}

	var body struct {
		URL        string `json:"url"`
		ProfileKey string `json:"profile_key"`
	}
	if err := c.BodyParser(&body); err != nil || body.URL == "" {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status":  "error",
			"message": "Missing or invalid 'url' in request body",
		})
	}

	svc := services.GetBrowserProfileService()
	targetKey := body.ProfileKey
	if targetKey == "" {
		profiles, err := svc.ListProfiles()
		if err != nil {
			return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
				"status":  "error",
				"message": "Failed to locate profile",
			})
		}

		for _, p := range profiles {
			if p.ID == uint(id) {
				targetKey = p.ProfileKey
				break
			}
		}
	}
	if targetKey == "" {
		targetKey = "Default"
	}

	if err := svc.LaunchProfileWithURL(targetKey, body.URL); err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": fmt.Sprintf("Failed to open URL in profile %s: %v", targetKey, err),
		})
	}
	return c.JSON(fiber.Map{
		"status":      "success",
		"message":     fmt.Sprintf("URL opened in Chrome profile %s", targetKey),
		"profile_key": targetKey,
		"url":         body.URL,
	})
}

// FocusBrowserTabGroup handles POST /api/browser/profiles/focus-group
// Focuses the chosen Chrome profile and activates its tab group.
func FocusBrowserTabGroup(c *fiber.Ctx) error {
	if isBrowserSyncDisabled() {
		return c.Status(http.StatusOK).JSON(fiber.Map{
			"status":                "error",
			"browser_sync_disabled": true,
			"message":               "Browser sync is disabled on VPS.",
		})
	}
	var body struct {
		ProfileID        uint     `json:"profile_id"`
		ProfileKey       string   `json:"profile_key"`
		GroupName        string   `json:"group_name"`
		TabID            string   `json:"tab_id"`
		URL              string   `json:"url"`
		GroupTabUrls     []string `json:"group_tab_urls"`
		TabMode          string   `json:"tab_mode"`
		WorkerCount      int      `json:"worker_count"`
		ReuseSessionTabs *bool    `json:"reuse_session_tabs"`
		Force            bool     `json:"force"`
	}
	_ = c.BodyParser(&body)

	targetKey := body.ProfileKey
	if targetKey == "" && body.ProfileID > 0 {
		svc := services.GetBrowserProfileService()
		if profiles, err := svc.ListProfiles(); err == nil {
			for _, p := range profiles {
				if p.ID == body.ProfileID {
					targetKey = p.ProfileKey
					break
				}
			}
		}
	}
	if targetKey == "" {
		targetKey = "Profile 14"
	}
	if body.GroupName == "" {
		body.GroupName = "Enhance IMG"
	}

	reuseSession := true
	if body.ReuseSessionTabs != nil {
		reuseSession = *body.ReuseSessionTabs
	}

	workerCount := body.WorkerCount
	if workerCount <= 0 {
		workerCount = 4
	}

	svc := services.GetBrowserProfileService()
	res, err := svc.FocusTabGroupViaCompanion(targetKey, body.GroupName, body.TabID, body.URL, body.GroupTabUrls, body.TabMode, workerCount, reuseSession, body.Force)
	if err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": err.Error(),
		})
	}

	return c.JSON(fiber.Map{
		"status":    "success",
		"message":   fmt.Sprintf("Profile %s and Tab Group %s focused", targetKey, body.GroupName),
		"companion": res,
	})
}

// GetBrowserTabGroups handles GET /api/browser/profiles/:id/groups
func GetBrowserTabGroups(c *fiber.Ctx) error {
	if isBrowserSyncDisabled() {
		return c.JSON(fiber.Map{
			"status":                "success",
			"groups":                []interface{}{},
			"browser_sync_disabled": true,
		})
	}
	idStr := c.Params("id")
	id, err := strconv.ParseUint(idStr, 10, 32)
	if err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status":  "error",
			"message": "Invalid profile ID",
		})
	}

	svc := services.GetBrowserProfileService()
	groups, err := svc.GetGroupsForProfile(uint(id))
	if err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": fmt.Sprintf("Failed to get tab groups: %v", err),
		})
	}

	return c.JSON(fiber.Map{
		"status": "success",
		"groups": groups,
	})
}

// ListProcessingLanes handles GET /api/browser/lanes
func ListProcessingLanes(c *fiber.Ctx) error {
	svc := services.GetBrowserProfileService()
	lanes, err := svc.ListLanes()
	if err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": fmt.Sprintf("Failed to list processing lanes: %v", err),
		})
	}
	return c.JSON(fiber.Map{
		"status": "success",
		"lanes":  lanes,
	})
}

// UpdateProcessingLane handles POST /api/browser/lanes
func UpdateProcessingLane(c *fiber.Ctx) error {
	var lane models.ProcessingLane
	if err := c.BodyParser(&lane); err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status":  "error",
			"message": "Invalid lane payload",
		})
	}

	svc := services.GetBrowserProfileService()
	if err := svc.UpdateLane(&lane); err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": fmt.Sprintf("Failed to update lane: %v", err),
		})
	}

	return c.JSON(fiber.Map{
		"status": "success",
		"lane":   lane,
	})
}

// GetImageJobsQueue handles GET /api/browser/queue
func GetImageJobsQueue(c *fiber.Ctx) error {
	propertyID := c.Query("property_id")
	svc := services.GetSmartImageQueueService()
	jobs, err := svc.GetQueue(propertyID)
	if err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": fmt.Sprintf("Failed to load queue: %v", err),
		})
	}

	return c.JSON(fiber.Map{
		"status": "success",
		"jobs":   jobs,
		"count":  len(jobs),
	})
}

// CreateBatchImageJobs handles POST /api/browser/queue/batch
func CreateBatchImageJobs(c *fiber.Ctx) error {
	var req services.BatchCreateJobRequest
	if err := c.BodyParser(&req); err != nil || len(req.Images) == 0 {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status":  "error",
			"message": "images array is required to create processing queue",
		})
	}

	svc := services.GetSmartImageQueueService()
	jobs, err := svc.CreateBatchJobs(req)
	if err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": fmt.Sprintf("Failed to create batch jobs: %v", err),
		})
	}

	return c.JSON(fiber.Map{
		"status":      "success",
		"jobs":        jobs,
		"total_count": len(jobs),
		"property_id": req.PropertyID,
	})
}

// StartImageQueue handles POST /api/browser/queue/start
func StartImageQueue(c *fiber.Ctx) error {
	var body struct {
		PropertyID string `json:"property_id"`
	}
	_ = c.BodyParser(&body)

	svc := services.GetSmartImageQueueService()
	activeJob, err := svc.StartQueue(body.PropertyID)
	if err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status":  "error",
			"message": fmt.Sprintf("Failed to start queue: %v", err),
		})
	}

	return c.JSON(fiber.Map{
		"status":     "success",
		"active_job": activeJob,
	})
}

// GetImageJobDetails handles GET /api/browser/queue/:id
func GetImageJobDetails(c *fiber.Ctx) error {
	jobID := c.Params("id")
	svc := services.GetSmartImageQueueService()

	// If queried by property ID (PROP-...) instead of a specific job ID, return the queue for this property
	if strings.HasPrefix(jobID, "PROP-") {
		jobs, err := svc.GetQueue(jobID)
		if err == nil {
			return c.JSON(fiber.Map{
				"status": "success",
				"jobs":   jobs,
				"queue":  jobs,
				"count":  len(jobs),
			})
		}
	}

	job, events, err := svc.GetJob(jobID)
	if err != nil {
		return c.Status(http.StatusNotFound).JSON(fiber.Map{
			"status":  "error",
			"message": "Job not found",
		})
	}

	return c.JSON(fiber.Map{
		"status": "success",
		"job":    job,
		"events": events,
	})
}

// PauseImageJob handles POST /api/browser/queue/:id/pause
func PauseImageJob(c *fiber.Ctx) error {
	jobID := c.Params("id")
	svc := services.GetSmartImageQueueService()
	if err := svc.PauseJob(jobID); err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": err.Error(),
		})
	}
	return c.JSON(fiber.Map{"status": "success", "message": "Job paused"})
}

// ResumeImageJob handles POST /api/browser/queue/:id/resume
func ResumeImageJob(c *fiber.Ctx) error {
	jobID := c.Params("id")
	svc := services.GetSmartImageQueueService()
	if err := svc.ResumeJob(jobID); err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": err.Error(),
		})
	}
	return c.JSON(fiber.Map{"status": "success", "message": "Job resumed"})
}

// RetryImageJob handles POST /api/browser/queue/:id/retry
func RetryImageJob(c *fiber.Ctx) error {
	jobID := c.Params("id")
	svc := services.GetSmartImageQueueService()
	if err := svc.RetryJob(jobID); err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": err.Error(),
		})
	}
	return c.JSON(fiber.Map{"status": "success", "message": "Job retry queued"})
}

// SkipImageJob handles POST /api/browser/queue/:id/skip
func SkipImageJob(c *fiber.Ctx) error {
	jobID := c.Params("id")
	svc := services.GetSmartImageQueueService()
	if err := svc.SkipJob(jobID); err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": err.Error(),
		})
	}
	return c.JSON(fiber.Map{"status": "success", "message": "Job skipped"})
}

// CancelImageJob handles POST /api/browser/queue/:id/cancel
func CancelImageJob(c *fiber.Ctx) error {
	jobID := c.Params("id")
	svc := services.GetSmartImageQueueService()
	if err := svc.CancelJob(jobID); err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": err.Error(),
		})
	}
	return c.JSON(fiber.Map{"status": "success", "message": "Job cancelled"})
}

// ProcessLocalImageJob handles POST /api/browser/queue/:id/process-local
func ProcessLocalImageJob(c *fiber.Ctx) error {
	jobID := c.Params("id")
	svc := services.GetSmartImageQueueService()
	if err := svc.ExecuteLocalJob(jobID); err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": err.Error(),
		})
	}
	return c.JSON(fiber.Map{
		"status":  "success",
		"message": "Local image enhancement completed",
	})
}

// CompleteImageJobWithFile handles POST /api/browser/queue/:id/complete
func CompleteImageJobWithFile(c *fiber.Ctx) error {
	jobID := c.Params("id")
	var body struct {
		FilePath string `json:"file_path"`
		FileURL  string `json:"file_url"`
		Checksum string `json:"checksum"`
		Width    int    `json:"width"`
		Height   int    `json:"height"`
	}
	if err := c.BodyParser(&body); err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status":  "error",
			"message": "file_url and checksum are required",
		})
	}

	svc := services.GetSmartImageQueueService()
	if err := svc.CompleteJobWithFile(jobID, body.FilePath, body.FileURL, body.Checksum, body.Width, body.Height); err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": err.Error(),
		})
	}

	return c.JSON(fiber.Map{
		"status":  "success",
		"message": "Job marked as completed with validated output",
	})
}

// PreviewResolvedPrompt handles POST /api/browser/prompt-preview
func PreviewResolvedPrompt(c *fiber.Ctx) error {
	var body struct {
		TemplateText     string                 `json:"template_text"`
		PropertyName     string                 `json:"property_name"`
		PropertyMetadata map[string]interface{} `json:"property_metadata"`
		ImagePosition    int                    `json:"image_position"`
		TotalImages      int                    `json:"total_images"`
		OutputWidth      int                    `json:"output_width"`
		OutputHeight     int                    `json:"output_height"`
	}
	if err := c.BodyParser(&body); err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status":  "error",
			"message": "Invalid preview payload",
		})
	}

	if body.ImagePosition <= 0 {
		body.ImagePosition = 1
	}
	if body.TotalImages <= 0 {
		body.TotalImages = 6
	}
	if body.OutputWidth <= 0 {
		body.OutputWidth = 1080
	}
	if body.OutputHeight <= 0 {
		body.OutputHeight = 1350
	}

	svc := services.GetSmartImageQueueService()
	preview := svc.ResolvePromptText(body.TemplateText, body.PropertyName, body.PropertyMetadata, body.ImagePosition, body.TotalImages, body.OutputWidth, body.OutputHeight)

	return c.JSON(fiber.Map{
		"status":          "success",
		"resolved_prompt": preview,
	})
}

// GetDownloadWatcherStatus handles GET /api/browser/download-watcher/status
func GetDownloadWatcherStatus(c *fiber.Ctx) error {
	mgr := services.GetSmartDownloadManager()
	status := mgr.GetStatus()
	return c.JSON(fiber.Map{
		"status": "success",
		"data":   status,
	})
}

// UpdateDownloadWatcherSettings handles POST /api/browser/download-watcher/settings
func UpdateDownloadWatcherSettings(c *fiber.Ctx) error {
	var body struct {
		WatchDirectory   string `json:"watch_directory"`
		AutoAdvanceQueue bool   `json:"auto_advance_queue"`
	}
	if err := c.BodyParser(&body); err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status":  "error",
			"message": "Invalid settings payload",
		})
	}

	mgr := services.GetSmartDownloadManager()
	if err := mgr.UpdateSettings(body.WatchDirectory, body.AutoAdvanceQueue); err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": err.Error(),
		})
	}

	return c.JSON(fiber.Map{
		"status":  "success",
		"message": "Download watcher settings updated",
	})
}

// CompanionSync handles POST /api/browser/companion/sync
func CompanionSync(c *fiber.Ctx) error {
	var body struct {
		ProfileKey     string `json:"profile_key"`
		TabGroup       string `json:"tab_group"`
		ActiveTab      string `json:"active_tab"`
		DownloadedFile string `json:"downloaded_file"`
	}
	_ = c.BodyParser(&body)

	return c.JSON(fiber.Map{
		"status":    "success",
		"message":   "Companion state synchronized",
		"synced_at": c.Context().Time(),
	})
}

// StartAutomation handles POST /api/browser/automation/start
// Accepts: property_id, profile_key, tab_ids ([]int — Chrome tab IDs from the extension)
func StartAutomation(c *fiber.Ctx) error {
	var body struct {
		PropertyID       string                     `json:"property_id"`
		ProfileKey       string                     `json:"profile_key"`
		GroupName        string                     `json:"group_name"`
		TabIDs           []int                      `json:"tab_ids"`
		TabMode          string                     `json:"tab_mode"`
		WorkerCount      int                        `json:"worker_count"`
		ReuseSessionTabs *bool                      `json:"reuse_session_tabs"`
		Jobs             []models.ImageProcessingJob `json:"jobs"`
	}
	if err := c.BodyParser(&body); err != nil || body.PropertyID == "" {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status":  "error",
			"message": "property_id is required",
		})
	}

	// Load all jobs for this property if not explicitly passed
	jobs := body.Jobs
	if len(jobs) == 0 {
		queueSvc := services.GetSmartImageQueueService()
		var err error
		jobs, err = queueSvc.GetQueue(body.PropertyID)
		if err != nil {
			return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
				"status":  "error",
				"message": fmt.Sprintf("Failed to load queue: %v", err),
			})
		}
	}

	// Strictly deduplicate jobs by OriginalPosition to ensure exactly 1 job per photo
	posMap := make(map[int]models.ImageProcessingJob)
	var orderedPositions []int
	for _, j := range jobs {
		// Accept Pending, Ready, Processing, or re-runnable Cancelled/Failed states
		s := string(j.Status)
		if s == string(models.ImgJobStatusPending) || s == string(models.ImgJobStatusReadyForUser) ||
			s == string(models.ImgJobStatusCancelled) || s == string(models.ImgJobStatusFailed) ||
			s == string(models.ImgJobStatusProcessingLocal) || s == string(models.ImgJobStatusProcessingAPI) {
			pos := j.OriginalPosition
			if _, exists := posMap[pos]; !exists {
				orderedPositions = append(orderedPositions, pos)
			}
			posMap[pos] = j
		}
	}
	sort.Ints(orderedPositions)

	pendingJobs := make([]models.ImageProcessingJob, 0, len(orderedPositions))
	for _, pos := range orderedPositions {
		pendingJobs = append(pendingJobs, posMap[pos])
	}

	if len(pendingJobs) == 0 {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status":  "error",
			"message": "No pending or ready jobs found for this property",
		})
	}

	// Call the companion service which queues a START_AUTOMATION command for the extension
	browserSvc := services.GetBrowserProfileService()
	result, err := browserSvc.StartAutomationViaCompanion(body.ProfileKey, body.PropertyID, body.GroupName, body.TabIDs, pendingJobs, body.TabMode, body.WorkerCount, body.ReuseSessionTabs)
	if err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": fmt.Sprintf("Failed to start automation: %v", err),
		})
	}

	return c.JSON(fiber.Map{
		"status":      "success",
		"message":     fmt.Sprintf("Automation started: %d jobs queued", len(pendingJobs)),
		"job_count":   len(pendingJobs),
		"property_id": body.PropertyID,
		"companion":   result,
	})
}

// StopAutomation handles POST /api/browser/automation/stop
func StopAutomation(c *fiber.Ctx) error {
	var body struct {
		PropertyID string `json:"property_id"`
	}
	_ = c.BodyParser(&body)

	// 1. Cancel active/pending image queue jobs so no leftover jobs keep dispatching
	cancelledCount := services.GetSmartImageQueueService().CancelAllActiveJobs(body.PropertyID)

	// 2. Stop companion automation & two-stage staging
	browserSvc := services.GetBrowserProfileService()
	_ = browserSvc.StopAutomationViaCompanion()

	// 3. Also stop any active OpenClaw browser link extraction
	go func() {
		workerURL := fmt.Sprintf("%s/stop-extract", utils.GetBrowserWorkerURL())
		req, err := http.NewRequest("POST", workerURL, nil)
		if err == nil {
			resp, err := http.DefaultClient.Do(req)
			if err == nil && resp != nil {
				_ = resp.Body.Close()
			}
		}
	}()

	return c.JSON(fiber.Map{
		"status":         "success",
		"message":        "Stop automation command sent",
		"jobs_cancelled": cancelledCount,
	})
}

// GetAutomationStatus handles GET /api/browser/automation/status
func GetAutomationStatus(c *fiber.Ctx) error {
	browserSvc := services.GetBrowserProfileService()
	status, err := browserSvc.GetAutomationStatus()
	if err != nil {
		return c.JSON(fiber.Map{
			"status":     "unavailable",
			"automation": nil,
		})
	}

	autoMap := status
	if inner, ok := status["automation"].(map[string]interface{}); ok {
		autoMap = inner
	}

	return c.JSON(fiber.Map{
		"status":     "success",
		"automation": autoMap,
	})
}

// GetEnhancedImages handles GET /api/browser/enhanced-images
func GetEnhancedImages(c *fiber.Ctx) error {
	browserSvc := services.GetBrowserProfileService()
	result, err := browserSvc.GetEnhancedImages()
	if err != nil {
		return c.JSON(fiber.Map{
			"status": "success",
			"count":  0,
			"images": []interface{}{},
		})
	}
	return c.JSON(result)
}

// CompleteJobFromTab handles POST /api/browser/jobs/:jobId/complete-from-tab
// Called by the Chrome extension content script when a tab finishes generating.
func CompleteJobFromTab(c *fiber.Ctx) error {
	jobID := c.Params("jobId")
	var body struct {
		ResultURL     string `json:"result_url"`
		CompletedVia  string `json:"completed_via"`
	}
	_ = c.BodyParser(&body)

	svc := services.GetSmartImageQueueService()
	if err := svc.CompleteJobWithFile(jobID, body.ResultURL, body.ResultURL, "", 0, 0); err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": fmt.Sprintf("Failed to complete job %s: %v", jobID, err),
		})
	}

	// Advance queue to next job
	if job, _, err := svc.GetJob(jobID); err == nil && job != nil {
		_, _ = svc.AdvanceToNextJob(job.PropertyID)
	}

	return c.JSON(fiber.Map{
		"status":  "success",
		"job_id":  jobID,
		"message": "Job marked complete from tab automation",
	})
}

// FailJobFromTab handles POST /api/browser/jobs/:jobId/fail
// Called by the Chrome extension when a tab encounters an unrecoverable error.
func FailJobFromTab(c *fiber.Ctx) error {
	jobID := c.Params("jobId")
	var body struct {
		Reason string `json:"reason"`
	}
	_ = c.BodyParser(&body)
	if body.Reason == "" {
		body.Reason = "Failed during browser tab processing"
	}

	svc := services.GetSmartImageQueueService()
	svc.FailJob(jobID, body.Reason)

	return c.JSON(fiber.Map{
		"status":  "success",
		"job_id":  jobID,
		"message": "Job marked failed from tab automation",
	})
}

const (
	settingDefaultBrowserProfileKey  = "DEFAULT_BROWSER_PROFILE_KEY"
	settingDefaultBrowserProfileName = "DEFAULT_BROWSER_PROFILE_NAME"
)

// GetBrowserSyncConfig handles GET /api/browser/sync-config
// Returns the global default browser profile preference and synced session summaries.
func GetBrowserSyncConfig(c *fiber.Ctx) error {
	if isBrowserSyncDisabled() {
		return c.JSON(fiber.Map{
			"status":                "success",
			"default_profile_key":   "",
			"default_profile_name":  "",
			"active_fb_profile_key": "",
			"synced_profiles":       []interface{}{},
			"browser_sync_disabled": true,
		})
	}
	defaultKey := strings.TrimSpace(services.GetSystemSetting(settingDefaultBrowserProfileKey))
	defaultName := strings.TrimSpace(services.GetSystemSetting(settingDefaultBrowserProfileName))

	syncedFBSessionsMu.Lock()
	store := loadSyncedFBSessionsLocked()
	syncedSummary := summarizeSyncedFBSessions(store)
	activeFBKey := strings.TrimSpace(store.ActiveProfileKey)
	syncedFBSessionsMu.Unlock()

	if defaultKey == "" && activeFBKey != "" {
		defaultKey = activeFBKey
	}

	return c.JSON(fiber.Map{
		"status":                "success",
		"default_profile_key":   defaultKey,
		"default_profile_name":  defaultName,
		"active_fb_profile_key": activeFBKey,
		"synced_profiles":       syncedSummary,
	})
}

// UpdateBrowserSyncConfig handles PUT /api/browser/sync-config
// Persists the global default synced browser profile selected in Settings.
func UpdateBrowserSyncConfig(c *fiber.Ctx) error {
	if isBrowserSyncDisabled() {
		return c.Status(http.StatusOK).JSON(fiber.Map{
			"status":                "error",
			"browser_sync_disabled": true,
			"message":               "Browser sync is disabled on VPS.",
		})
	}
	var body struct {
		DefaultProfileKey  string `json:"default_profile_key"`
		DefaultProfileName string `json:"default_profile_name"`
	}
	if err := c.BodyParser(&body); err != nil {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status":  "error",
			"message": "Invalid request body",
		})
	}

	profileKey := strings.TrimSpace(body.DefaultProfileKey)
	profileName := strings.TrimSpace(body.DefaultProfileName)
	if profileKey == "" {
		return c.Status(http.StatusBadRequest).JSON(fiber.Map{
			"status":  "error",
			"message": "default_profile_key is required",
		})
	}
	if profileName == "" {
		profileName = profileKey
	}

	if err := services.SetSystemSetting(settingDefaultBrowserProfileKey, profileKey); err != nil {
		return c.Status(http.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": fmt.Sprintf("Failed to save default_profile_key: %v", err),
		})
	}
	_ = services.SetSystemSetting(settingDefaultBrowserProfileName, profileName)

	return c.JSON(fiber.Map{
		"status":               "success",
		"default_profile_key":  profileKey,
		"default_profile_name": profileName,
	})
}
