package services

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
)

func TestImageVsTextModelClassification(t *testing.T) {
	textLLMs := []string{
		"claude-opus-4-8",
		"claude-sonnet-5",
		"claude-haiku-5-5",
		"gpt-4o",
		"gpt-4.1",
		"gpt-5.6-luna",
		"gpt-6.2-astra",
		"gemini-2.5-flash",
		"gemini-2.5-pro",
		"deepseek-chat",
		"qwen-2.5-72b",
		"o3-mini",
	}
	for _, id := range textLLMs {
		if IsImageGenerationModelID(id) {
			t.Fatalf("expected %q NOT to be classified as image generation model", id)
		}
		if !IsTextLLMModelID(id) {
			t.Fatalf("expected %q to be classified as Text LLM", id)
		}
	}

	imageModels := []string{
		"gpt-image-1",
		"gpt-image-1.5",
		"dall-e-3",
		"flux-pro",
		"flux-kontext-max",
		"runware:101@1",
		"google:nano-banana@2.1",
		"gemini-2.5-flash-image",
		"gpt-4o-image",
		"qwen-image",
		"seedream-3.0",
		"sora_image",
	}
	for _, id := range imageModels {
		if !IsImageGenerationModelID(id) {
			t.Fatalf("expected %q to be classified as image generation model", id)
		}
		if IsTextLLMModelID(id) {
			t.Fatalf("expected %q NOT to be classified as Text LLM", id)
		}
	}
}

func TestCustomOpenAIRejectsTextLLMWithoutCallingImagesEdits(t *testing.T) {
	var hits int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&hits, 1)
		w.WriteHeader(http.StatusBadRequest)
	}))
	defer srv.Close()

	// Create tiny PNG input file
	tmpDir := t.TempDir()
	inPath := filepath.Join(tmpDir, "in.png")
	outPath := filepath.Join(tmpDir, "out.png")
	img := image.NewRGBA(image.Rect(0, 0, 2, 2))
	img.Set(0, 0, color.RGBA{R: 200, G: 100, B: 50, A: 255})
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(inPath, buf.Bytes(), 0644); err != nil {
		t.Fatal(err)
	}

	svc := NewOpenAIService()
	_, err := svc.EnhancePropertyImageWithCustomOpenAI(
		context.Background(),
		[]string{inPath},
		srv.URL+"/v1",
		"test-key",
		"claude-opus-4-8",
		"Enhance warm lighting",
		outPath,
	)
	if err == nil {
		t.Fatalf("expected error when calling EnhancePropertyImageWithCustomOpenAI with claude-opus-4-8")
	}
	if got := atomic.LoadInt32(&hits); got != 0 {
		t.Fatalf("expected 0 HTTP calls to /images/edits for Text LLM claude-opus-4-8, got %d", got)
	}
}
