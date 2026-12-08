package services

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/google/uuid"
)

type RunwareService struct {
	APIKey string
	Model  string
	Client *http.Client
}

type RunwareTaskAuth struct {
	TaskType string `json:"taskType"`
	APIKey   string `json:"apiKey"`
}

type RunwareInputs struct {
	ReferenceImages []string `json:"referenceImages,omitempty"`
}

type RunwareTaskInference struct {
	TaskType        string         `json:"taskType"`
	TaskUUID        string         `json:"taskUUID"`
	Model           string         `json:"model"`
	PositivePrompt  string         `json:"positivePrompt"`
	NegativePrompt  string         `json:"negativePrompt,omitempty"`
	SeedImage       string         `json:"seedImage,omitempty"`
	InputImage      string         `json:"inputImage,omitempty"`
	ReferenceImages []string       `json:"referenceImages,omitempty"`
	Inputs          *RunwareInputs `json:"inputs,omitempty"`
	Strength        *float64       `json:"strength,omitempty"`
	Width           int            `json:"width,omitempty"`
	Height          int            `json:"height,omitempty"`
	NumberResults   int            `json:"numberResults,omitempty"`
	Steps           int            `json:"steps,omitempty"`
}

// IsRunwareModelID returns true if the given model ID is a Runware AIR identifier
// (e.g. "runware:100@1", "topazlabs:wonder@3.5", "bfl:2@1", "civitai:...", "google:nano-banana@...").
func IsRunwareModelID(model string) bool {
	m := strings.TrimSpace(strings.ToLower(model))
	if m == "" {
		return false
	}
	if m == "upscale" || strings.Contains(m, "nano-banana") || strings.Contains(m, "nanobanana") {
		return true
	}
	// Any Runware AIR model ID uses the "provider:id" or "provider:id@version" syntax
	return strings.Contains(m, ":")
}

type RunwareUpscaleInputs struct {
	Image string `json:"image"`
}

type RunwareTaskUpscale struct {
	TaskType      string                `json:"taskType"`
	TaskUUID      string                `json:"taskUUID"`
	Model         string                `json:"model,omitempty"`
	InputImage    string                `json:"inputImage,omitempty"`
	Inputs        *RunwareUpscaleInputs `json:"inputs,omitempty"`
	UpscaleFactor int                   `json:"upscaleFactor"`
}

// sanitizeRunwarePrompt separates positive and negative instructions, strips out excessive text,
// and ensures the positive prompt is strictly non-empty, non-whitespace, and between 2 and 2800 characters
// (comfortably beneath Runware's hard 3,000 character limit).
func sanitizeRunwarePrompt(rawPrompt string) (positive string, negative string) {
	trimmed := strings.TrimSpace(rawPrompt)
	if trimmed == "" {
		return "Ultra realistic professional architectural photo, crystal clear lighting, crisp detail, realistic textures, high resolution", ""
	}

	negativeMarkers := []string{
		"STRICT NEGATIVE INSTRUCTIONS",
		"NEGATIVE INSTRUCTIONS:",
		"NEGATIVE PROMPT:",
		"Negative prompt:",
		"Negative instructions:",
		"NEGATIVE:",
		"Negative:",
	}

	posPart := trimmed
	negPart := ""

	for _, marker := range negativeMarkers {
		idx := strings.Index(posPart, marker)
		if idx != -1 {
			negPart = strings.TrimSpace(posPart[idx+len(marker):])
			posPart = strings.TrimSpace(posPart[:idx])
			break
		}
	}

	posPart = strings.TrimRight(posPart, "-\n\r\t :")

	// Compact decorative markdown dividers & excessive blank lines so long structured prompts fit cleanly
	lines := strings.Split(posPart, "\n")
	compactLines := make([]string, 0, len(lines))
	prevEmpty := false
	for _, ln := range lines {
		t := strings.TrimSpace(ln)
		if t == "---" || t == "***" || t == "===" {
			continue
		}
		if t == "" {
			if prevEmpty {
				continue
			}
			prevEmpty = true
			compactLines = append(compactLines, "")
		} else {
			prevEmpty = false
			compactLines = append(compactLines, t)
		}
	}
	posPart = strings.TrimSpace(strings.Join(compactLines, "\n"))

	// Runware requires positivePrompt <= 3000 chars.
	// If still over 2850 chars, keep both the head (layout rules) and the tail (title & info text sections)
	// so exact text-in-image instructions at the end are NEVER lost!
	if len(posPart) > 2850 {
		headBudget := 1300
		tailBudget := 1500
		head := posPart[:headBudget]
		if sp := strings.LastIndex(head, "\n"); sp > 900 {
			head = head[:sp]
		} else if sp := strings.LastIndex(head, " "); sp > 900 {
			head = head[:sp]
		}
		tail := posPart[len(posPart)-tailBudget:]
		if sp := strings.Index(tail, "\n"); sp >= 0 && sp < 300 {
			tail = tail[sp+1:]
		} else if sp := strings.Index(tail, " "); sp >= 0 && sp < 100 {
			tail = tail[sp+1:]
		}
		posPart = strings.TrimSpace(head) + "\n\n" + strings.TrimSpace(tail)
	}

	if len(posPart) < 2 {
		posPart = "Ultra realistic professional architectural photo, crystal clear lighting, crisp detail, realistic textures, high resolution"
	}

	if len(negPart) > 2800 {
		cutoff := 2800
		lastSpace := strings.LastIndex(negPart[:cutoff], " ")
		if lastSpace > 2000 {
			negPart = strings.TrimSpace(negPart[:lastSpace])
		} else {
			negPart = strings.TrimSpace(negPart[:cutoff])
		}
	}

	return posPart, negPart
}

