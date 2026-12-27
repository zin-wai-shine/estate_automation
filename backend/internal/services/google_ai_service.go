package services

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

type GoogleAIService struct {
	client  *http.Client
	apiKey  string
	model   string
}

type GeminiGenerateRequest struct {
	Contents         []GeminiContent         `json:"contents"`
	GenerationConfig *GeminiGenerationConfig `json:"generationConfig,omitempty"`
}

type GeminiGenerationConfig struct {
	MaxOutputTokens int     `json:"maxOutputTokens,omitempty"`
	Temperature     float64 `json:"temperature,omitempty"`
}

type GeminiContent struct {
	Parts []GeminiPart `json:"parts"`
}

type GeminiPart struct {
	Text string `json:"text"`
}

type GeminiGenerateResponse struct {
	Candidates []struct {
		Content struct {
			Parts []struct {
				Text string `json:"text"`
			} `json:"parts"`
		} `json:"content"`
	} `json:"candidates"`
	Error *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
		Status  string `json:"status"`
	} `json:"error,omitempty"`
}

func NewGoogleAIService() *GoogleAIService {
	apiKey := os.Getenv("GEMINI_API_KEY")

	model := os.Getenv("GEMINI_MODEL")
	if model == "" {
		model = "gemini-flash-latest"
	}

	return &GoogleAIService{
		// Allow long-running AI streams without killing active responses at 180s;
		// ResponseHeaderTimeout still bounds hung connections waiting for initial headers.
		client: &http.Client{
			Timeout: 0,
			Transport: &http.Transport{
				Proxy:                 http.ProxyFromEnvironment,
				ResponseHeaderTimeout: 10 * time.Minute,
				IdleConnTimeout:       90 * time.Second,
			},
		},
		apiKey: apiKey,
		model:  model,
	}
}

