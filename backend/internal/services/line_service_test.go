package services

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"bytes"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/zinwaishine/estate-automate/backend/internal/database"
	"github.com/zinwaishine/estate-automate/backend/internal/models"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func setupTestLineDB(t *testing.T) {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatalf("failed opening in-memory sqlite: %v", err)
	}
	if err := db.AutoMigrate(&models.LineProfile{}, &models.LineSendLog{}); err != nil {
		t.Fatalf("failed migrating test models: %v", err)
	}
	database.DB = db
}

func makeTinyPNGBytes(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 4, 4))
	img.Set(1, 1, color.RGBA{R: 6, G: 199, B: 85, A: 255})
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("failed encoding test png: %v", err)
	}
	return buf.Bytes()
}

func TestLineService_ProfilesEncryptionAndFallback(t *testing.T) {
	setupTestLineDB(t)
	t.Setenv("LINE_CHANNEL_ACCESS_TOKEN", "env-secret-token-1234")
	t.Setenv("LINE_GROUP_ID", DefaultLineGroupID)

	svc := &LineService{
		lineClient:   http.DefaultClient,
		mediaClient:  http.DefaultClient,
		pushEndpoint: DefaultLinePushEndpoint,
		infoEndpoint: DefaultLineBotInfoEndpoint,
		storageDir:   t.TempDir(),
	}

	profiles, envInfo, err := svc.ListProfiles()
	if err != nil {
		t.Fatalf("ListProfiles failed: %v", err)
	}
	if len(profiles) != 1 {
		t.Fatalf("expected 1 seeded default profile, got %d", len(profiles))
	}
	if profiles[0].GroupID != DefaultLineGroupID {
		t.Fatalf("expected seeded groupId %s, got %s", DefaultLineGroupID, profiles[0].GroupID)
	}
	if profiles[0].TokenHint != "••••1234" {
		t.Fatalf("expected masked token hint, got %s", profiles[0].TokenHint)
	}
	if envInfo["has_env_token"] != true {
		t.Fatalf("expected env fallback metadata to show has_env_token=true")
	}

	// Create second profile with its own encrypted token and set as default
	isDef := true
	created, err := svc.CreateProfile(LineProfileInput{
		ProfileName:        "Second OA",
		OfficialAccount:    "Second (@999test)",
		GroupID:            "C99999999999999999999999999999999",
		ChannelAccessToken: "second-account-token-9876",
		IsDefault:          &isDef,
	})
	if err != nil {
		t.Fatalf("CreateProfile failed: %v", err)
	}
	if created.TokenHint != "••••9876" || !created.IsDefault || created.TokenSource != "profile" {
		t.Fatalf("unexpected created profile DTO: %+v", created)
	}

	// Verify DB actually stores ciphertext, never plaintext
	var rawRow models.LineProfile
	if err := database.DB.First(&rawRow, created.ID).Error; err != nil {
		t.Fatalf("failed reading DB row: %v", err)
	}
	if strings.Contains(rawRow.EncryptedChannelAccessToken, "second-account-token-9876") {
		t.Fatalf("plaintext token was persisted unencrypted!")
	}
	if !strings.HasPrefix(rawRow.EncryptedChannelAccessToken, encryptedTokenPrefix) {
		t.Fatalf("expected encrypted token prefix, got %q", rawRow.EncryptedChannelAccessToken)
	}

	// Switch default back to profile 1 and verify override resolution
	if _, err := svc.SetDefaultProfile(profiles[0].ID); err != nil {
		t.Fatalf("SetDefaultProfile failed: %v", err)
	}
	credsDefault, err := svc.resolveCredentials(0, "", "", "")
	if err != nil || credsDefault.GroupID != DefaultLineGroupID || credsDefault.Token != "env-secret-token-1234" {
		t.Fatalf("default credential resolution mismatch: %+v err=%v", credsDefault, err)
	}
	credsSecond, err := svc.resolveCredentials(created.ID, "", "Coverride123", "override-tok-5555")
	if err != nil || credsSecond.GroupID != "Coverride123" || credsSecond.Token != "override-tok-5555" || credsSecond.TokenSource != "override" {
		t.Fatalf("override credential resolution mismatch: %+v err=%v", credsSecond, err)
	}
}

