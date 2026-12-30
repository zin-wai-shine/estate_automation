package handlers

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/zinwaishine/estate-automate/backend/internal/models"
	"github.com/zinwaishine/estate-automate/backend/internal/services"
	"github.com/zinwaishine/estate-automate/backend/internal/utils"
)

type MobileStepState struct {
	Key        string `json:"key"`
	Label      string `json:"label"`
	Status     string `json:"status"` // pending, running, done, failed, skipped, needs_login
	Message    string `json:"message,omitempty"`
	Screenshot string `json:"screenshot,omitempty"`
	UpdatedAt  string `json:"updatedAt"`
}

type MobileGeneratedImage struct {
	BoxID   string `json:"boxId"`
	Title   string `json:"title"`
	Kind    string `json:"kind"` // enhance, hero
	URL     string `json:"url"`
}

type MobilePublishResult struct {
	BoxID      string `json:"boxId"`
	Title      string `json:"title"`
	ProfileKey string `json:"profileKey"`
	Mode       string `json:"mode"`
	Published  bool   `json:"published"`
	Success    bool   `json:"success"`
	ErrorCode  string `json:"errorCode,omitempty"`
	Error      string `json:"error,omitempty"`
	Screenshot string `json:"screenshot,omitempty"`
	UpdatedAt  string `json:"updatedAt"`
}

type MobileWorkflowRun struct {
	ID              string                  `json:"id"`
	WorkflowID      string                  `json:"workflowId"`
	WorkflowName    string                  `json:"workflowName"`
	SourceURL       string                  `json:"sourceUrl"`
	ListingCode     string                  `json:"listingCode"`
	Status          string                  `json:"status"` // queued, running, ready, needs_login, failed
	Error           string                  `json:"error,omitempty"`
	ErrorCode       string                  `json:"errorCode,omitempty"`
	ScreenshotURL   string                  `json:"screenshotUrl,omitempty"`
	RawContent      string                  `json:"rawContent"`
	SourceImages    []string                `json:"sourceImages"`
	EnhancedImages  []string                `json:"enhancedImages"`
	GeneratedImages []MobileGeneratedImage  `json:"generatedImages"`
	OutputsByBox    map[string]string       `json:"outputsByBox"`
	OutputTitles    map[string]string       `json:"outputTitles"`
	Steps           []MobileStepState       `json:"steps"`
	PublishResults  []MobilePublishResult   `json:"publishResults"`
	CreatedAt       string                  `json:"createdAt"`
	UpdatedAt       string                  `json:"updatedAt"`
}

var (
	mobileRunsMu   sync.Mutex
	mobileRunsList []*MobileWorkflowRun
	mobileRunsInit bool
)

func getMobileRunsFilePath() string {
	dataDir := os.Getenv("DATA_DIR")
	if dataDir == "" {
		dataDir = "data"
	}
	_ = os.MkdirAll(dataDir, 0755)
	return filepath.Join(dataDir, "mobile_runs.json")
}

func loadMobileRunsLocked() {
	if mobileRunsInit {
		return
	}
	mobileRunsInit = true
	data, err := os.ReadFile(getMobileRunsFilePath())
	if err == nil {
		var loaded []*MobileWorkflowRun
		if json.Unmarshal(data, &loaded) == nil {
			mobileRunsList = loaded
		}
	}
}

func saveMobileRunsLocked() {
	if len(mobileRunsList) > 50 {
		mobileRunsList = mobileRunsList[:50]
	}
	if data, err := json.MarshalIndent(mobileRunsList, "", "  "); err == nil {
		_ = os.WriteFile(getMobileRunsFilePath(), data, 0644)
	}
}

func getMobileRunByID(id string) *MobileWorkflowRun {
	mobileRunsMu.Lock()
	defer mobileRunsMu.Unlock()
	loadMobileRunsLocked()
	for _, r := range mobileRunsList {
		if r.ID == id {
			return r
		}
	}
	return nil
}

func updateMobileRun(id string, fn func(r *MobileWorkflowRun)) {
	mobileRunsMu.Lock()
	defer mobileRunsMu.Unlock()
	loadMobileRunsLocked()
	for _, r := range mobileRunsList {
		if r.ID == id {
			fn(r)
			r.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
			saveMobileRunsLocked()
			return
		}
	}
}

func setMobileStep(r *MobileWorkflowRun, key, label, status, msg, screenshot string) {
	now := time.Now().UTC().Format(time.RFC3339)
	for i := range r.Steps {
		if r.Steps[i].Key == key {
			r.Steps[i].Status = status
			if label != "" {
				r.Steps[i].Label = label
			}
			r.Steps[i].Message = msg
			if screenshot != "" {
				r.Steps[i].Screenshot = screenshot
			}
			r.Steps[i].UpdatedAt = now
			return
		}
	}
	r.Steps = append(r.Steps, MobileStepState{
		Key:        key,
		Label:      label,
		Status:     status,
		Message:    msg,
		Screenshot: screenshot,
		UpdatedAt:  now,
	})
}