// GenerateContent calls Google Gemini API to format and modify raw content using the given prompt template
func (s *GoogleAIService) GenerateContent(templateText string, rawContent string, apiKeyOverride string, modelOverride string) (string, error) {
	key := s.apiKey
	if key == "" {
		key = os.Getenv("GEMINI_API_KEY")
	}
	if apiKeyOverride != "" {
		key = apiKeyOverride
	}

	if key == "" {
		// Fallback check in .env files
		envPaths := []string{".env", "../.env", "../../.env"}
		for _, p := range envPaths {
			if b, err := os.ReadFile(p); err == nil {
				for _, line := range strings.Split(string(b), "\n") {
					trimmed := strings.TrimSpace(line)
					if strings.HasPrefix(trimmed, "GEMINI_API_KEY=") {
						key = strings.TrimSpace(strings.TrimPrefix(trimmed, "GEMINI_API_KEY="))
						break
					}
				}
			}
			if key != "" {
				break
			}
		}
	}

	if key == "" {
		return "", fmt.Errorf("GEMINI_API_KEY is not configured")
	}

	// Models to try in order of capability and quota reliability
	resolvedModel := modelOverride
	if strings.Contains(resolvedModel, "gemini-2.5") || strings.Contains(resolvedModel, "gemini-2.0") || strings.Contains(resolvedModel, "gemini-1.5") || strings.Contains(resolvedModel, "pro") {
		resolvedModel = "gemini-flash-lite-latest"
	}

	// Try host Mac companion proxy first for swift, reliable responses without Docker network delay
	if compRes, cErr := callCompanionGenerateAI(templateText, rawContent, key, resolvedModel); cErr == nil && compRes != "" {
		return compRes, nil
	}

	modelsToTry := []string{"gemini-flash-lite-latest", "gemini-3.1-flash-lite-preview", "gemini-flash-latest"}
	if resolvedModel != "" && resolvedModel != "gemini-flash-latest" && resolvedModel != "gemini-flash-lite-latest" {
		modelsToTry = append([]string{resolvedModel}, modelsToTry...)
	}

	// Build combined prompt
	var fullPrompt strings.Builder
	if strings.TrimSpace(templateText) != "" {
		fullPrompt.WriteString("=== TEMPLATE & INSTRUCTIONS ===\n")
		fullPrompt.WriteString(templateText)
		fullPrompt.WriteString("\n\n")
	}

	fullPrompt.WriteString("=== RAW EXTRACTED FACEBOOK CONTENT ===\n")
	fullPrompt.WriteString(rawContent)
	fullPrompt.WriteString("\n\n")
	fullPrompt.WriteString("=== TASK ===\n")
	fullPrompt.WriteString("Transform and format the raw Facebook content according to the template instructions above.\n")
	fullPrompt.WriteString("Ensure all core property details (price, condo/project name, size, floor, bedrooms, contact details) remain accurate.\n")
	fullPrompt.WriteString("Generate the polished, ready-to-publish listing copy directly without unnecessary conversational preamble.")

	reqBody := GeminiGenerateRequest{
		Contents: []GeminiContent{
			{
				Parts: []GeminiPart{
					{Text: fullPrompt.String()},
				},
			},
		},
		GenerationConfig: &GeminiGenerationConfig{
			MaxOutputTokens: 8192,
			Temperature:     0.2,
		},
	}

	bodyBytes, err := json.Marshal(reqBody)
	if err != nil {
		return "", fmt.Errorf("failed to marshal request: %w", err)
	}

	var lastErr error
	for _, m := range modelsToTry {
		endpoint := fmt.Sprintf("https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent?key=%s", m, key)
		req, err := http.NewRequest("POST", endpoint, bytes.NewBuffer(bodyBytes))
		if err != nil {
			lastErr = err
			continue
		}
		req.Header.Set("Content-Type", "application/json")

		resp, err := s.client.Do(req)
		if err != nil {
			lastErr = err
			continue
		}

		respBody, err := io.ReadAll(resp.Body)
		resp.Body.Close()
		if err != nil {
			lastErr = err
			continue
		}

		var geminiResp GeminiGenerateResponse
		if err := json.Unmarshal(respBody, &geminiResp); err != nil {
			lastErr = fmt.Errorf("failed to decode response: %w", err)
			continue
		}

		if geminiResp.Error != nil {
			lastErr = fmt.Errorf("Google AI error (%s): %s", m, geminiResp.Error.Message)
			// Try next model if 400, 404, 429, 500, or 503
			if geminiResp.Error.Code == 400 || geminiResp.Error.Code == 404 || geminiResp.Error.Code == 429 || geminiResp.Error.Code == 500 || geminiResp.Error.Code == 503 {
				continue
			}
			return "", lastErr
		}

		if len(geminiResp.Candidates) > 0 && len(geminiResp.Candidates[0].Content.Parts) > 0 {
			resultText := strings.TrimSpace(geminiResp.Candidates[0].Content.Parts[0].Text)
			if resultText != "" {
				return resultText, nil
			}
		}

		lastErr = fmt.Errorf("model %s returned empty candidates", m)
	}

	return "", lastErr
}

type OpenAIChatCompletionRequest struct {
	Model    string              `json:"model"`
	Messages []OpenAIChatMessage `json:"messages"`
}

type OpenAIChatMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type OpenAIChatCompletionResponse struct {
	Choices []struct {
		Message struct {
			Content string `json:"content"`
		} `json:"message"`
	} `json:"choices"`
	Error *struct {
		Message string `json:"message"`
		Type    string `json:"type"`
	} `json:"error,omitempty"`
}