// loadImageAsDataURI loads an image from a Data URI, local disk path, or HTTP/HTTPS URL
// and converts it into a base64 Data URI while extracting its original pixel dimensions.
func loadImageAsDataURI(imageURLOrPath string) (dataURI string, width int, height int, err error) {
	var rawBytes []byte

	// 1. If already a Data URI
	if strings.HasPrefix(imageURLOrPath, "data:image/") {
		parts := strings.SplitN(imageURLOrPath, ",", 2)
		if len(parts) == 2 {
			rawBytes, err = base64.StdEncoding.DecodeString(parts[1])
			if err == nil && len(rawBytes) > 0 {
				cfg, _, decErr := image.DecodeConfig(bytes.NewReader(rawBytes))
				if decErr == nil {
					width = cfg.Width
					height = cfg.Height
				}
				return imageURLOrPath, width, height, nil
			}
		}
	}

	// 2. Resolve local file on disk
	tryPaths := []string{imageURLOrPath}

	if strings.Contains(imageURLOrPath, "/storage/") {
		idx := strings.Index(imageURLOrPath, "/storage/")
		subPath := imageURLOrPath[idx+len("/storage/"):]
		if qIdx := strings.Index(subPath, "?"); qIdx != -1 {
			subPath = subPath[:qIdx]
		}
		tryPaths = append(tryPaths,
			filepath.Join("storage", subPath),
			filepath.Join(".", "storage", subPath),
			filepath.Join("backend", "storage", subPath),
			filepath.Join("..", "backend", "storage", subPath),
		)
	}

	for _, p := range tryPaths {
		if b, err := os.ReadFile(p); err == nil && len(b) > 0 {
			rawBytes = b
			break
		}
	}

	// 3. Fallback to HTTP GET if not found locally
	if len(rawBytes) == 0 && (strings.HasPrefix(imageURLOrPath, "http://") || strings.HasPrefix(imageURLOrPath, "https://")) {
		client := &http.Client{Timeout: 30 * time.Second}
		resp, err := client.Get(imageURLOrPath)
		if err == nil && resp.StatusCode == http.StatusOK {
			defer resp.Body.Close()
			b, err := io.ReadAll(resp.Body)
			if err == nil && len(b) > 0 {
				rawBytes = b
			}
		}
	}

	if len(rawBytes) == 0 {
		return "", 0, 0, fmt.Errorf("could not load source image from path or URL: %s", imageURLOrPath)
	}

	cfg, _, err := image.DecodeConfig(bytes.NewReader(rawBytes))
	if err == nil {
		width = cfg.Width
		height = cfg.Height
	}

	mimeType := http.DetectContentType(rawBytes)
	if mimeType == "application/octet-stream" || !strings.HasPrefix(mimeType, "image/") {
		if bytes.HasPrefix(rawBytes, []byte("\x89PNG")) {
			mimeType = "image/png"
		} else {
			mimeType = "image/jpeg"
		}
	}

	dataURI = fmt.Sprintf("data:%s;base64,%s", mimeType, base64.StdEncoding.EncodeToString(rawBytes))
	return dataURI, width, height, nil
}