func readWorkflowFormatsRaw() ([]map[string]interface{}, error) {
	raw, err := os.ReadFile(getWorkflowConfigFilePath())
	if err != nil {
		return nil, err
	}
	var cfg map[string]interface{}
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return nil, err
	}
	listRaw, ok := cfg["workflow_formats"].([]interface{})
	if !ok {
		return nil, nil
	}
	out := make([]map[string]interface{}, 0, len(listRaw))
	for _, item := range listRaw {
		if m, ok := item.(map[string]interface{}); ok {
			out = append(out, m)
		}
	}
	return out, nil
}

func readPromptTemplatesMap() map[string]string {
	out := map[string]string{}
	data, err := os.ReadFile(getPromptTemplatesFilePath())
	if err != nil {
		return out
	}
	var items []PromptTemplateItem
	if json.Unmarshal(data, &items) != nil {
		return out
	}
	for _, item := range items {
		idStr := fmt.Sprintf("%v", item.ID)
		if idStr != "" && item.TemplateText != "" {
			out[idStr] = item.TemplateText
		}
	}
	return out
}

func strField(m map[string]interface{}, keys ...string) string {
	for _, k := range keys {
		if v, ok := m[k]; ok && v != nil {
			s := strings.TrimSpace(fmt.Sprintf("%v", v))
			if s != "" && s != "<nil>" {
				return s
			}
		}
	}
	return ""
}

func boolField(m map[string]interface{}, key string, def bool) bool {
	if v, ok := m[key]; ok {
		if b, ok := v.(bool); ok {
			return b
		}
	}
	return def
}

func strSliceField(m map[string]interface{}, key string) []string {
	v, ok := m[key]
	if !ok || v == nil {
		return nil
	}
	arr, ok := v.([]interface{})
	if !ok {
		return nil
	}
	out := make([]string, 0, len(arr))
	for _, it := range arr {
		if s, ok := it.(string); ok && strings.TrimSpace(s) != "" {
			out = append(out, strings.TrimSpace(s))
		}
	}
	return out
}

// GetMobileWorkflows returns lightweight workflow presets and nodes for the /mobile UI.
func GetMobileWorkflows(c *fiber.Ctx) error {
	formats, err := readWorkflowFormatsRaw()
	if err != nil {
		return c.JSON(fiber.Map{
			"success":   true,
			"workflows": []interface{}{},
		})
	}

	summaries := make([]fiber.Map, 0, len(formats))
	for _, wf := range formats {
		cfg, _ := wf["config"].(map[string]interface{})
		aiBoxesRaw, _ := cfg["aiBoxes"].([]interface{})

		textBoxes := make([]fiber.Map, 0)
		browserBoxes := make([]fiber.Map, 0)
		publishBoxes := make([]fiber.Map, 0)
		profiles := make([]fiber.Map, 0)

		for _, bRaw := range aiBoxesRaw {
			b, ok := bRaw.(map[string]interface{})
			if !ok || !boolField(b, "enabled", true) {
				continue
			}
			id := strField(b, "id")
			model := strField(b, "model")
			processType := strField(b, "processType")
			title := strField(b, "title", "templateText", "id")

			switch {
			case model == "insite-tab-group" || processType == "insite_tab_group":
				refImg := strField(b, "referenceImage", "referenceImageData")
				tabUrls := strSliceField(b, "browserGroupTabUrls")
				browserBoxes = append(browserBoxes, fiber.Map{
					"id":                id,
					"title":             title,
					"tabGroupMode":      strField(b, "tabGroupMode"),
					"processKind":       strField(b, "processKind"),
					"profileKey":        strField(b, "browserProfileKey"),
					"profileName":       strField(b, "browserProfileName"),
					"tabUrls":           tabUrls,
					"hasReferenceImage": refImg != "",
				})
			case model == "extension-autofill" || model == "fb-marketplace" || processType == "fb_marketplace":
				mode := "group"
				profileKey := strField(b, "extensionInternalProfileKey", "extensionProfileKey")
				profileName := strField(b, "extensionInternalProfileName")
				targetURL := strField(b, "extensionInternalUrl")
				if model == "fb-marketplace" || processType == "fb_marketplace" {
					mode = "marketplace"
					profileKey = strField(b, "marketplaceProfileKey")
					profileName = strField(b, "marketplaceProfileName", "marketplaceFbAccountName")
					targetURL = strField(b, "marketplaceUrl")
					if targetURL == "" {
						targetURL = "https://www.facebook.com/marketplace/create/rental"
					}
				}
				publishBoxes = append(publishBoxes, fiber.Map{
					"id":                  id,
					"title":               title,
					"mode":                mode,
					"platform":            strField(b, "extensionPlatform"),
					"profileKey":          profileKey,
					"profileName":         profileName,
					"targetUrl":           targetURL,
					"descriptionSourceId": strField(b, "extensionDescriptionSourceId", "marketplaceFieldDataSourceId"),
					"imageSourceIds":      strSliceField(b, "extensionImageSourceIds"),
				})
			case model == "insite-profile" || processType == "insite_profile":
				profiles = append(profiles, fiber.Map{
					"id":          id,
					"title":       title,
					"profileKey":  strField(b, "browserProfileKey"),
					"profileName": strField(b, "browserProfileName", "title"),
				})
			case processType == "text_format":
				textBoxes = append(textBoxes, fiber.Map{
					"id":         id,
					"title":      title,
					"model":      model,
					"provider":   strField(b, "provider"),
					"templateId": strField(b, "templateId"),
				})
			}
		}

		summaries = append(summaries, fiber.Map{
			"id":           strField(wf, "id"),
			"name":         strField(wf, "name"),
			"isDefault":    boolField(wf, "isDefault", false),
			"isPinned":     boolField(wf, "isPinned", false),
			"textBoxes":    textBoxes,
			"browserBoxes": browserBoxes,
			"publishBoxes": publishBoxes,
			"profiles":     profiles,
		})
	}

	return c.JSON(fiber.Map{
		"success":   true,
		"workflows": summaries,
	})
}