// GenerateContentWithOpenAI calls OpenAI ChatGPT to format and modify raw content
func (s *GoogleAIService) GenerateContentWithOpenAI(templateText string, rawContent string, apiKeyOverride string, modelOverride string) (string, error) {
	key := os.Getenv("OPENAI_API_KEY")
	if apiKeyOverride != "" {
		key = apiKeyOverride
	}

	if key == "" {
		// Fallback check in .env
		envPaths := []string{".env", "../.env", "../../.env"}
		for _, p := range envPaths {
			if b, err := os.ReadFile(p); err == nil {
				for _, line := range strings.Split(string(b), "\n") {
					trimmed := strings.TrimSpace(line)
					if strings.HasPrefix(trimmed, "OPENAI_API_KEY=") {
						key = strings.TrimSpace(strings.TrimPrefix(trimmed, "OPENAI_API_KEY="))
						break
					}
				}
			}
			if key != "" {
				break
			}
		}
	}

	if key == "" {
		return "", fmt.Errorf("OPENAI_API_KEY is not configured")
	}

	model := "gpt-4o"
	if modelOverride != "" {
		model = modelOverride
	} else if os.Getenv("OPENAI_MODEL") != "" {
		model = os.Getenv("OPENAI_MODEL")
	}

	var fullPrompt strings.Builder
	if strings.TrimSpace(templateText) != "" {
		fullPrompt.WriteString("=== TEMPLATE & INSTRUCTIONS ===\n")
		fullPrompt.WriteString(templateText)
		fullPrompt.WriteString("\n\n")
	}

	fullPrompt.WriteString("=== RAW EXTRACTED FACEBOOK CONTENT ===\n")
	fullPrompt.WriteString(rawContent)
	fullPrompt.WriteString("\n\n")
	fullPrompt.WriteString("=== TASK ===\n")
	fullPrompt.WriteString("Transform and format the raw Facebook content according to the template instructions above.\n")
	fullPrompt.WriteString("Ensure all core property details (price, condo/project name, size, floor, bedrooms, contact details) remain accurate.\n")
	fullPrompt.WriteString("Generate the polished, ready-to-publish listing copy directly without unnecessary conversational preamble.")

	reqBody := OpenAIChatCompletionRequest{
		Model: model,
		Messages: []OpenAIChatMessage{
			{Role: "system", Content: "You are a professional real estate marketing copywriter."},
			{Role: "user", Content: fullPrompt.String()},
		},
	}

	bodyBytes, err := json.Marshal(reqBody)
	if err != nil {
		return "", fmt.Errorf("failed to marshal request: %w", err)
	}

	req, err := http.NewRequest("POST", "https://api.openai.com/v1/chat/completions", bytes.NewBuffer(bodyBytes))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.client.Do(req)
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
		return "", fmt.Errorf("failed to decode OpenAI response: %w", err)
	}

	if chatResp.Error != nil {
		return "", fmt.Errorf("OpenAI error: %s", chatResp.Error.Message)
	}

	if len(chatResp.Choices) > 0 {
		return strings.TrimSpace(chatResp.Choices[0].Message.Content), nil
	}

	return "", fmt.Errorf("OpenAI returned no completion choices")
}

// GenerateContentWithLaoZhangAI calls LaoZhang API to format and modify raw content using models like deepseek-v3, deepseek-r1, etc.
func (s *GoogleAIService) GenerateContentWithLaoZhangAI(templateText string, rawContent string, apiKeyOverride string, modelOverride string) (string, error) {
	key := os.Getenv("LAOZHANG_API_KEY")
	if apiKeyOverride != "" {
		key = apiKeyOverride
	}

	if key == "" {
		// Fallback check in .env
		envPaths := []string{".env", "../.env", "../../.env"}
		for _, p := range envPaths {
			if b, err := os.ReadFile(p); err == nil {
				for _, line := range strings.Split(string(b), "\n") {
					trimmed := strings.TrimSpace(line)
					if strings.HasPrefix(trimmed, "LAOZHANG_API_KEY=") {
						key = strings.TrimSpace(strings.TrimPrefix(trimmed, "LAOZHANG_API_KEY="))
						break
					}
				}
			}
			if key != "" {
				break
			}
		}
	}

	if key == "" {
		return "", fmt.Errorf("LAOZHANG_API_KEY is not configured. Please set LAOZHANG_API_KEY in your environment or .env file")
	}

	baseURL := os.Getenv("LAOZHANG_BASE_URL")
	if baseURL == "" {
		baseURL = "https://api.laozhang.ai/v1"
	}

	model := "gpt-4o"
	if modelOverride != "" {
		model = modelOverride
	} else if os.Getenv("LAOZHANG_MODEL") != "" {
		model = os.Getenv("LAOZHANG_MODEL")
	}

	var fullPrompt strings.Builder
	if strings.TrimSpace(templateText) != "" {
		fullPrompt.WriteString("=== TEMPLATE & INSTRUCTIONS ===\n")
		fullPrompt.WriteString(templateText)
		fullPrompt.WriteString("\n\n")
	}

	fullPrompt.WriteString("=== RAW EXTRACTED FACEBOOK CONTENT ===\n")
	fullPrompt.WriteString(rawContent)
	fullPrompt.WriteString("\n\n")
	fullPrompt.WriteString("=== TASK ===\n")
	fullPrompt.WriteString("Transform and format the raw Facebook content according to the template instructions above.\n")
	fullPrompt.WriteString("Ensure all core property details (price, condo/project name, size, floor, bedrooms, contact details) remain accurate.\n")
	fullPrompt.WriteString("Generate the polished, ready-to-publish listing copy directly without unnecessary conversational preamble.")

	reqBody := OpenAIChatCompletionRequest{
		Model: model,
		Messages: []OpenAIChatMessage{
			{Role: "system", Content: "You are a professional real estate marketing copywriter."},
			{Role: "user", Content: fullPrompt.String()},
		},
	}

	bodyBytes, err := json.Marshal(reqBody)
	if err != nil {
		return "", fmt.Errorf("failed to marshal request: %w", err)
	}

	endpoint := strings.TrimRight(baseURL, "/") + "/chat/completions"
	req, err := http.NewRequest("POST", endpoint, bytes.NewBuffer(bodyBytes))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "application/json")

	resp, err := s.client.Do(req)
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
		return "", fmt.Errorf("failed to decode LaoZhang API response: %w", err)
	}

	if chatResp.Error != nil {
		return "", fmt.Errorf("LaoZhang API error: %s", chatResp.Error.Message)
	}

	if len(chatResp.Choices) > 0 {
		return strings.TrimSpace(chatResp.Choices[0].Message.Content), nil
	}

	return "", fmt.Errorf("LaoZhang API returned no completion choices")
}

