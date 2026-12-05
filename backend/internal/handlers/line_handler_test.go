package handlers

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v2"
	"github.com/zinwaishine/estate-automate/backend/internal/database"
	"github.com/zinwaishine/estate-automate/backend/internal/middleware"
	"github.com/zinwaishine/estate-automate/backend/internal/models"
	"github.com/zinwaishine/estate-automate/backend/internal/utils"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestLineHandlers_AuthRequiredAndTokenMasked(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatalf("sqlite open failed: %v", err)
	}
	if err := db.AutoMigrate(&models.LineProfile{}, &models.LineSendLog{}); err != nil {
		t.Fatalf("auto migrate failed: %v", err)
	}
	database.DB = db

	app := fiber.New()
	lineRoutes := app.Group("/api/line", middleware.Protected())
	lineRoutes.Get("/profiles", ListLineProfiles)
	lineRoutes.Post("/profiles", CreateLineProfile)

	// 1. Unauthenticated request must return 401
	unauthReq := httptest.NewRequest("GET", "/api/line/profiles", nil)
	unauthResp, err := app.Test(unauthReq)
	if err != nil {
		t.Fatalf("unauth request failed: %v", err)
	}
	if unauthResp.StatusCode != 401 {
		t.Fatalf("expected 401 for unauthenticated request, got %d", unauthResp.StatusCode)
	}

	// 2. Authenticated create & list must never expose raw channel access token
	jwtToken, err := utils.GenerateToken(1, "admin@estate.com", models.RoleAdmin)
	if err != nil {
		t.Fatalf("GenerateToken failed: %v", err)
	}

	secretTok := "raw-line-channel-secret-ABC123"
	payloadBytes, _ := json.Marshal(map[string]interface{}{
		"profile_name":         "Test LINE OA",
		"group_id":             "C77eb31e448df16b9ff58e2f433c4fe25",
		"channel_access_token": secretTok,
	})
	createReq := httptest.NewRequest("POST", "/api/line/profiles", bytes.NewBuffer(payloadBytes))
	createReq.Header.Set("Content-Type", "application/json")
	createReq.Header.Set("Authorization", "Bearer "+jwtToken)

	createResp, err := app.Test(createReq)
	if err != nil {
		t.Fatalf("create request failed: %v", err)
	}
	if createResp.StatusCode != 201 {
		t.Fatalf("expected 201 on profile create, got %d", createResp.StatusCode)
	}
	createBody, _ := io.ReadAll(createResp.Body)
	if strings.Contains(string(createBody), secretTok) {
		t.Fatalf("raw channel access token leaked in create response!")
	}

	listReq := httptest.NewRequest("GET", "/api/line/profiles", nil)
	listReq.Header.Set("Authorization", "Bearer "+jwtToken)
	listResp, err := app.Test(listReq)
	if err != nil {
		t.Fatalf("list request failed: %v", err)
	}
	if listResp.StatusCode != 200 {
		t.Fatalf("expected 200 on list, got %d", listResp.StatusCode)
	}
	listBody, _ := io.ReadAll(listResp.Body)
	if strings.Contains(string(listBody), secretTok) {
		t.Fatalf("raw channel access token leaked in list response!")
	}
	if !strings.Contains(string(listBody), "••••C123") {
		t.Fatalf("expected masked hint ••••C123 in response, got %s", string(listBody))
	}
}