func ListMobileRuns(c *fiber.Ctx) error {
	mobileRunsMu.Lock()
	defer mobileRunsMu.Unlock()
	loadMobileRunsLocked()
	return c.JSON(fiber.Map{
		"success": true,
		"runs":    mobileRunsList,
	})
}

func GetMobileRun(c *fiber.Ctx) error {
	id := strings.TrimSpace(c.Params("id"))
	run := getMobileRunByID(id)
	if run == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   "Workflow run not found",
		})
	}
	return c.JSON(fiber.Map{
		"success": true,
		"run":     run,
	})
}

type StartMobileRunRequest struct {
	WorkflowID          string   `json:"workflowId"`
	SourceURL           string   `json:"sourceUrl"`
	RawContent          string   `json:"rawContent"`
	Images              []string `json:"images"`
	ListingCode         string   `json:"listingCode"`
	SelectedTextBoxIDs  []string `json:"selectedTextBoxIds"`
	SelectedBrowserIDs  []string `json:"selectedBrowserIds"`
	RunAiCopy           *bool    `json:"runAiCopy"`
	RunBrowserImages    *bool    `json:"runBrowserImages"`
	FallbackProvider    string   `json:"fallbackProvider"`
	FallbackModel       string   `json:"fallbackModel"`
	FallbackAPIKey      string   `json:"fallbackApiKey"`
	FallbackBaseURL     string   `json:"fallbackBaseUrl"`
}

func StartMobileWorkflowRun(c *fiber.Ctx) error {
	var req StartMobileRunRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   "Invalid request payload",
		})
	}
	if strings.TrimSpace(req.SourceURL) == "" && strings.TrimSpace(req.RawContent) == "" {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   "Please provide a post URL or listing text",
		})
	}

	formats, _ := readWorkflowFormatsRaw()
	var selectedWF map[string]interface{}
	for _, wf := range formats {
		if strField(wf, "id") == strings.TrimSpace(req.WorkflowID) {
			selectedWF = wf
			break
		}
	}
	if selectedWF == nil {
		for _, wf := range formats {
			if boolField(wf, "isDefault", false) || strings.Contains(strings.ToLower(strField(wf, "name")), "insite general post") {
				selectedWF = wf
				break
			}
		}
	}
	if selectedWF == nil && len(formats) > 0 {
		selectedWF = formats[0]
	}
	if selectedWF == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{
			"success": false,
			"error":   "No saved workflow configuration found",
		})
	}

	wfID := strField(selectedWF, "id")
	wfName := strField(selectedWF, "name")
	listingCode := strings.TrimSpace(req.ListingCode)
	if listingCode == "" {
		listingCode = fmt.Sprintf("BH-%s", time.Now().Format("060102-150405"))
	}

	runID := fmt.Sprintf("mrun_%d", time.Now().UnixMilli())
	now := time.Now().UTC().Format(time.RFC3339)
	run := &MobileWorkflowRun{
		ID:              runID,
		WorkflowID:      wfID,
		WorkflowName:    wfName,
		SourceURL:       strings.TrimSpace(req.SourceURL),
		ListingCode:     listingCode,
		Status:          "running",
		RawContent:      strings.TrimSpace(req.RawContent),
		SourceImages:    req.Images,
		EnhancedImages:  []string{},
		GeneratedImages: []MobileGeneratedImage{},
		OutputsByBox:    map[string]string{},
		OutputTitles:    map[string]string{},
		Steps: []MobileStepState{
			{Key: "extract", Label: "Extract Source Post", Status: "pending", UpdatedAt: now},
			{Key: "ai_copy", Label: "Generate AI Copy & Prompts", Status: "pending", UpdatedAt: now},
			{Key: "browser_images", Label: "Generate Images in Server Browser", Status: "pending", UpdatedAt: now},
		},
		PublishResults: []MobilePublishResult{},
		CreatedAt:      now,
		UpdatedAt:      now,
	}

	mobileRunsMu.Lock()
	loadMobileRunsLocked()
	mobileRunsList = append([]*MobileWorkflowRun{run}, mobileRunsList...)
	saveMobileRunsLocked()
	mobileRunsMu.Unlock()

	go executeMobileWorkflowRun(runID, selectedWF, req)

	return c.JSON(fiber.Map{
		"success": true,
		"run":     run,
	})
}

