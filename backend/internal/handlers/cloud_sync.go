package handlers

import (
	"bytes"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
)

// mirrorJSONToCloudTarget asynchronously pushes local JSON saves (workflows, prompts, crop formats)
// to the remote VPS API when CLOUD_SYNC_TARGET_URL is configured on the local desktop machine.
func mirrorJSONToCloudTarget(c *fiber.Ctx, apiPath string, rawJSON []byte) {
	if c != nil && c.Get("X-Cloud-Sync") == "1" {
		return
	}
	target := strings.TrimRight(strings.TrimSpace(os.Getenv("CLOUD_SYNC_TARGET_URL")), "/")
	if target == "" || len(rawJSON) == 0 {
		return
	}
	payloadCopy := append([]byte(nil), rawJSON...)
	fullURL := target + apiPath
	go func() {
		client := &http.Client{Timeout: 30 * time.Second}
		req, err := http.NewRequest(http.MethodPost, fullURL, bytes.NewReader(payloadCopy))
		if err != nil {
			log.Printf("[CLOUD SYNC] Failed creating request for %s: %v", fullURL, err)
			return
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Cloud-Sync", "1")
		resp, err := client.Do(req)
		if err != nil {
			log.Printf("[CLOUD SYNC] Push to %s failed: %v", fullURL, err)
			return
		}
		_ = resp.Body.Close()
		log.Printf("[CLOUD SYNC] Mirrored %s (%d bytes) -> HTTP %d", apiPath, len(payloadCopy), resp.StatusCode)
	}()
}