// GenerateContentWithCustomOpenAI calls any custom OpenAI-compatible Chat Completions endpoint (e.g. OpenRouter, DeepSeek, local gateway).
func (s *GoogleAIService) GenerateContentWithCustomOpenAI(templateText string, rawContent string, apiKeyOverride string, baseURLOverride string, modelOverride string) (string, error) {
	baseURL := strings.TrimSpace(baseURLOverride)
	if baseURL == "" {
		baseURL = "https://api.openai.com/v1"
	}
	baseURL = strings.TrimRight(baseURL, "/")
	if idx := strings.Index(baseURL, "/key"); idx > 0 {
		baseURL = strings.TrimRight(baseURL[:idx], "/") + "/v1"
	} else if strings.Count(strings.TrimPrefix(strings.TrimPrefix(baseURL, "https://"), "http://"), "/") == 0 {
		baseURL += "/v1"
	}
	endpoint := baseURL + "/chat/completions"
	if strings.HasSuffix(baseURL, "/chat/completions") {
		endpoint = baseURL
	}

	key := strings.TrimSpace(apiKeyOverride)
	if key == "" {
		key = os.Getenv("OPENAI_API_KEY")
	}

	model := strings.TrimSpace(modelOverride)
	if model == "" {
		model = "gpt-4o"
	}

	var fullPrompt strings.Builder
	hasTemplate := strings.TrimSpace(templateText) != ""
	if hasTemplate {
		fullPrompt.WriteString("=== TEMPLATE & INSTRUCTIONS ===\n")
		fullPrompt.WriteString(templateText)
		fullPrompt.WriteString("\n\n=== SOURCE PROPERTY CONTENT ===\n")
		fullPrompt.WriteString(rawContent)
		fullPrompt.WriteString("\n\n=== EXECUTION RULE ===\n")
		fullPrompt.WriteString("Follow the template instructions above strictly and output ONLY the exact requested result without extra conversational preamble.")
	} else {
		fullPrompt.WriteString("=== RAW EXTRACTED FACEBOOK CONTENT ===\n")
		fullPrompt.WriteString(rawContent)
		fullPrompt.WriteString("\n\n=== TASK ===\n")
		fullPrompt.WriteString("Create a polished, ready-to-publish real estate listing copy directly without unnecessary conversational preamble.")
	}

	systemMsg := "You are a precise AI assistant. Follow all template instructions and output format rules strictly."
	if !hasTemplate {
		systemMsg = "You are a professional real estate marketing copywriter."
	}

	// Use streaming so upstream gateways send response headers immediately instead of timing out while generating.
	reqPayload := map[string]interface{}{
		"model":  model,
		"stream": true,
		"messages": []OpenAIChatMessage{
			{Role: "system", Content: systemMsg},
			{Role: "user", Content: fullPrompt.String()},
		},
	}

	bodyBytes, err := json.Marshal(reqPayload)
	if err != nil {
		return "", fmt.Errorf("failed to marshal request: %w", err)
	}

	req, err := http.NewRequest("POST", endpoint, bytes.NewBuffer(bodyBytes))
	if err != nil {
		return "", err
	}
	if key != "" {
		req.Header.Set("Authorization", "Bearer "+key)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream, application/json")

	resp, err := s.client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()

	contentType := strings.ToLower(resp.Header.Get("Content-Type"))
	if strings.Contains(contentType, "text/event-stream") {
		var streamed strings.Builder
		scanner := bufio.NewScanner(resp.Body)
		scanner.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if line == "" || !strings.HasPrefix(line, "data:") {
				continue
			}
			dataStr := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
			if dataStr == "[DONE]" {
				break
			}
			var chunk struct {
				Choices []struct {
					Delta struct {
						Content string `json:"content"`
					} `json:"delta"`
					Message struct {
						Content string `json:"content"`
					} `json:"message"`
				} `json:"choices"`
				Error *struct {
					Message string `json:"message"`
				} `json:"error,omitempty"`
			}
			if err := json.Unmarshal([]byte(dataStr), &chunk); err == nil {
				if chunk.Error != nil && chunk.Error.Message != "" {
					return "", fmt.Errorf("Custom AI API error: %s", chunk.Error.Message)
				}
				if len(chunk.Choices) > 0 {
					if chunk.Choices[0].Delta.Content != "" {
						streamed.WriteString(chunk.Choices[0].Delta.Content)
					} else if chunk.Choices[0].Message.Content != "" {
						streamed.WriteString(chunk.Choices[0].Message.Content)
					}
				}
			}
		}
		if err := scanner.Err(); err != nil && streamed.Len() == 0 {
			return "", fmt.Errorf("failed to read streamed AI response: %w", err)
		}
		if result := strings.TrimSpace(streamed.String()); result != "" {
			return result, nil
		}
		return "", fmt.Errorf("Custom AI API returned empty streamed completion")
	}

	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", err
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("Custom AI API HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(respBody)))
	}

	var chatResp OpenAIChatCompletionResponse
	if err := json.Unmarshal(respBody, &chatResp); err != nil {
		return "", fmt.Errorf("failed to decode custom AI response: %w", err)
	}

	if chatResp.Error != nil {
		return "", fmt.Errorf("Custom AI API error: %s", chatResp.Error.Message)
	}

	if len(chatResp.Choices) > 0 {
		return strings.TrimSpace(chatResp.Choices[0].Message.Content), nil
	}

	return "", fmt.Errorf("Custom AI API returned no completion choices")
}

func callCompanionGenerateAI(templateText, rawContent, apiKey, model string) (string, error) {
	companionHosts := []string{"http://host.docker.internal:9224", "http://127.0.0.1:9224", "http://localhost:9224"}
	client := &http.Client{Timeout: 60 * time.Second}

	payload := map[string]string{
		"prompt":      templateText,
		"raw_content": rawContent,
		"api_key":     apiKey,
		"model":       model,
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}

	for _, host := range companionHosts {
		resp, err := client.Post(host+"/generate-ai", "application/json", bytes.NewBuffer(body))
		if err != nil {
			continue
		}
		respBytes, err := io.ReadAll(resp.Body)
		resp.Body.Close()
		if err != nil {
			continue
		}
		var res struct {
			Success          bool   `json:"success"`
			GeneratedContent string `json:"generated_content"`
			Error            string `json:"error"`
		}
		if err := json.Unmarshal(respBytes, &res); err == nil && res.Success && res.GeneratedContent != "" {
			return res.GeneratedContent, nil
		}
	}
	return "", fmt.Errorf("companion generate-ai unreachable")
}