func generateCopyWithServerKeys(prompt, rawContent, listingCode, provider, model, apiKey, baseURL string) (string, error) {
	if strings.TrimSpace(rawContent) == "" {
		rawContent = "Bangkok luxury condo listing"
	}
	if listingCode != "" {
		prompt = prompt + fmt.Sprintf("\n\n[Property Code: %s]", listingCode)
	}

	// Prefer Runware / OpenAI / LaoZhang / Gemini keys available in server env when client custom_openai key isn't present
	p := strings.ToLower(strings.TrimSpace(provider))
	if p == "custom_openai" && strings.TrimSpace(apiKey) == "" && strings.TrimSpace(baseURL) == "" {
		if os.Getenv("RUNWARE_API_KEY") != "" {
			p = "runware_ai"
			if model == "" || strings.Contains(model, "claude") {
				model = "openai-gpt-4o-mini"
			}
		} else if os.Getenv("OPENAI_API_KEY") != "" {
			p = "openai"
			model = os.Getenv("OPENAI_MODEL")
		} else if os.Getenv("LAOZHANG_API_KEY") != "" {
			p = "laozhang_ai"
		} else if os.Getenv("GEMINI_API_KEY") != "" {
			p = "google_ai"
		}
	}

	switch p {
	case "runware_ai", "runware":
		rw := services.NewRunwareService()
		return rw.GenerateTextWithRunware(prompt, rawContent, apiKey, model)
	case "laozhang_ai", "laozhang":
		return googleAIService.GenerateContentWithLaoZhangAI(prompt, rawContent, apiKey, model)
	case "openai":
		return googleAIService.GenerateContentWithOpenAI(prompt, rawContent, apiKey, model)
	case "custom_openai":
		return googleAIService.GenerateContentWithCustomOpenAI(prompt, rawContent, apiKey, baseURL, model)
	default:
		if os.Getenv("RUNWARE_API_KEY") != "" && os.Getenv("GEMINI_API_KEY") == "" {
			rw := services.NewRunwareService()
			return rw.GenerateTextWithRunware(prompt, rawContent, apiKey, "openai-gpt-4o-mini")
		}
		return googleAIService.GenerateContent(prompt, rawContent, apiKey, model)
	}
}

func postJSONToBrowserWorker(endpoint string, payload interface{}, timeout time.Duration) (map[string]interface{}, error) {
	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	client := &http.Client{Timeout: timeout}
	workerURL := strings.TrimRight(utils.GetBrowserWorkerURL(), "/") + endpoint
	resp, err := client.Post(workerURL, "application/json", bytes.NewReader(bodyBytes))
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	respBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	var out map[string]interface{}
	if err := json.Unmarshal(respBytes, &out); err != nil {
		return nil, fmt.Errorf("invalid JSON from browser-worker (%d): %s", resp.StatusCode, string(respBytes))
	}
	return out, nil
}

