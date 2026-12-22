package handlers

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/gofiber/fiber/v2"
)

var aiModelsConfigMu sync.Mutex

func getAIModelsConfigFilePath() string {
	dataDir := os.Getenv("DATA_DIR")
	if dataDir == "" {
		dataDir = "./data"
	}
	_ = os.MkdirAll(dataDir, 0755)
	return filepath.Join(dataDir, "ai_models_config.json")
}

// GetAIModelsConfig retrieves synced AI providers, API keys, custom models, routing, and execution history.
func GetAIModelsConfig(c *fiber.Ctx) error {
	aiModelsConfigMu.Lock()
	defer aiModelsConfigMu.Unlock()

	filePath := getAIModelsConfigFilePath()
	if _, err := os.Stat(filePath); os.IsNotExist(err) {
		return c.JSON(fiber.Map{
			"has_saved_config": false,
		})
	}

	raw, err := os.ReadFile(filePath)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": "Failed to read AI models config",
		})
	}

	var parsed map[string]interface{}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": "Failed to parse AI models config",
		})
	}

	parsed["has_saved_config"] = true
	return c.JSON(parsed)
}

// SaveAIModelsConfig persists AI providers, API keys, custom models, routing, and execution history on the server
// and mirrors to CLOUD_SYNC_TARGET_URL when saved locally.
func SaveAIModelsConfig(c *fiber.Ctx) error {
	aiModelsConfigMu.Lock()
	defer aiModelsConfigMu.Unlock()

	rawBody := c.Body()
	var parsed map[string]interface{}
	if err := json.Unmarshal(rawBody, &parsed); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"status":  "error",
			"message": "Invalid JSON payload",
		})
	}

	parsed["has_saved_config"] = true
	parsed["updated_at"] = time.Now().UTC().Format(time.RFC3339)

	pretty, err := json.MarshalIndent(parsed, "", "  ")
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": "Failed to serialize AI models config",
		})
	}

	if err := os.WriteFile(getAIModelsConfigFilePath(), pretty, 0600); err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"status":  "error",
			"message": "Failed to save AI models config",
		})
	}

	mirrorJSONToCloudTarget(c, "/api/ai-models/config", rawBody)

	return c.JSON(fiber.Map{
		"status":           "success",
		"has_saved_config": true,
	})
}