// calculateRunwareDimensions computes width and height that respect the original aspect ratio,
// conform to Runware's strict multiple-of-64 requirement, and stay within optimal resolution.
func calculateRunwareDimensions(w, h int) (int, int) {
	if w <= 0 || h <= 0 {
		return 1024, 1024
	}
	const targetMax = 1024.0
	aspect := float64(w) / float64(h)

	var targetW, targetH float64
	if aspect >= 1.0 {
		targetW = targetMax
		targetH = targetMax / aspect
	} else {
		targetH = targetMax
		targetW = targetMax * aspect
	}

	// Round to nearest multiple of 64
	finalW := int((targetW + 32) / 64) * 64
	finalH := int((targetH + 32) / 64) * 64

	if finalW < 512 {
		finalW = 512
	}
	if finalW > 1536 {
		finalW = 1536
	}
	if finalH < 512 {
		finalH = 512
	}
	if finalH > 1536 {
		finalH = 1536
	}

	return finalW, finalH
}

// nanoBananaDimensions defines the strict discrete resolution pairs allowed by Runware for Google Nano Banana models.
var nanoBananaDimensions = []struct {
	W int
	H int
}{
	{1024, 1024}, // 1:1 square
	{1200, 896},  // ~4:3 landscape
	{896, 1200},  // ~3:4 portrait
	{1264, 848},  // ~3:2 landscape
	{848, 1264},  // ~2:3 portrait
	{1152, 928},  // ~5:4 landscape
	{928, 1152},  // ~4:5 portrait
	{1376, 768},  // ~16:9 landscape
	{768, 1376},  // ~9:16 portrait
	{1584, 672},  // ~21:9 ultrawide landscape
	{2048, 512},  // 4:1 panorama
	{512, 2048},  // 1:4 tall panorama
	{3072, 384},  // banner landscape
	{384, 3072},  // banner portrait
}

// calculateNanoBananaDimensions selects the closest supported discrete resolution pair matching
// the original image aspect ratio, preventing Runware unsupportedDimensions errors.
func calculateNanoBananaDimensions(origW, origH int) (int, int) {
	if origW <= 0 || origH <= 0 {
		return 1024, 1024
	}
	targetAspect := float64(origW) / float64(origH)
	bestDiff := 999999.0
	bestW, bestH := 1024, 1024

	for _, p := range nanoBananaDimensions {
		pairAspect := float64(p.W) / float64(p.H)
		diff := math.Abs(pairAspect - targetAspect)
		if diff < bestDiff {
			bestDiff = diff
			bestW = p.W
			bestH = p.H
		}
	}
	return bestW, bestH
}

// detectPromptTargetDimensions checks if the prompt explicitly requests an aspect ratio or resolution
// (e.g. "4:5", "1080x1350", "1:1", "9:16", "16:9", "3:4", "4:3") and returns Runware-compatible dimensions.
func detectPromptTargetDimensions(prompt string, isReferenceEdit bool) (int, int, bool) {
	lower := strings.ToLower(prompt)
	compact := strings.ReplaceAll(lower, " ", "")
	if strings.Contains(compact, "4:5") || strings.Contains(compact, "4/5") || strings.Contains(compact, "4x5") || strings.Contains(compact, "1080x1350") {
		if isReferenceEdit {
			return 928, 1152, true
		}
		return 896, 1120, true
	}
	if strings.Contains(compact, "9:16") || strings.Contains(compact, "1080x1920") {
		if isReferenceEdit {
			return 768, 1376, true
		}
		return 768, 1344, true
	}
	if strings.Contains(compact, "16:9") || strings.Contains(compact, "1920x1080") {
		if isReferenceEdit {
			return 1376, 768, true
		}
		return 1344, 768, true
	}
	if strings.Contains(compact, "1:1") || strings.Contains(compact, "1080x1080") || strings.Contains(compact, "1024x1024") {
		return 1024, 1024, true
	}
	if strings.Contains(compact, "3:4") {
		if isReferenceEdit {
			return 896, 1200, true
		}
		return 896, 1152, true
	}
	if strings.Contains(compact, "4:3") {
		if isReferenceEdit {
			return 1200, 896, true
		}
		return 1152, 896, true
	}
	return 0, 0, false
}