func executeMobileWorkflowRun(runID string, wf map[string]interface{}, req StartMobileRunRequest) {
	runAiCopy := true
	if req.RunAiCopy != nil {
		runAiCopy = *req.RunAiCopy
	}
	runBrowserImages := true
	if req.RunBrowserImages != nil {
		runBrowserImages = *req.RunBrowserImages
	}

	rawContent := strings.TrimSpace(req.RawContent)
	sourceImages := append([]string{}, req.Images...)
	listingCode := ""
	if r := getMobileRunByID(runID); r != nil {
		listingCode = r.ListingCode
	}

	// Step 1: Extract URL if needed
	if strings.TrimSpace(req.SourceURL) != "" && (rawContent == "" || len(sourceImages) == 0) {
		updateMobileRun(runID, func(r *MobileWorkflowRun) {
			setMobileStep(r, "extract", "Extract Source Post", "running", "Fetching post text and photos via server browser...", "")
		})
		targetURL := strings.TrimSpace(req.SourceURL)
		var extracted *models.FacebookImportResult
		var extractErr string

		if tiktokExtractor.IsTikTokURL(targetURL) {
			canon, _ := tiktokExtractor.ResolveCanonicalURL(targetURL)
			if canon == "" {
				canon = targetURL
			}
			res, _, err := tiktokExtractor.ExtractPostWithJob(canon, 20, runID)
			if err != nil {
				extractErr = err.Error()
			} else {
				extracted = res
			}
		} else {
			res, _, err := openClawClient.ExtractPostWithJob(targetURL, 20, runID)
			if err != nil {
				extractErr = err.Error()
			} else {
				extracted = res
			}
		}

		if extractErr != "" || extracted == nil {
			updateMobileRun(runID, func(r *MobileWorkflowRun) {
				setMobileStep(r, "extract", "Extract Source Post", "failed", extractErr, "")
				r.Status = "failed"
				r.Error = "Extraction failed: " + extractErr
			})
			return
		}

		dlImgs, dlErr := mediaDownloader.DownloadPostImages(runID, extracted.Images)
		if dlErr == nil && len(dlImgs) > 0 {
			extracted.Images = dlImgs
		}
		if rawContent == "" {
			rawContent = strings.TrimSpace(extracted.Caption.Original)
		}
		if len(sourceImages) == 0 {
			for _, img := range extracted.Images {
				u := strings.TrimSpace(img.StoredURL)
				if u == "" {
					u = strings.TrimSpace(img.SourceURL)
				}
				if u != "" {
					sourceImages = append(sourceImages, u)
				}
			}
		}

		updateMobileRun(runID, func(r *MobileWorkflowRun) {
			r.RawContent = rawContent
			r.SourceImages = sourceImages
			setMobileStep(r, "extract", "Extract Source Post", "done", fmt.Sprintf("Extracted %d photos & %d chars", len(sourceImages), len(rawContent)), "")
		})
	} else {
		updateMobileRun(runID, func(r *MobileWorkflowRun) {
			setMobileStep(r, "extract", "Extract Source Post", "done", fmt.Sprintf("Using provided input (%d photos)", len(sourceImages)), "")
		})
	}

	cfg, _ := wf["config"].(map[string]interface{})
	aiBoxesRaw, _ := cfg["aiBoxes"].([]interface{})
	connectionsRaw, _ := cfg["connections"].([]interface{})
	templatesMap := readPromptTemplatesMap()

	nodeMap := map[string]map[string]interface{}{}
	for _, bRaw := range aiBoxesRaw {
		if b, ok := bRaw.(map[string]interface{}); ok {
			nodeMap[strField(b, "id")] = b
		}
	}

	selectedTextSet := map[string]bool{}
	for _, id := range req.SelectedTextBoxIDs {
		selectedTextSet[id] = true
	}
	selectedBrowserSet := map[string]bool{}
	for _, id := range req.SelectedBrowserIDs {
		selectedBrowserSet[id] = true
	}

	// Step 2: Run AI Text Format boxes
	outputsByBox := map[string]string{}
	outputTitles := map[string]string{}

	if runAiCopy {
		updateMobileRun(runID, func(r *MobileWorkflowRun) {
			setMobileStep(r, "ai_copy", "Generate AI Copy & Prompts", "running", "Generating property copy & Hero prompts...", "")
		})
		for _, bRaw := range aiBoxesRaw {
			b, ok := bRaw.(map[string]interface{})
			if !ok || !boolField(b, "enabled", true) {
				continue
			}
			if strField(b, "processType") != "text_format" {
				continue
			}
			id := strField(b, "id")
			if len(selectedTextSet) > 0 && !selectedTextSet[id] {
				continue
			}
			title := strField(b, "title", "id")
			tmplText := strField(b, "templateText")
			if tmplText == "" {
				if tid := strField(b, "templateId"); tid != "" {
					tmplText = templatesMap[tid]
				}
			}
			customPrompt := strField(b, "customPrompt")
			fullPrompt := tmplText
			if customPrompt != "" {
				if fullPrompt != "" {
					fullPrompt = customPrompt + "\n\n" + fullPrompt
				} else {
					fullPrompt = customPrompt
				}
			}
			if strings.TrimSpace(fullPrompt) == "" {
				continue
			}

			provider := strField(b, "provider")
			model := strField(b, "model")
			if req.FallbackProvider != "" {
				provider = req.FallbackProvider
			}
			if req.FallbackModel != "" {
				model = req.FallbackModel
			}
			txt, err := generateCopyWithServerKeys(fullPrompt, rawContent, listingCode, provider, model, req.FallbackAPIKey, req.FallbackBaseURL)
			if err != nil {
				outputsByBox[id] = "[Error] " + err.Error()
			} else {
				outputsByBox[id] = txt
			}
			outputTitles[id] = title
			updateMobileRun(runID, func(r *MobileWorkflowRun) {
				r.OutputsByBox = outputsByBox
				r.OutputTitles = outputTitles
			})
		}
		updateMobileRun(runID, func(r *MobileWorkflowRun) {
			setMobileStep(r, "ai_copy", "Generate AI Copy & Prompts", "done", fmt.Sprintf("Generated %d text outputs", len(outputsByBox)), "")
		})
	} else {
		updateMobileRun(runID, func(r *MobileWorkflowRun) {
			setMobileStep(r, "ai_copy", "Generate AI Copy & Prompts", "skipped", "Skipped", "")
		})
	}

	// Step 3: Run Browser Image nodes (Enhance IMG, Hero IMG) via browser-worker
	if runBrowserImages {
		updateMobileRun(runID, func(r *MobileWorkflowRun) {
			setMobileStep(r, "browser_images", "Generate Images in Server Browser", "running", "Running ChatGPT image workflows in server Chrome...", "")
		})

		enhancedImages := []string{}
		generatedImages := []MobileGeneratedImage{}

		// Helper: find upstream text output connected to a target node
		findConnectedPrompt := func(targetID string) string {
			var parts []string
			for _, cRaw := range connectionsRaw {
				cMap, ok := cRaw.(map[string]interface{})
				if !ok {
					continue
				}
				if strField(cMap, "toNodeId") == targetID {
					fromID := strField(cMap, "fromNodeId")
					if txt := strings.TrimSpace(outputsByBox[fromID]); txt != "" && !strings.HasPrefix(txt, "[Error]") {
						parts = append(parts, txt)
					} else if fromNode, ok := nodeMap[fromID]; ok {
						if t := strField(fromNode, "browserPromptText", "templateText", "customPrompt"); t != "" {
							parts = append(parts, t)
						}
					}
				}
			}
			return strings.Join(parts, "\n\n")
		}

		for _, bRaw := range aiBoxesRaw {
			b, ok := bRaw.(map[string]interface{})
			if !ok || !boolField(b, "enabled", true) {
				continue
			}
			if strField(b, "model") != "insite-tab-group" && strField(b, "processType") != "insite_tab_group" {
				continue
			}
			id := strField(b, "id")
			if len(selectedBrowserSet) > 0 && !selectedBrowserSet[id] {
				continue
			}

			title := strField(b, "title", "browserGroupName", "id")
			mode := strings.ToLower(strField(b, "tabGroupMode", "processKind"))
			profileKey := strField(b, "browserProfileKey")
			if profileKey == "" {
				profileKey = "Profile 15"
			}
			tabUrls := strSliceField(b, "browserGroupTabUrls")

			if mode == "enhance" || strings.Contains(strings.ToLower(title), "enhance") {
				if len(sourceImages) == 0 {
					continue
				}
				prompt := strField(b, "browserPromptText", "customPrompt")
				resp, err := postJSONToBrowserWorker("/insite/chatgpt/run-enhance", map[string]interface{}{
					"profileKey": profileKey,
					"runId":      runID,
					"tabUrls":    tabUrls,
					"images":     sourceImages,
					"prompt":     prompt,
				}, 10*time.Minute)
				if err != nil {
					updateMobileRun(runID, func(r *MobileWorkflowRun) {
						setMobileStep(r, "browser_images", "Generate Images in Server Browser", "failed", err.Error(), "")
						r.Status = "failed"
						r.Error = err.Error()
					})
					return
				}
				if ec, _ := resp["errorCode"].(string); ec == "LOGIN_REQUIRED" || ec == "CHALLENGE_REQUIRED" {
					shot, _ := resp["screenshotUrl"].(string)
					errMsg, _ := resp["error"].(string)
					updateMobileRun(runID, func(r *MobileWorkflowRun) {
						setMobileStep(r, "browser_images", "Generate Images in Server Browser", "needs_login", errMsg, shot)
						r.Status = "needs_login"
						r.ErrorCode = ec
						r.Error = errMsg
						r.ScreenshotURL = shot
					})
					return
				}
				if imgs, ok := resp["images"].([]interface{}); ok {
					for _, uRaw := range imgs {
						if u, ok := uRaw.(string); ok && u != "" {
							enhancedImages = append(enhancedImages, u)
							generatedImages = append(generatedImages, MobileGeneratedImage{
								BoxID: id,
								Title: title,
								Kind:  "enhance",
								URL:   u,
							})
						}
					}
				}
			} else {
				// Hero / custom ChatGPT image box
				prompt := findConnectedPrompt(id)
				if prompt == "" {
					prompt = strField(b, "browserPromptText", "customPrompt")
				}
				refImg := strField(b, "referenceImage", "referenceImageData")
				inputImgs := enhancedImages
				if len(inputImgs) == 0 {
					inputImgs = sourceImages
				}
				if len(inputImgs) > 6 {
					inputImgs = inputImgs[:6]
				}
				resp, err := postJSONToBrowserWorker("/insite/chatgpt/run-hero", map[string]interface{}{
					"profileKey":     profileKey,
					"runId":          runID,
					"tabUrls":        tabUrls,
					"referenceImage": refImg,
					"images":         inputImgs,
					"initialPrompt":  prompt,
					"skipTab1":       len(tabUrls) < 2,
					"prefix":         strings.ReplaceAll(strings.ToLower(title), " ", "_"),
				}, 10*time.Minute)
				if err != nil {
					updateMobileRun(runID, func(r *MobileWorkflowRun) {
						setMobileStep(r, "browser_images", "Generate Images in Server Browser", "failed", err.Error(), "")
						r.Status = "failed"
						r.Error = err.Error()
					})
					return
				}
				if ec, _ := resp["errorCode"].(string); ec == "LOGIN_REQUIRED" || ec == "CHALLENGE_REQUIRED" {
					shot, _ := resp["screenshotUrl"].(string)
					errMsg, _ := resp["error"].(string)
					updateMobileRun(runID, func(r *MobileWorkflowRun) {
						setMobileStep(r, "browser_images", "Generate Images in Server Browser", "needs_login", errMsg, shot)
						r.Status = "needs_login"
						r.ErrorCode = ec
						r.Error = errMsg
						r.ScreenshotURL = shot
					})
					return
				}
				if u, ok := resp["imageUrl"].(string); ok && u != "" {
					generatedImages = append(generatedImages, MobileGeneratedImage{
						BoxID: id,
						Title: title,
						Kind:  "hero",
						URL:   u,
					})
				}
			}

			updateMobileRun(runID, func(r *MobileWorkflowRun) {
				r.EnhancedImages = enhancedImages
				r.GeneratedImages = generatedImages
			})
		}

		updateMobileRun(runID, func(r *MobileWorkflowRun) {
			setMobileStep(r, "browser_images", "Generate Images in Server Browser", "done", fmt.Sprintf("Generated %d images", len(generatedImages)), "")
		})
	} else {
		updateMobileRun(runID, func(r *MobileWorkflowRun) {
			setMobileStep(r, "browser_images", "Generate Images in Server Browser", "skipped", "Skipped", "")
		})
	}

	updateMobileRun(runID, func(r *MobileWorkflowRun) {
		r.Status = "ready"
	})
}