func TestLineService_PushPayloadStructureAndOverrides(t *testing.T) {
	setupTestLineDB(t)
	t.Setenv("LINE_CHANNEL_ACCESS_TOKEN", "live-test-token-7788")
	t.Setenv("LINE_GROUP_ID", DefaultLineGroupID)

	pngBytes := makeTinyPNGBytes(t)
	httpsServer := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodGet {
			_, _ = w.Write(pngBytes)
		}
	}))
	defer httpsServer.Close()

	var capturedAuth string
	var capturedCT string
	var capturedPayload LinePushPayload

	lineMock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		capturedAuth = r.Header.Get("Authorization")
		capturedCT = r.Header.Get("Content-Type")
		_ = json.NewDecoder(r.Body).Decode(&capturedPayload)
		w.Header().Set("X-Line-Request-Id", "req-line-123")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"sentMessages":[{"id":"1","quoteToken":"qt"}]}`))
	}))
	defer lineMock.Close()

	svc := &LineService{
		lineClient:   lineMock.Client(),
		mediaClient:  httpsServer.Client(),
		pushEndpoint: lineMock.URL,
		infoEndpoint: DefaultLineBotInfoEndpoint,
		storageDir:   t.TempDir(),
	}
	t.Setenv("LINE_PUBLIC_MEDIA_BASE_URL", httpsServer.URL)

	// Test 1: Text + Images push using default seeded profile
	res, err := svc.PushMessage(context.Background(), LinePushRequest{
		NodeID:    "ai-box-line-send-1",
		NodeTitle: "LINE Send",
		Text:      "Luxury 1-Bed Condo Ashton Asoke",
		Images: []string{
			httpsServer.URL + "/photo1.png",
			httpsServer.URL + "/photo2.png",
			httpsServer.URL + "/photo3.png",
			httpsServer.URL + "/photo4.png",
			httpsServer.URL + "/photo5.png", // should be capped cleanly to stay within 5 total messages!
		},
	})
	if err != nil {
		t.Fatalf("PushMessage failed: %v", err)
	}
	if !res.Success || res.HTTPStatus != 200 || res.MessageCount != 5 || res.DroppedImageCount != 1 {
		t.Fatalf("unexpected push result: %+v", res)
	}
	if capturedAuth != "Bearer live-test-token-7788" || capturedCT != "application/json" {
		t.Fatalf("unexpected headers: auth=%q ct=%q", capturedAuth, capturedCT)
	}
	if capturedPayload.To != DefaultLineGroupID {
		t.Fatalf("expected target group %s, got %s", DefaultLineGroupID, capturedPayload.To)
	}
	if len(capturedPayload.Messages) != 5 || capturedPayload.Messages[0].Type != "text" || capturedPayload.Messages[1].Type != "image" {
		t.Fatalf("unexpected LINE payload messages: %+v", capturedPayload.Messages)
	}
	if capturedPayload.Messages[1].OriginalContentURL != httpsServer.URL+"/photo1.png" ||
		capturedPayload.Messages[1].PreviewImageURL != httpsServer.URL+"/photo1.png" {
		t.Fatalf("image URLs mismatch: %+v", capturedPayload.Messages[1])
	}

	// Verify log stored safely
	logs, err := svc.ListLogs("ai-box-line-send-1", 10)
	if err != nil || len(logs) != 1 || logs[0].LineRequestID != "req-line-123" {
		t.Fatalf("expected persisted push log, got logs=%+v err=%v", logs, err)
	}

	// Verify Canva HTML without export fails cleanly without leaking token
	badRes, badErr := svc.PushMessage(context.Background(), LinePushRequest{
		NodeID:        "ai-box-line-send-1",
		Text:          "",
		OverrideToken: "super-secret-override-token-xyz",
		Images:        []string{"http://localhost:8085/storage/nonexistent.png"},
	})
	if badErr == nil || badRes.Success {
		t.Fatalf("expected error for missing local file")
	}
	if strings.Contains(badErr.Error(), "super-secret-override-token-xyz") {
		t.Fatalf("error leaked raw override token: %s", badErr.Error())
	}

	// Verify data URI decoding & hosting into storageDir
	dataURI := "data:image/png;base64," + base64.StdEncoding.EncodeToString(pngBytes)
	t.Setenv("LINE_PUBLIC_MEDIA_BASE_URL", httpsServer.URL)
	hostedURL, hostErr := svc.ResolveAndHostImage(context.Background(), dataURI, true)
	if hostErr != nil || !strings.HasPrefix(hostedURL, httpsServer.URL+"/storage/uploads/line-media/") {
		t.Fatalf("expected hosted HTTPS URL from data URI, got url=%q err=%v", hostedURL, hostErr)
	}
}

func TestLineService_LinkSupportAndCardModes(t *testing.T) {
	setupTestLineDB(t)
	t.Setenv("LINE_CHANNEL_ACCESS_TOKEN", "live-test-token-links")
	t.Setenv("LINE_GROUP_ID", DefaultLineGroupID)

	pngBytes := makeTinyPNGBytes(t)
	httpsServer := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodGet {
			_, _ = w.Write(pngBytes)
		}
	}))
	defer httpsServer.Close()

	var capturedPayload LinePushPayload
	lineMock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewDecoder(r.Body).Decode(&capturedPayload)
		w.Header().Set("X-Line-Request-Id", "req-link-test-1")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"sentMessages":[{"id":"1"}]}`))
	}))
	defer lineMock.Close()

	svc := &LineService{
		lineClient:   lineMock.Client(),
		mediaClient:  httpsServer.Client(),
		pushEndpoint: lineMock.URL,
		infoEndpoint: DefaultLineBotInfoEndpoint,
		storageDir:   t.TempDir(),
	}
	t.Setenv("LINE_PUBLIC_MEDIA_BASE_URL", httpsServer.URL)

	albumURL := "https://drive.google.com/drive/folders/abc123?usp=sharing"

	// 1. Append link in text mode + 5 images -> 1 text (with preserved URL) + 4 images = 5 total messages
	longBody := strings.Repeat("A", 4980)
	resAppend, err := svc.PushMessage(context.Background(), LinePushRequest{
		NodeID:    "ai-box-line-link-1",
		NodeTitle: "LINE Send",
		Text:      longBody,
		LinkURL:   albumURL,
		LinkLabel: "Full Photos / Details:",
		LinkMode:  LineLinkModeAppendText,
		Images: []string{
			httpsServer.URL + "/1.png",
			httpsServer.URL + "/2.png",
			httpsServer.URL + "/3.png",
			httpsServer.URL + "/4.png",
			httpsServer.URL + "/5.png",
		},
	})
	if err != nil {
		t.Fatalf("append_text push failed: %v", err)
	}
	if resAppend.MessageCount != 5 || resAppend.DroppedImageCount != 1 {
		t.Fatalf("unexpected append_text counts: %+v", resAppend)
	}
	if len(capturedPayload.Messages) != 5 || capturedPayload.Messages[0].Type != "text" {
		t.Fatalf("expected 5 messages starting with text, got %+v", capturedPayload.Messages)
	}
	if !strings.Contains(capturedPayload.Messages[0].Text, "Full Photos / Details: "+albumURL) {
		t.Fatalf("expected full link preserved cleanly in text message, got tail=%q", capturedPayload.Messages[0].Text[len(capturedPayload.Messages[0].Text)-80:])
	}
	if len([]rune(capturedPayload.Messages[0].Text)) > LineMaxTextLength {
		t.Fatalf("text exceeded LINE 5000 char limit: %d", len([]rune(capturedPayload.Messages[0].Text)))
	}

	// 2. Flex link card mode + 4 images -> reserves 1 slot for Flex card => 1 text + 3 images + 1 flex = 5 messages
	resFlex, err := svc.PushMessage(context.Background(), LinePushRequest{
		NodeID:    "ai-box-line-link-2",
		Text:      "Regent Home Bangna · 11,000 THB",
		LinkURL:   albumURL,
		LinkLabel: "View Full Album",
		LinkMode:  LineLinkModeFlexCard,
		Images: []string{
			httpsServer.URL + "/1.png",
			httpsServer.URL + "/2.png",
			httpsServer.URL + "/3.png",
			httpsServer.URL + "/4.png",
		},
	})
	if err != nil {
		t.Fatalf("flex_card push failed: %v", err)
	}
	if resFlex.MessageCount != 5 || resFlex.DroppedImageCount != 1 || resFlex.LinkMode != LineLinkModeFlexCard {
		t.Fatalf("unexpected flex_card result: %+v", resFlex)
	}
	if capturedPayload.To != DefaultLineGroupID || len(capturedPayload.Messages) != 5 {
		t.Fatalf("unexpected flex payload count/to: to=%s count=%d", capturedPayload.To, len(capturedPayload.Messages))
	}
	lastMsg := capturedPayload.Messages[4]
	if lastMsg.Type != "flex" || lastMsg.AltText == "" || lastMsg.Contents == nil {
		t.Fatalf("expected valid flex card at messages[4], got %+v", lastMsg)
	}

	// 3. Template URI button mode with long button label -> truncated <= 20 chars
	resTpl, err := svc.PushMessage(context.Background(), LinePushRequest{
		NodeID:    "ai-box-line-link-3",
		Text:      "Check this property",
		LinkURL:   albumURL,
		LinkLabel: "Very Long Full Photos & Details Button Label",
		LinkMode:  LineLinkModeTemplateButton,
		Images:    []string{httpsServer.URL + "/1.png"},
	})
	if err != nil {
		t.Fatalf("template_button push failed: %v", err)
	}
	if resTpl.MessageCount != 3 || capturedPayload.Messages[2].Type != "template" {
		t.Fatalf("expected 3 messages ending with template, got %+v", capturedPayload.Messages)
	}
	tplMap := capturedPayload.Messages[2].Template.(map[string]interface{})
	actions := tplMap["actions"].([]interface{})
	act0 := actions[0].(map[string]interface{})
	if len([]rune(act0["label"].(string))) > 20 || act0["uri"] != albumURL {
		t.Fatalf("unexpected template action: %+v", act0)
	}

	// 4. Reject invalid / non-HTTP(S) link and http:// in Flex card mode without leaking token
	if _, badErr := svc.PushMessage(context.Background(), LinePushRequest{
		Text:          "Hello",
		LinkURL:       "javascript:alert(1)",
		LinkMode:      LineLinkModeAppendText,
		OverrideToken: "secret-tok-link-999",
	}); badErr == nil || strings.Contains(badErr.Error(), "secret-tok-link-999") {
		t.Fatalf("expected rejection for non-http URL without token leak, got %v", badErr)
	}
	if _, badFlexErr := svc.PushMessage(context.Background(), LinePushRequest{
		Text:     "Hello",
		LinkURL:  "http://example.com/album",
		LinkMode: LineLinkModeFlexCard,
	}); badFlexErr == nil {
		t.Fatalf("expected rejection for http:// in flex_card mode (requires https://)")
	}
}