type RunwareResponseItem struct {
	TaskType       string `json:"taskType"`
	TaskUUID       string `json:"taskUUID"`
	ImageUUID      string `json:"imageUUID"`
	ImageURL       string `json:"imageURL"`
	InputImageUUID string `json:"inputImageUUID"`
	Seed           int64  `json:"seed"`
}

type RunwareErrorItem struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

type RunwareResponse struct {
	Data   []RunwareResponseItem `json:"data"`
	Errors []RunwareErrorItem    `json:"errors"`
}

func NewRunwareService() *RunwareService {
	apiKey := os.Getenv("RUNWARE_API_KEY")
	model := os.Getenv("RUNWARE_MODEL")

	if apiKey == "" {
		envPaths := []string{".env", "../.env", "../../.env"}
		for _, p := range envPaths {
			if b, err := os.ReadFile(p); err == nil {
				lines := strings.Split(string(b), "\n")
				for _, line := range lines {
					trimmed := strings.TrimSpace(line)
					if strings.HasPrefix(trimmed, "RUNWARE_API_KEY=") && apiKey == "" {
						apiKey = strings.TrimSpace(strings.TrimPrefix(trimmed, "RUNWARE_API_KEY="))
					}
					if strings.HasPrefix(trimmed, "RUNWARE_MODEL=") && model == "" {
						model = strings.TrimSpace(strings.TrimPrefix(trimmed, "RUNWARE_MODEL="))
					}
				}
			}
			if apiKey != "" {
				break
			}
		}
	}

	if model == "" {
		model = "runware:100@1"
	}

	return &RunwareService{
		APIKey: apiKey,
		Model:  model,
		Client: &http.Client{Timeout: 90 * time.Second},
	}
}

// GenerateTextWithRunware calls Runware's OpenAI-compatible chat completions endpoint using RUNWARE_API_KEY
func (s *RunwareService) GenerateTextWithRunware(templateText string, rawContent string, apiKeyOverride string, modelOverride string) (string, error) {
	key := s.APIKey
	if strings.TrimSpace(apiKeyOverride) != "" {
		key = strings.TrimSpace(apiKeyOverride)
	}
	if key == "" {
		return "", fmt.Errorf("RUNWARE_API_KEY is not configured")
	}

	model := strings.TrimSpace(modelOverride)
	if model == "" || strings.HasPrefix(strings.ToLower(model), "topazlabs:") || strings.HasPrefix(strings.ToLower(model), "runware:") || strings.HasPrefix(strings.ToLower(model), "civitai:") {
		model = "google-gemini-3-5-flash"
	}

	var fullPrompt strings.Builder
	if strings.TrimSpace(templateText) != "" {
		fullPrompt.WriteString("=== TEMPLATE & INSTRUCTIONS ===\n")
		fullPrompt.WriteString(templateText)
		fullPrompt.WriteString("\n\n")
	}
	fullPrompt.WriteString("=== RAW EXTRACTED FACEBOOK CONTENT ===\n")
	fullPrompt.WriteString(rawContent)
	fullPrompt.WriteString("\n\n=== TASK ===\n")
	fullPrompt.WriteString("Transform and format the raw Facebook content according to the template instructions above.\n")
	fullPrompt.WriteString("Ensure all core property details remain accurate and output only the final copy.")

	reqBody := OpenAIChatCompletionRequest{
		Model: model,
		Messages: []OpenAIChatMessage{
			{Role: "system", Content: "You are a professional real estate marketing copywriter."},
			{Role: "user", Content: fullPrompt.String()},
		},
	}

	bodyBytes, err := json.Marshal(reqBody)
	if err != nil {
		return "", fmt.Errorf("failed to marshal Runware text request: %w", err)
	}

	req, err := http.NewRequest("POST", "https://api.runware.ai/v1/chat/completions", bytes.NewBuffer(bodyBytes))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.Client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", err
	}

	var chatResp OpenAIChatCompletionResponse
	if err := json.Unmarshal(respBody, &chatResp); err != nil {
		return "", fmt.Errorf("failed to decode Runware chat response: %w", err)
	}
	if chatResp.Error != nil {
		return "", fmt.Errorf("Runware error: %s", chatResp.Error.Message)
	}
	if len(chatResp.Choices) == 0 || strings.TrimSpace(chatResp.Choices[0].Message.Content) == "" {
		return "", fmt.Errorf("Runware returned empty text response")
	}
	return strings.TrimSpace(chatResp.Choices[0].Message.Content), nil
}