func PublishFromMobileRun(c *fiber.Ctx) error {
	runID := strings.TrimSpace(c.Params("id"))
	run := getMobileRunByID(runID)
	if run == nil {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"success": false, "error": "Run not found"})
	}

	var body struct {
		BoxID       string                 `json:"boxId"`
		Title       string                 `json:"title"`
		ProfileKey  string                 `json:"profileKey"`
		TargetURL   string                 `json:"targetUrl"`
		Mode        string                 `json:"mode"` // group | marketplace
		Caption     string                 `json:"caption"`
		Images      []string               `json:"images"`
		AutoPublish bool                   `json:"autoPublish"`
		Listing     map[string]interface{} `json:"listing"`
	}
	if err := c.BodyParser(&body); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "Invalid payload"})
	}

	resp, err := postJSONToBrowserWorker("/insite/facebook/publish", map[string]interface{}{
		"profileKey":  body.ProfileKey,
		"targetUrl":   body.TargetURL,
		"runId":       runID,
		"mode":        body.Mode,
		"caption":     body.Caption,
		"images":      body.Images,
		"autoPublish": body.AutoPublish,
		"listing":     body.Listing,
	}, 3*time.Minute)

	resItem := MobilePublishResult{
		BoxID:      body.BoxID,
		Title:      body.Title,
		ProfileKey: body.ProfileKey,
		Mode:       body.Mode,
		Published:  body.AutoPublish,
		UpdatedAt:  time.Now().UTC().Format(time.RFC3339),
	}

	if err != nil {
		resItem.Success = false
		resItem.Error = err.Error()
	} else {
		resItem.Success, _ = resp["success"].(bool)
		resItem.ErrorCode, _ = resp["errorCode"].(string)
		resItem.Error, _ = resp["error"].(string)
		resItem.Screenshot, _ = resp["screenshotUrl"].(string)
	}

	updateMobileRun(runID, func(r *MobileWorkflowRun) {
		r.PublishResults = append([]MobilePublishResult{resItem}, r.PublishResults...)
	})

	return c.JSON(fiber.Map{
		"success": resItem.Success,
		"result":  resItem,
	})
}

