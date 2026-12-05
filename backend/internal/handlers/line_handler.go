package handlers

import (
	"encoding/base64"
	"fmt"
	"io"
	"strconv"
	"strings"

	"github.com/gofiber/fiber/v2"
	"github.com/zinwaishine/estate-automate/backend/internal/services"
)

// ListLineProfiles returns all configured LINE Official Account & group profiles (tokens masked).
func ListLineProfiles(c *fiber.Ctx) error {
	profiles, envInfo, err := services.GetLineService().ListProfiles()
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"success": false,
			"error":   err.Error(),
		})
	}
	return c.JSON(fiber.Map{
		"success":  true,
		"profiles": profiles,
		"env":      envInfo,
	})
}

// CreateLineProfile creates a new saved LINE profile with AES-256-GCM encrypted token storage.
func CreateLineProfile(c *fiber.Ctx) error {
	var input services.LineProfileInput
	if err := c.BodyParser(&input); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   "Invalid request payload: " + err.Error(),
		})
	}

	dto, err := services.GetLineService().CreateProfile(input)
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   err.Error(),
		})
	}
	return c.Status(fiber.StatusCreated).JSON(fiber.Map{
		"success": true,
		"profile": dto,
	})
}

// UpdateLineProfile updates a LINE profile or replaces its encrypted Channel Access Token.
func UpdateLineProfile(c *fiber.Ctx) error {
	id, err := strconv.ParseUint(c.Params("id"), 10, 64)
	if err != nil || id == 0 {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   "Invalid profile ID",
		})
	}

	var input services.LineProfileInput
	if err := c.BodyParser(&input); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   "Invalid request payload: " + err.Error(),
		})
	}

	dto, err := services.GetLineService().UpdateProfile(uint(id), input)
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   err.Error(),
		})
	}
	return c.JSON(fiber.Map{
		"success": true,
		"profile": dto,
	})
}

// SetDefaultLineProfile switches the active default LINE connection profile.
func SetDefaultLineProfile(c *fiber.Ctx) error {
	id, err := strconv.ParseUint(c.Params("id"), 10, 64)
	if err != nil || id == 0 {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   "Invalid profile ID",
		})
	}

	dto, err := services.GetLineService().SetDefaultProfile(uint(id))
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   err.Error(),
		})
	}
	return c.JSON(fiber.Map{
		"success": true,
		"profile": dto,
	})
}

// DeleteLineProfile removes a saved LINE connection profile.
func DeleteLineProfile(c *fiber.Ctx) error {
	id, err := strconv.ParseUint(c.Params("id"), 10, 64)
	if err != nil || id == 0 {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   "Invalid profile ID",
		})
	}

	if err := services.GetLineService().DeleteProfile(uint(id)); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   err.Error(),
		})
	}
	return c.JSON(fiber.Map{
		"success": true,
	})
}

// TestLineConnection verifies bot token via LINE /v2/bot/info, checks group summary, and optionally sends a test push.
func TestLineConnection(c *fiber.Ctx) error {
	var req services.LineTestRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   "Invalid request payload: " + err.Error(),
		})
	}

	res, err := services.GetLineService().TestConnection(c.Context(), req)
	if err != nil {
		status := fiber.StatusBadRequest
		if res != nil && res.HTTPStatus >= 400 && res.HTTPStatus < 600 {
			status = res.HTTPStatus
		}
		return c.Status(status).JSON(res)
	}
	return c.JSON(res)
}

// PushLineMessage hosts/validates any local/data/Canva image assets onto HTTPS and sends a LINE push message.
func PushLineMessage(c *fiber.Ctx) error {
	var req services.LinePushRequest
	if err := c.BodyParser(&req); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   "Invalid request payload: " + err.Error(),
		})
	}

	res, err := services.GetLineService().PushMessage(c.Context(), req)
	if err != nil {
		status := fiber.StatusBadRequest
		if res != nil && res.HTTPStatus >= 400 && res.HTTPStatus < 600 {
			status = res.HTTPStatus
		}
		return c.Status(status).JSON(res)
	}
	return c.JSON(res)
}

// UploadLineMedia resolves/uploads an image file, data URI, or Canva/remote reference to a public HTTPS URL.
func UploadLineMedia(c *fiber.Ctx) error {
	svc := services.GetLineService()
	validateReachable := c.Query("validate", "true") != "false"

	contentType := strings.ToLower(c.Get("Content-Type"))
	if strings.Contains(contentType, "multipart/form-data") {
		fileHeader, err := c.FormFile("file")
		if err != nil {
			return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
				"success": false,
				"error":   "Missing multipart field 'file'",
			})
		}
		f, err := fileHeader.Open()
		if err != nil {
			return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
				"success": false,
				"error":   err.Error(),
			})
		}
		defer f.Close()
		bytes, err := io.ReadAll(io.LimitReader(f, services.LineMaxImageBytes*2))
		if err != nil {
			return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
				"success": false,
				"error":   err.Error(),
			})
		}

		// Encode as data URI briefly so ResolveAndHostImage normalizes format and hosts cleanly
		mime := "image/jpeg"
		lowerName := strings.ToLower(fileHeader.Filename)
		if strings.HasSuffix(lowerName, ".png") {
			mime = "image/png"
		}
		_ = mime
		publicURL, hostErr := svc.ResolveAndHostImage(c.Context(), buildDataURIHint(bytes, mime), validateReachable)
		if hostErr != nil {
			return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
				"success": false,
				"error":   hostErr.Error(),
			})
		}
		return c.JSON(fiber.Map{
			"success": true,
			"url":     publicURL,
		})
	}

	var body struct {
		SourceURL         string `json:"source_url"`
		DataURI           string `json:"data_uri"`
		ValidateReachable *bool  `json:"validate_reachability"`
	}
	if err := c.BodyParser(&body); err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   "Invalid JSON payload",
		})
	}
	if body.ValidateReachable != nil {
		validateReachable = *body.ValidateReachable
	}
	input := strings.TrimSpace(body.DataURI)
	if input == "" {
		input = strings.TrimSpace(body.SourceURL)
	}
	if input == "" {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   "Provide source_url or data_uri",
		})
	}

	publicURL, err := svc.ResolveAndHostImage(c.Context(), input, validateReachable)
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{
			"success": false,
			"error":   err.Error(),
		})
	}
	return c.JSON(fiber.Map{
		"success": true,
		"url":     publicURL,
	})
}

// ListLineLogs returns recent LINE push logs filtered optionally by node_id.
func ListLineLogs(c *fiber.Ctx) error {
	nodeID := c.Query("node_id")
	limit, _ := strconv.Atoi(c.Query("limit", "25"))
	logs, err := services.GetLineService().ListLogs(nodeID, limit)
	if err != nil {
		return c.Status(fiber.StatusInternalServerError).JSON(fiber.Map{
			"success": false,
			"error":   err.Error(),
		})
	}
	return c.JSON(fiber.Map{
		"success": true,
		"logs":    logs,
	})
}

func buildDataURIHint(raw []byte, mime string) string {
	// Direct base64 encoding handled by decodeDataURIImage -> normalizeImageBytesForLine
	return fmt.Sprintf("data:%s;base64,%s", mime, base64.StdEncoding.EncodeToString(raw))
}
