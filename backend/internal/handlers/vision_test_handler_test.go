package handlers

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/gofiber/fiber/v2"
)

func createTinyPNGBytes(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 4, 4))
	img.Set(1, 1, color.RGBA{R: 120, G: 180, B: 220, A: 255})
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestEnhanceVisionImageRoutesTextLLMAndFallsBackToSupportedImageModel(t *testing.T) {
	pngBytes := createTinyPNGBytes(t)
	pngB64 := base64.StdEncoding.EncodeToString(pngBytes)

	var mu sync.Mutex
	var chatModelsCalled []string
	var editsModelsCalled []string

	mockProvider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == "GET" && r.URL.Path == "/v1/models":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"data":[{"id":"claude-opus-4-8"},{"id":"gpt-6.2-astra"},{"id":"gpt-image-1"}]}`))
		case r.Method == "POST" && r.URL.Path == "/v1/chat/completions":
			bodyBytes, _ := io.ReadAll(r.Body)
			var req struct {
				Model string `json:"model"`
			}
			_ = json.Unmarshal(bodyBytes, &req)
			mu.Lock()
			chatModelsCalled = append(chatModelsCalled, req.Model)
			mu.Unlock()
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"Bright modern condo living room, crisp natural sunlight, balanced interior HDR"}}]}`))
		case r.Method == "POST" && r.URL.Path == "/v1/images/edits":
			if err := r.ParseMultipartForm(10 << 20); err != nil {
				w.WriteHeader(http.StatusBadRequest)
				return
			}
			model := r.FormValue("model")
			mu.Lock()
			editsModelsCalled = append(editsModelsCalled, model)
			mu.Unlock()
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"data":[{"b64_json":"` + pngB64 + `"}]}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer mockProvider.Close()

	app := fiber.New()
	app.Post("/enhance", EnhanceVisionImage)

	dataURI := "data:image/png;base64," + pngB64
	payload := map[string]interface{}{
		"test_run_id":         "TEST-ROUTING-1",
		"image_url":           dataURI,
		"provider":            "custom_openai",
		"model":               "claude-opus-4-8",
		"api_key":             "sk-test-routing-key-1",
		"base_url":            mockProvider.URL + "/v1",
		"prompt_instructions": "Make the room bright and crisp",
	}
	rawPayload, _ := json.Marshal(payload)

	req := httptest.NewRequest("POST", "/enhance", bytes.NewReader(rawPayload))
	req.Header.Set("Content-Type", "application/json")
	resp, err := app.Test(req, -1)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()

	respBytes, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 OK, got %d: %s", resp.StatusCode, string(respBytes))
	}

	var result map[string]interface{}
	if err := json.Unmarshal(respBytes, &result); err != nil {
		t.Fatal(err)
	}

	// Clean up generated test run directory
	_ = os.RemoveAll(filepath.Join(".", "storage", "uploads", "test-runs", "TEST-ROUTING-1"))

	if result["model_used"] != "gpt-image-1" {
		t.Fatalf("expected model_used 'gpt-image-1', got %v", result["model_used"])
	}
	if result["prompt_llm_used"] != "claude-opus-4-8" {
		t.Fatalf("expected prompt_llm_used 'claude-opus-4-8', got %v", result["prompt_llm_used"])
	}
	if result["fallback_used"] != true {
		t.Fatalf("expected fallback_used=true, got %v", result["fallback_used"])
	}
	if len(editsModelsCalled) != 1 || editsModelsCalled[0] != "gpt-image-1" {
		t.Fatalf("expected /images/edits to be called ONLY with 'gpt-image-1', got %v", editsModelsCalled)
	}
	if len(chatModelsCalled) == 0 || chatModelsCalled[0] != "claude-opus-4-8" {
		t.Fatalf("expected /chat/completions to be called with 'claude-opus-4-8' for prompt refinement, got %v", chatModelsCalled)
	}
}

func TestEnhanceVisionImageReturnsClearErrorWhenNoImageModelAvailable(t *testing.T) {
	pngBytes := createTinyPNGBytes(t)
	pngB64 := base64.StdEncoding.EncodeToString(pngBytes)

	var editsHits int
	mockTextOnlyProvider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/v1/models" {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"data":[{"id":"claude-opus-4-8"},{"id":"gpt-6.2-astra"}]}`))
			return
		}
		if strings.Contains(r.URL.Path, "images/edits") {
			editsHits++
		}
		w.WriteHeader(http.StatusBadRequest)
	}))
	defer mockTextOnlyProvider.Close()

	app := fiber.New()
	app.Post("/enhance", EnhanceVisionImage)

	payload := map[string]interface{}{
		"test_run_id":         "TEST-ROUTING-2",
		"image_url":           "data:image/png;base64," + pngB64,
		"provider":            "custom_openai",
		"model":               "claude-opus-4-8",
		"api_key":             "sk-test-routing-textonly",
		"base_url":            mockTextOnlyProvider.URL + "/v1",
		"prompt_instructions": "Enhance room",
	}
	rawPayload, _ := json.Marshal(payload)

	req := httptest.NewRequest("POST", "/enhance", bytes.NewReader(rawPayload))
	req.Header.Set("Content-Type", "application/json")
	resp, err := app.Test(req, -1)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()

	respBytes, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusUnprocessableEntity {
		t.Fatalf("expected 422 Unprocessable Entity when provider has 0 image models, got %d: %s", resp.StatusCode, string(respBytes))
	}
	if editsHits != 0 {
		t.Fatalf("expected 0 /images/edits requests for text-only provider, got %d", editsHits)
	}

	var result map[string]interface{}
	_ = json.Unmarshal(respBytes, &result)
	if result["code"] != "NO_COMPATIBLE_IMAGE_MODEL" {
		t.Fatalf("expected code NO_COMPATIBLE_IMAGE_MODEL, got %v", result["code"])
	}
	msg, _ := result["message"].(string)
	if !strings.Contains(msg, "claude-opus-4-8") || !strings.Contains(msg, "0 compatible image generation models") {
		t.Fatalf("unexpected error message: %q", msg)
	}
}