func ListMobileBrowserProfiles(c *fiber.Ctx) error {
	if isBrowserSyncDisabled() {
		return c.JSON(fiber.Map{"success": true, "profiles": []interface{}{}, "browser_sync_disabled": true})
	}
	workerURL := strings.TrimRight(utils.GetBrowserWorkerURL(), "/") + "/insite/profiles"
	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Get(workerURL)
	if err != nil {
		return c.JSON(fiber.Map{"success": false, "error": err.Error(), "profiles": []interface{}{}})
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	c.Set("Content-Type", "application/json")
	return c.Send(raw)
}

func OpenMobileBrowserProfile(c *fiber.Ctx) error {
	if isBrowserSyncDisabled() {
		return c.JSON(fiber.Map{"success": false, "browser_sync_disabled": true, "error": "Browser sync is disabled on VPS."})
	}
	var body map[string]interface{}
	if err := c.BodyParser(&body); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "Invalid JSON"})
	}
	resp, err := postJSONToBrowserWorker("/insite/profile/open", body, 60*time.Second)
	if err != nil {
		return c.Status(fiber.StatusBadGateway).JSON(fiber.Map{"success": false, "error": err.Error()})
	}
	return c.JSON(resp)
}

func ImportMobileBrowserCookies(c *fiber.Ctx) error {
	if isBrowserSyncDisabled() {
		return c.JSON(fiber.Map{"success": false, "browser_sync_disabled": true, "error": "Browser sync is disabled on VPS."})
	}
	var body map[string]interface{}
	if err := c.BodyParser(&body); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"success": false, "error": "Invalid JSON"})
	}
	resp, err := postJSONToBrowserWorker("/insite/profile/import-cookies", body, 30*time.Second)
	if err != nil {
		return c.Status(fiber.StatusBadGateway).JSON(fiber.Map{"success": false, "error": err.Error()})
	}
	return c.JSON(resp)
}

func GetMobileBrowserProfileScreenshot(c *fiber.Ctx) error {
	if isBrowserSyncDisabled() {
		return c.Status(fiber.StatusServiceUnavailable).JSON(fiber.Map{"success": false, "browser_sync_disabled": true, "error": "Browser sync is disabled on VPS."})
	}
	profileKey := strings.TrimSpace(c.Query("profileKey", "Default"))
	workerURL := strings.TrimRight(utils.GetBrowserWorkerURL(), "/") + "/insite/profile/screenshot?profileKey=" + url.QueryEscape(profileKey)
	client := &http.Client{Timeout: 15 * time.Second}
	resp, err := client.Get(workerURL)
	if err != nil {
		return c.Status(fiber.StatusBadGateway).JSON(fiber.Map{"success": false, "error": err.Error()})
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		return c.Status(fiber.StatusBadGateway).JSON(fiber.Map{"success": false, "error": err.Error()})
	}
	c.Set("Content-Type", "image/png")
	c.Set("Cache-Control", "no-store")
	return c.Send(data)
}