// EnhanceImageWithRunware performs image-to-image photo enhancement or upscaling via Runware REST API
func (s *RunwareService) EnhanceImageWithRunware(ctx context.Context, inputImageURL string, customPrompt string, strength float64, modelOverride string, outFilePath string) (string, error) {
	return s.EnhanceImagesWithRunware(ctx, []string{inputImageURL}, customPrompt, strength, modelOverride, outFilePath)
}

// EnhanceImagesWithRunware performs 1-to-1 or multi-image-to-1 generation via Runware REST API
func (s *RunwareService) EnhanceImagesWithRunware(ctx context.Context, inputImageURLs []string, customPrompt string, strength float64, modelOverride string, outFilePath string) (string, error) {
	if s.APIKey == "" {
		return "", fmt.Errorf("RUNWARE_API_KEY is not configured on the server")
	}
	if len(inputImageURLs) == 0 {
		return "", fmt.Errorf("at least one input image is required")
	}

	model := s.Model
	if modelOverride != "" {
		model = modelOverride
	}

	// Normalize Nano Banana model names if shorthand is provided
	loweredModel := strings.ToLower(model)
	if strings.Contains(loweredModel, "nano-banana") || strings.Contains(loweredModel, "nanobanana") || strings.Contains(loweredModel, "nano_banana") {
		if strings.Contains(loweredModel, "lite") {
			model = "google:nano-banana@2-lite"
		} else {
			model = "google:nano-banana@2.1"
		}
	}

	// 1. Prepare Base64 Data URIs from local storage or URLs so Runware cloud servers can access them directly
	dataURIs := make([]string, 0, len(inputImageURLs))
	var origW, origH int
	for idx, u := range inputImageURLs {
		trimmed := strings.TrimSpace(u)
		if trimmed == "" {
			continue
		}
		dURI, w, h, err := loadImageAsDataURI(trimmed)
		if err != nil {
			if idx == 0 {
				return "", fmt.Errorf("failed to load input image: %w", err)
			}
			continue
		}
		if idx == 0 {
			origW, origH = w, h
		}
		dataURIs = append(dataURIs, dURI)
	}
	if len(dataURIs) == 0 {
		return "", fmt.Errorf("failed to load any input images")
	}
	dataURI := dataURIs[0]

	var taskPayload interface{}

	// 2. Determine if user selected Upscaling (including Topaz Labs Wonder) or Image-to-Image Inference
	isTopaz := strings.HasPrefix(strings.ToLower(model), "topazlabs:")
	isUpscale := model == "runware:upscale" || model == "upscale" || strings.Contains(strings.ToLower(model), "upscale") || isTopaz
	if isUpscale {
		if isTopaz {
			taskPayload = RunwareTaskUpscale{
				TaskType:      "upscale",
				TaskUUID:      uuid.New().String(),
				Model:         model,
				Inputs:        &RunwareUpscaleInputs{Image: dataURI},
				UpscaleFactor: 2,
			}
		} else {
			taskPayload = RunwareTaskUpscale{
				TaskType:      "upscale",
				TaskUUID:      uuid.New().String(),
				InputImage:    dataURI,
				UpscaleFactor: 2,
			}
		}
	} else {
		lowerModel := strings.ToLower(model)
		isReferenceEditModel := strings.HasPrefix(lowerModel, "google:nano-banana") ||
			strings.Contains(lowerModel, "nano-banana") ||
			strings.Contains(lowerModel, "nanobanana") ||
			strings.HasPrefix(lowerModel, "bytedance:") ||
			strings.HasPrefix(lowerModel, "bfl:3@") ||
			strings.HasPrefix(lowerModel, "bfl:4@") ||
			strings.HasPrefix(lowerModel, "openai:")

		var calcW, calcH int
		if reqW, reqH, ok := detectPromptTargetDimensions(customPrompt, isReferenceEditModel); ok {
			calcW, calcH = reqW, reqH
		} else if isReferenceEditModel {
			calcW, calcH = calculateNanoBananaDimensions(origW, origH)
		} else {
			calcW, calcH = calculateRunwareDimensions(origW, origH)
		}
		positivePrompt, negativePrompt := sanitizeRunwarePrompt(customPrompt)

		inferenceTask := RunwareTaskInference{
			TaskType:      "imageInference",
			TaskUUID:      uuid.New().String(),
			Model:         model,
			Width:         calcW,
			Height:        calcH,
			NumberResults: 1,
		}

		if isReferenceEditModel {
			// Google Nano Banana (e.g. google:nano-banana@2.1) does NOT support the 'strength', 'seedImage', or 'inputImage' parameters.
			// Passing 'strength' causes Runware error (unsupportedParameter): Unsupported use of 'strength' parameter.
			// Instead, input images must be provided in inputs.referenceImages, and negative constraints must be provided
			// inline at the end of positivePrompt rather than via a dedicated negativePrompt field.
			if negativePrompt != "" && !strings.Contains(strings.ToLower(positivePrompt), "negative prompt") {
				combined := positivePrompt + "\n\nNegative prompt: " + negativePrompt
				if len(combined) > 2800 {
					cutoff := 2800
					lastSpace := strings.LastIndex(combined[:cutoff], " ")
					if lastSpace > 2000 {
						combined = strings.TrimSpace(combined[:lastSpace])
					} else {
						combined = strings.TrimSpace(combined[:cutoff])
					}
				}
				positivePrompt = combined
			}

			inferenceTask.PositivePrompt = positivePrompt
			inferenceTask.Inputs = &RunwareInputs{
				ReferenceImages: dataURIs,
			}
			fmt.Printf("[RUNWARE_ENHANCE] model=%s refs=%d size=%dx%d prompt_len=%d\n", model, len(dataURIs), calcW, calcH, len(positivePrompt))
			// Note: Do NOT set top-level ReferenceImages here; newer Runware models (e.g. openai:*, bytedance:*)
			// only accept inputs.referenceImages and reject the deprecated top-level referenceImages field.
		} else {
			// Standard diffusion photo enhancement (SD, SDXL, FLUX img2img)
			if strength <= 0 {
				strength = 0.25 // Optimal baseline preserving 100% room geometry
			} else if strength > 0.40 {
				strength = 0.35 // Upper safety clamp to prevent replacing the room entirely
			}

			if negativePrompt == "" {
				negativePrompt = "blurry, noise, low quality, artifacts, distorted architecture, different room, altered furniture, changed layout, cartoon, painting, 3d render, oversaturated, deformed"
			}

			inferenceTask.PositivePrompt = positivePrompt
			inferenceTask.NegativePrompt = negativePrompt
			inferenceTask.SeedImage = dataURI
			inferenceTask.InputImage = dataURI
			inferenceTask.Strength = &strength

			// FLUX.1 Schnell is optimized for exactly 4 steps
			if model == "runware:101@1" {
				inferenceTask.Steps = 4
			}
		}

		taskPayload = inferenceTask
	}

	payload := []interface{}{
		RunwareTaskAuth{
			TaskType: "authentication",
			APIKey:   s.APIKey,
		},
		taskPayload,
	}

	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return "", fmt.Errorf("failed to marshal Runware request: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, "POST", "https://api.runware.ai/v1", bytes.NewBuffer(bodyBytes))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+s.APIKey)

	resp, err := s.Client.Do(req)
	if err != nil {
		return "", fmt.Errorf("Runware API request failed: %w", err)
	}
	defer resp.Body.Close()

	respBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", err
	}

	var runwareResp RunwareResponse
	if err := json.Unmarshal(respBytes, &runwareResp); err != nil {
		return "", fmt.Errorf("failed to decode Runware response: %w", err)
	}

	if len(runwareResp.Errors) > 0 {
		firstErr := runwareResp.Errors[0]
		// If a third-party Runware AIR model rejects strength/seedImage/inputImage, retry using inputs.referenceImages
		errCodeLower := strings.ToLower(firstErr.Code)
		errMsgLower := strings.ToLower(firstErr.Message)
		if (firstErr.Code == "unsupportedParameter" && !strings.Contains(errMsgLower, "referenceimages")) ||
			firstErr.Code == "unsupportedArchitectureStrength" ||
			strings.Contains(errCodeLower, "strength") ||
			strings.Contains(errMsgLower, "'strength'") {
			if it, ok := taskPayload.(RunwareTaskInference); ok {
				it.Strength = nil
				it.SeedImage = ""
				it.InputImage = ""
				it.NegativePrompt = ""
				it.ReferenceImages = nil
				it.Inputs = &RunwareInputs{ReferenceImages: []string{dataURI}}
				it.TaskUUID = uuid.New().String()
				taskPayload = it
				retryPayload := []interface{}{
					RunwareTaskAuth{TaskType: "authentication", APIKey: s.APIKey},
					it,
				}
				if rBytes, mErr := json.Marshal(retryPayload); mErr == nil {
					if rReq, rErr := http.NewRequestWithContext(ctx, "POST", "https://api.runware.ai/v1", bytes.NewBuffer(rBytes)); rErr == nil {
						rReq.Header.Set("Content-Type", "application/json")
						rReq.Header.Set("Authorization", "Bearer "+s.APIKey)
						if rResp, doErr := s.Client.Do(rReq); doErr == nil {
							defer rResp.Body.Close()
							if rb, readErr := io.ReadAll(rResp.Body); readErr == nil {
								var retryRunwareResp RunwareResponse
								if decErr := json.Unmarshal(rb, &retryRunwareResp); decErr == nil {
									runwareResp = retryRunwareResp
								}
							}
						}
					}
				}
			}
		}
		// If Runware rejects dimensions, automatically retry with the best discrete supported dimensions or 1024x1024
		if len(runwareResp.Errors) > 0 && runwareResp.Errors[0].Code == "unsupportedDimensions" {
			retryW, retryH := calculateNanoBananaDimensions(origW, origH)
			if it, ok := taskPayload.(RunwareTaskInference); ok {
				if it.Width == retryW && it.Height == retryH {
					retryW, retryH = 1024, 1024
				}
				it.Width = retryW
				it.Height = retryH
				it.TaskUUID = uuid.New().String()
				taskPayload = it

				retryPayload := []interface{}{
					RunwareTaskAuth{
						TaskType: "authentication",
						APIKey:   s.APIKey,
					},
					taskPayload,
				}
				if rBytes, mErr := json.Marshal(retryPayload); mErr == nil {
					if rReq, rErr := http.NewRequestWithContext(ctx, "POST", "https://api.runware.ai/v1", bytes.NewBuffer(rBytes)); rErr == nil {
						rReq.Header.Set("Content-Type", "application/json")
						rReq.Header.Set("Authorization", "Bearer "+s.APIKey)
						if rResp, doErr := s.Client.Do(rReq); doErr == nil {
							defer rResp.Body.Close()
							if rb, readErr := io.ReadAll(rResp.Body); readErr == nil {
								var retryRunwareResp RunwareResponse
								if decErr := json.Unmarshal(rb, &retryRunwareResp); decErr == nil && len(retryRunwareResp.Data) > 0 && retryRunwareResp.Data[0].ImageURL != "" {
									runwareResp = retryRunwareResp
								}
							}
						}
					}
				}
			}
		}
	}

	if len(runwareResp.Errors) > 0 {
		return "", fmt.Errorf("Runware error (%s): %s", runwareResp.Errors[0].Code, runwareResp.Errors[0].Message)
	}

	if len(runwareResp.Data) == 0 || runwareResp.Data[0].ImageURL == "" {
		return "", fmt.Errorf("Runware returned no image output")
	}

	imageURL := runwareResp.Data[0].ImageURL

	if outFilePath != "" {
		_ = os.MkdirAll(filepath.Dir(outFilePath), 0755)
		imgResp, err := http.Get(imageURL)
		if err == nil && imgResp.StatusCode == http.StatusOK {
			defer imgResp.Body.Close()
			imgBytes, err := io.ReadAll(imgResp.Body)
			if err == nil {
				_ = os.WriteFile(outFilePath, imgBytes, 0644)
			}
		}
	}

	return imageURL, nil
}

