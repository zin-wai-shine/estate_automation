package handlers

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/gofiber/fiber/v2"
)

var contractStoreMutex sync.Mutex

// ContractStorePayload persists user contract drafts and reusable default templates on disk.
type ContractStorePayload struct {
	DefaultTemplateID string            `json:"defaultTemplateId,omitempty"`
	Contracts         []json.RawMessage `json:"contracts"`
	Templates         []json.RawMessage `json:"templates"`
	UpdatedAt         int64             `json:"updatedAt"`
}

func getContractStorePath() string {
	dataDir := os.Getenv("DATA_DIR")
	if dataDir == "" {
		dataDir = "data"
	}
	_ = os.MkdirAll(dataDir, 0755)
	return filepath.Join(dataDir, "contracts_store.json")
}

func readContractStoreUnlocked() ContractStorePayload {
	path := getContractStorePath()
	empty := ContractStorePayload{
		Contracts: []json.RawMessage{},
		Templates: []json.RawMessage{},
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return empty
	}
	var payload ContractStorePayload
	if err := json.Unmarshal(data, &payload); err != nil {
		return empty
	}
	if payload.Contracts == nil {
		payload.Contracts = []json.RawMessage{}
	}
	if payload.Templates == nil {
		payload.Templates = []json.RawMessage{}
	}
	return payload
}

func writeContractStoreUnlocked(payload ContractStorePayload) error {
	path := getContractStorePath()
	payload.UpdatedAt = time.Now().UnixMilli()
	data, err := json.MarshalIndent(payload, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, data, 0644)
}

func extractJSONID(raw json.RawMessage) string {
	var probe struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(raw, &probe)
	return probe.ID
}

// GetContractWorkspace returns all persisted contract drafts and templates.
func GetContractWorkspace(c *fiber.Ctx) error {
	contractStoreMutex.Lock()
	defer contractStoreMutex.Unlock()

	store := readContractStoreUnlocked()
	return c.JSON(fiber.Map{
		"success":           true,
		"defaultTemplateId": store.DefaultTemplateID,
		"contracts":         store.Contracts,
		"templates":         store.Templates,
		"updatedAt":         store.UpdatedAt,
	})
}

// UpsertContractDraft creates or updates a contract draft by id.
func UpsertContractDraft(c *fiber.Ctx) error {
	var raw json.RawMessage
	if err := json.Unmarshal(c.Body(), &raw); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "Invalid contract payload"})
	}
	id := extractJSONID(raw)
	if id == "" {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "Contract id is required"})
	}

	contractStoreMutex.Lock()
	defer contractStoreMutex.Unlock()

	store := readContractStoreUnlocked()
	replaced := false
	for i, existing := range store.Contracts {
		if extractJSONID(existing) == id {
			store.Contracts[i] = raw
			replaced = true
			break
		}
	}
	if !replaced {
		store.Contracts = append([]json.RawMessage{raw}, store.Contracts...)
	}

	if err := writeContractStoreUnlocked(store); err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": "Failed to save contract"})
	}

	return c.JSON(fiber.Map{
		"success":   true,
		"contract":  raw,
		"updatedAt": store.UpdatedAt,
	})
}

// DeleteContractDraft removes a contract draft by id.
func DeleteContractDraft(c *fiber.Ctx) error {
	id := c.Params("id")
	if id == "" {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "Missing contract id"})
	}

	contractStoreMutex.Lock()
	defer contractStoreMutex.Unlock()

	store := readContractStoreUnlocked()
	filtered := make([]json.RawMessage, 0, len(store.Contracts))
	for _, existing := range store.Contracts {
		if extractJSONID(existing) != id {
			filtered = append(filtered, existing)
		}
	}
	store.Contracts = filtered

	if err := writeContractStoreUnlocked(store); err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": "Failed to delete contract"})
	}
	return c.JSON(fiber.Map{"success": true})
}

// UpsertContractTemplate creates or updates a default contract template.
func UpsertContractTemplate(c *fiber.Ctx) error {
	var body struct {
		Template      json.RawMessage `json:"template"`
		SetAsDefault  bool            `json:"setAsDefault"`
	}
	if err := c.BodyParser(&body); err != nil || len(body.Template) == 0 {
		// Also accept raw template JSON directly
		var raw json.RawMessage
		if err := json.Unmarshal(c.Body(), &raw); err != nil {
			return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "Invalid template payload"})
		}
		body.Template = raw
	}

	id := extractJSONID(body.Template)
	if id == "" {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "Template id is required"})
	}

	contractStoreMutex.Lock()
	defer contractStoreMutex.Unlock()

	store := readContractStoreUnlocked()
	replaced := false
	for i, existing := range store.Templates {
		if extractJSONID(existing) == id {
			store.Templates[i] = body.Template
			replaced = true
			break
		}
	}
	if !replaced {
		store.Templates = append([]json.RawMessage{body.Template}, store.Templates...)
	}
	if body.SetAsDefault {
		store.DefaultTemplateID = id
	}

	if err := writeContractStoreUnlocked(store); err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": "Failed to save template"})
	}

	return c.JSON(fiber.Map{
		"success":           true,
		"defaultTemplateId": store.DefaultTemplateID,
		"templates":         store.Templates,
	})
}

// SetDefaultContractTemplate sets the default template id for new contracts.
func SetDefaultContractTemplate(c *fiber.Ctx) error {
	var body struct {
		TemplateID string `json:"templateId"`
	}
	if err := c.BodyParser(&body); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "Invalid request"})
	}

	contractStoreMutex.Lock()
	defer contractStoreMutex.Unlock()

	store := readContractStoreUnlocked()
	store.DefaultTemplateID = body.TemplateID
	if err := writeContractStoreUnlocked(store); err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": "Failed to update default template"})
	}
	return c.JSON(fiber.Map{"success": true, "defaultTemplateId": store.DefaultTemplateID})
}

// DeleteContractTemplate deletes a saved contract template by id.
func DeleteContractTemplate(c *fiber.Ctx) error {
	id := c.Params("id")
	if id == "" {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error": "Missing template id"})
	}

	contractStoreMutex.Lock()
	defer contractStoreMutex.Unlock()

	store := readContractStoreUnlocked()
	filtered := make([]json.RawMessage, 0, len(store.Templates))
	for _, existing := range store.Templates {
		if extractJSONID(existing) != id {
			filtered = append(filtered, existing)
		}
	}
	store.Templates = filtered
	if store.DefaultTemplateID == id {
		store.DefaultTemplateID = ""
	}

	if err := writeContractStoreUnlocked(store); err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{"error": "Failed to delete template"})
	}
	return c.JSON(fiber.Map{"success": true, "defaultTemplateId": store.DefaultTemplateID})
}