// ProxyInsiteWorkerExec forwards cloudInsiteBridge /insite/* calls safely to browser-worker.
func ProxyInsiteWorkerExec(c *fiber.Ctx) error {
	if isBrowserSyncDisabled() {
		return c.JSON(fiber.Map{"ok": false, "success": false, "browser_sync_disabled": true, "error": "Browser worker is disabled on VPS."})
	}
	var body struct {
		Endpoint string                 `json:"endpoint"`
		Payload  map[string]interface{} `json:"payload"`
	}
	if err := c.BodyParser(&body); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"ok": false, "success": false, "error": "Invalid JSON"})
	}
	ep := strings.TrimSpace(body.Endpoint)
	if !strings.HasPrefix(ep, "/insite/") {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"ok": false, "success": false, "error": "Invalid endpoint"})
	}
	if body.Payload == nil {
		body.Payload = map[string]interface{}{}
	}
	resp, err := postJSONToBrowserWorker(ep, body.Payload, 90*time.Second)
	if err != nil {
		return c.Status(fiber.StatusBadGateway).JSON(fiber.Map{"ok": false, "success": false, "error": err.Error()})
	}
	return c.JSON(resp)
}

type workerAsyncJob struct {
	ID        string                 `json:"id"`
	Endpoint  string                 `json:"endpoint"`
	Status    string                 `json:"status"` // running, done, error
	Result    map[string]interface{} `json:"result,omitempty"`
	Error     string                 `json:"error,omitempty"`
	CreatedAt int64                  `json:"createdAt"`
}

var (
	workerAsyncMu   sync.Mutex
	workerAsyncJobs = map[string]*workerAsyncJob{}
)

// StartAsyncWorkerJob runs long browser-worker calls (Enhance/Hero/Publish) in background to avoid Cloudflare 100s timeouts.
func StartAsyncWorkerJob(c *fiber.Ctx) error {
	if isBrowserSyncDisabled() {
		return c.JSON(fiber.Map{"ok": false, "browser_sync_disabled": true, "error": "Browser worker is disabled on VPS."})
	}
	var body struct {
		Endpoint string                 `json:"endpoint"`
		Payload  map[string]interface{} `json:"payload"`
	}
	if err := c.BodyParser(&body); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"ok": false, "error": "Invalid JSON"})
	}
	ep := strings.TrimSpace(body.Endpoint)
	if !strings.HasPrefix(ep, "/insite/") {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"ok": false, "error": "Invalid endpoint"})
	}
	if body.Payload == nil {
		body.Payload = map[string]interface{}{}
	}

	jobID := fmt.Sprintf("wjob_%d", time.Now().UnixNano())
	job := &workerAsyncJob{
		ID:        jobID,
		Endpoint:  ep,
		Status:    "running",
		CreatedAt: time.Now().UnixMilli(),
	}

	workerAsyncMu.Lock()
	// Prune older completed jobs > 30m
	cutoff := time.Now().Add(-30 * time.Minute).UnixMilli()
	for k, v := range workerAsyncJobs {
		if v.CreatedAt < cutoff {
			delete(workerAsyncJobs, k)
		}
	}
	workerAsyncJobs[jobID] = job
	workerAsyncMu.Unlock()

	go func(id, endpoint string, payload map[string]interface{}) {
		resp, err := postJSONToBrowserWorker(endpoint, payload, 15*time.Minute)
		workerAsyncMu.Lock()
		defer workerAsyncMu.Unlock()
		if j, ok := workerAsyncJobs[id]; ok {
			if err != nil {
				j.Status = "error"
				j.Error = err.Error()
			} else {
				j.Status = "done"
				j.Result = resp
			}
		}
	}(jobID, ep, body.Payload)

	return c.JSON(fiber.Map{
		"ok":     true,
		"jobId":  jobID,
		"status": "running",
	})
}

func GetAsyncWorkerJob(c *fiber.Ctx) error {
	jobID := strings.TrimSpace(c.Params("jobId"))
	workerAsyncMu.Lock()
	defer workerAsyncMu.Unlock()
	j, ok := workerAsyncJobs[jobID]
	if !ok {
		return c.Status(fiber.StatusNotFound).JSON(fiber.Map{"ok": false, "error": "Job not found"})
	}
	return c.JSON(fiber.Map{
		"ok":     true,
		"job":    j,
	})
}

// GetMobileVncConfig returns authenticated noVNC connection credentials so embedded cloud browser
// iframes connect directly without prompting logged-in users for a VNC password.
func GetMobileVncConfig(c *fiber.Ctx) error {
	pw := os.Getenv("VNC_PASSWORD")
	return c.JSON(fiber.Map{
		"ok":          true,
		"hasPassword": pw != "",
		"password":    pw,
	})
}

