package services

import (
	"bytes"
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"log"
	"math/big"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// GoogleServiceAccountKey models the Google Cloud service account JSON file.
type GoogleServiceAccountKey struct {
	Type                    string `json:"type"`
	ProjectID               string `json:"project_id"`
	PrivateKeyID            string `json:"private_key_id"`
	PrivateKey              string `json:"private_key"`
	ClientEmail             string `json:"client_email"`
	ClientID                string `json:"client_id"`
	AuthURI                 string `json:"auth_uri"`
	TokenURI                string `json:"token_uri"`
	AuthProviderX509CertURL string `json:"auth_provider_x509_cert_url"`
	ClientX509CertURL       string `json:"client_x509_cert_url"`
}

// GoogleSheetsService handles authentication and operations with Google Sheets API v4.
type GoogleSheetsService struct {
	cachedToken      string
	tokenExpiry      time.Time
	cachedDriveToken string
	driveTokenExpiry time.Time
	mu               sync.RWMutex
	credentialsPath  string
}

var (
	sheetsServiceInstance *GoogleSheetsService
	sheetsServiceOnce     sync.Once
)

// NewGoogleSheetsService returns the singleton GoogleSheetsService instance.
func NewGoogleSheetsService() *GoogleSheetsService {
	sheetsServiceOnce.Do(func() {
		// Look for service account in standard locations
		paths := []string{
			"backend/data/google_service_account.json",
			"data/google_service_account.json",
			"/app/data/google_service_account.json",
		}
		var validPath string
		for _, p := range paths {
			if _, err := os.Stat(p); err == nil {
				validPath = p
				break
			}
		}
		if validPath == "" {
			validPath = "backend/data/google_service_account.json"
		}
		sheetsServiceInstance = &GoogleSheetsService{
			credentialsPath: validPath,
		}
	})
	return sheetsServiceInstance
}

// ExtractSpreadsheetID parses a raw URL or ID to return the clean Google Spreadsheet ID.
func ExtractSpreadsheetID(rawInput string) string {
	rawInput = strings.TrimSpace(rawInput)
	if rawInput == "" {
		return ""
	}
	// Regex matching /d/([a-zA-Z0-9-_]+)
	re := regexp.MustCompile(`/d/([a-zA-Z0-9-_]+)`)
	matches := re.FindStringSubmatch(rawInput)
	if len(matches) > 1 {
		return matches[1]
	}
	// Fallback: check if the string itself is a valid spreadsheet ID (letters, numbers, hyphens, underscores)
	if regexp.MustCompile(`^[a-zA-Z0-9-_]{20,}$`).MatchString(rawInput) {
		return rawInput
	}
	return rawInput
}

// ExtractSheetGID parses the numeric gid parameter (tab ID) from a Google Sheets URL.
// Returns -1 if no gid is present.
func ExtractSheetGID(rawInput string) int {
	rawInput = strings.TrimSpace(rawInput)
	if rawInput == "" {
		return -1
	}
	re := regexp.MustCompile(`[?&#]gid=([0-9]+)`)
	matches := re.FindStringSubmatch(rawInput)
	if len(matches) > 1 {
		if id, err := strconv.Atoi(matches[1]); err == nil {
			return id
		}
	}
	return -1
}

// LoadCredentials loads the service account key from disk or environment.
func (s *GoogleSheetsService) LoadCredentials() (*GoogleServiceAccountKey, error) {
	// First check environment variable override
	if envCreds := os.Getenv("GOOGLE_SERVICE_ACCOUNT_JSON"); envCreds != "" {
		var creds GoogleServiceAccountKey
		if err := json.Unmarshal([]byte(envCreds), &creds); err == nil && creds.PrivateKey != "" {
			return &creds, nil
		}
	}

	// Read file from disk
	data, err := os.ReadFile(s.credentialsPath)
	if err != nil {
		// Try alternative root directory paths
		altPaths := []string{
			"data/google_service_account.json",
			"/app/data/google_service_account.json",
			filepath.Join(os.Getenv("HOME"), ".gemini/google_service_account.json"),
		}
		for _, alt := range altPaths {
			if d, e := os.ReadFile(alt); e == nil {
				data = d
				err = nil
				s.credentialsPath = alt
				break
			}
		}
		if err != nil {
			return nil, fmt.Errorf("google service account file not found: %w", err)
		}
	}

	var creds GoogleServiceAccountKey
	if err := json.Unmarshal(data, &creds); err != nil {
		return nil, fmt.Errorf("invalid google service account JSON: %w", err)
	}

	if creds.PrivateKey == "" || creds.ClientEmail == "" {
		return nil, fmt.Errorf("service account missing private_key or client_email")
	}

	return &creds, nil
}

// base64UrlEncode encodes bytes to base64url without padding.
func base64UrlEncode(data []byte) string {
	return base64.RawURLEncoding.EncodeToString(data)
}

// generateTokenForCreds signs a JWT and exchanges it for an OAuth2 access token with Google.
func (s *GoogleSheetsService) generateTokenForCreds(ctx context.Context, creds *GoogleServiceAccountKey) (string, error) {
	return s.generateTokenForCredsWithScope(ctx, creds, "https://www.googleapis.com/auth/spreadsheets")
}

// GetDriveReadOnlyToken returns a cached OAuth2 token with drive.readonly scope.
func (s *GoogleSheetsService) GetDriveReadOnlyToken(ctx context.Context) (string, error) {
	s.mu.RLock()
	if s.cachedDriveToken != "" && time.Now().Before(s.driveTokenExpiry.Add(-2*time.Minute)) {
		tok := s.cachedDriveToken
		s.mu.RUnlock()
		return tok, nil
	}
	s.mu.RUnlock()

	creds, err := s.LoadCredentials()
	if err != nil {
		return "", err
	}
	tok, err := s.generateTokenForCredsWithScope(ctx, creds, "https://www.googleapis.com/auth/drive.readonly")
	if err != nil {
		return "", err
	}
	s.mu.Lock()
	s.cachedDriveToken = tok
	s.driveTokenExpiry = time.Now().Add(55 * time.Minute)
	s.mu.Unlock()
	return tok, nil
}

func (s *GoogleSheetsService) generateTokenForCredsWithScope(ctx context.Context, creds *GoogleServiceAccountKey, scope string) (string, error) {
	now := time.Now().Unix()
	exp := now + 3600 // 1 hour validity

	// Construct JWT Header & Claims
	headerJSON := `{"alg":"RS256","typ":"JWT"}`
	claims := map[string]interface{}{
		"iss":   creds.ClientEmail,
		"scope": scope,
		"aud":   "https://oauth2.googleapis.com/token",
		"exp":   exp,
		"iat":   now,
	}
	claimsJSON, err := json.Marshal(claims)
	if err != nil {
		return "", fmt.Errorf("failed to marshal JWT claims: %w", err)
	}

	signingInput := fmt.Sprintf("%s.%s", base64UrlEncode([]byte(headerJSON)), base64UrlEncode(claimsJSON))

	// Parse RSA Private Key
	block, _ := pem.Decode([]byte(creds.PrivateKey))
	if block == nil {
		return "", fmt.Errorf("failed to decode PEM block containing private key")
	}

	var parsedKey *rsa.PrivateKey
	if key, err := x509.ParsePKCS8PrivateKey(block.Bytes); err == nil {
		var ok bool
		parsedKey, ok = key.(*rsa.PrivateKey)
		if !ok {
			return "", fmt.Errorf("PKCS8 key is not RSA")
		}
	} else if key, err := x509.ParsePKCS1PrivateKey(block.Bytes); err == nil {
		parsedKey = key
	} else {
		return "", fmt.Errorf("failed to parse private key: %w", err)
	}

	// Sign with SHA-256
	hashed := sha256.Sum256([]byte(signingInput))
	signature, err := rsa.SignPKCS1v15(rand.Reader, parsedKey, crypto.SHA256, hashed[:])
	if err != nil {
		return "", fmt.Errorf("failed to sign JWT: %w", err)
	}

	signedJWT := fmt.Sprintf("%s.%s", signingInput, base64UrlEncode(signature))

	// Exchange JWT for access token at oauth2.googleapis.com
	tokenURL := creds.TokenURI
	if tokenURL == "" {
		tokenURL = "https://oauth2.googleapis.com/token"
	}

	formValues := url.Values{}
	formValues.Set("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer")
	formValues.Set("assertion", signedJWT)

	req, err := http.NewRequestWithContext(ctx, "POST", tokenURL, strings.NewReader(formValues.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("failed to post token request to google: %w", err)
	}
	defer resp.Body.Close()

	bodyBytes, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("google token exchange failed (HTTP %d): %s", resp.StatusCode, string(bodyBytes))
	}

	var tokenResp struct {
		AccessToken string `json:"access_token"`
		ExpiresIn   int    `json:"expires_in"`
		TokenType   string `json:"token_type"`
	}
	if err := json.Unmarshal(bodyBytes, &tokenResp); err != nil {
		return "", fmt.Errorf("failed to parse google token response: %w", err)
	}

	return tokenResp.AccessToken, nil
}

// GetTokenAndCreds returns an OAuth2 token and client email, checking custom credentials JSON first.
func (s *GoogleSheetsService) GetTokenAndCreds(ctx context.Context, customCredsJSON string) (string, string, error) {
	if strings.TrimSpace(customCredsJSON) != "" {
		var creds GoogleServiceAccountKey
		if err := json.Unmarshal([]byte(customCredsJSON), &creds); err != nil {
			return "", "", fmt.Errorf("invalid custom service account JSON: %w", err)
		}
		if creds.PrivateKey == "" || creds.ClientEmail == "" {
			return "", "", fmt.Errorf("uploaded service account JSON is missing client_email or private_key")
		}
		token, err := s.generateTokenForCreds(ctx, &creds)
		if err != nil {
			return "", "", err
		}
		return token, creds.ClientEmail, nil
	}

	token, err := s.GetAccessToken(ctx)
	if err != nil {
		return "", "", err
	}
	creds, _ := s.LoadCredentials()
	serviceEmail := ""
	if creds != nil {
		serviceEmail = creds.ClientEmail
	}
	return token, serviceEmail, nil
}

// GetAccessToken generates an OAuth2 access token for Google Sheets API using RS256 JWT.
func (s *GoogleSheetsService) GetAccessToken(ctx context.Context) (string, error) {
	s.mu.RLock()
	if s.cachedToken != "" && time.Now().Before(s.tokenExpiry.Add(-2*time.Minute)) {
		token := s.cachedToken
		s.mu.RUnlock()
		return token, nil
	}
	s.mu.RUnlock()

	s.mu.Lock()
	defer s.mu.Unlock()

	// Double check under write lock
	if s.cachedToken != "" && time.Now().Before(s.tokenExpiry.Add(-2*time.Minute)) {
		return s.cachedToken, nil
	}

	creds, err := s.LoadCredentials()
	if err != nil {
		return "", err
	}

	token, err := s.generateTokenForCreds(ctx, creds)
	if err != nil {
		return "", err
	}

	s.cachedToken = token
	s.tokenExpiry = time.Now().Add(45 * time.Minute)
	return s.cachedToken, nil
}

// invalidateCachedToken clears any cached Sheets OAuth2 token (e.g. after 401 UNAUTHENTICATED / host sleep drift).
func (s *GoogleSheetsService) invalidateCachedToken() {
	s.mu.Lock()
	s.cachedToken = ""
	s.tokenExpiry = time.Time{}
	s.mu.Unlock()
}

// doSheetsRequest executes an authenticated Google Sheets HTTP request and automatically refreshes/retries once on 401.
func (s *GoogleSheetsService) doSheetsRequest(
	ctx context.Context,
	customCredsJSON string,
	method string,
	apiURL string,
	bodyBytes []byte,
	timeout time.Duration,
) (int, []byte, string, error) {
	token, serviceEmail, err := s.GetTokenAndCreds(ctx, customCredsJSON)
	if err != nil {
		return 0, nil, "", fmt.Errorf("authentication error: %w", err)
	}

	client := &http.Client{Timeout: timeout}
	execOnce := func(tok string) (int, []byte, error) {
		var bodyReader io.Reader
		if len(bodyBytes) > 0 {
			bodyReader = bytes.NewReader(bodyBytes)
		}
		req, err := http.NewRequestWithContext(ctx, method, apiURL, bodyReader)
		if err != nil {
			return 0, nil, err
		}
		req.Header.Set("Authorization", "Bearer "+tok)
		if len(bodyBytes) > 0 {
			req.Header.Set("Content-Type", "application/json")
		}
		resp, err := client.Do(req)
		if err != nil {
			return 0, nil, err
		}
		defer resp.Body.Close()
		respBytes, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, respBytes, nil
	}

	status, respBytes, err := execOnce(token)
	if err != nil {
		return 0, nil, serviceEmail, err
	}
	if status == http.StatusUnauthorized {
		s.invalidateCachedToken()
		freshToken, freshEmail, refreshErr := s.GetTokenAndCreds(ctx, customCredsJSON)
		if refreshErr == nil && freshToken != "" {
			if freshEmail != "" {
				serviceEmail = freshEmail
			}
			token = freshToken
			status, respBytes, err = execOnce(token)
			if err != nil {
				return 0, nil, serviceEmail, err
			}
		}
	}
	return status, respBytes, serviceEmail, nil
}

// SheetMetadata represents high-level info and extracted column headers from a spreadsheet.
type SheetMetadata struct {
	SpreadsheetID    string   `json:"spreadsheet_id"`
	SpreadsheetTitle string   `json:"spreadsheet_title"`
	SheetName        string   `json:"sheet_name"`
	SheetID          int      `json:"sheet_id"`
	Headers          []string `json:"headers"`
	RowCount         int      `json:"row_count"`
	ColumnCount      int      `json:"column_count"`
	ServiceAccount   string   `json:"service_account"`
}

// LoadHeaders retrieves the sheet metadata and Row 1 column headers.
func (s *GoogleSheetsService) LoadHeaders(ctx context.Context, spreadsheetInput string, sheetNameOpt string, customCredsJSON string) (*SheetMetadata, error) {
	spreadsheetID := ExtractSpreadsheetID(spreadsheetInput)
	if spreadsheetID == "" {
		return nil, fmt.Errorf("invalid spreadsheet URL or ID provided")
	}

	// Fetch spreadsheet metadata with grid data
	apiURL := fmt.Sprintf("https://sheets.googleapis.com/v4/spreadsheets/%s?includeGridData=true", spreadsheetID)
	statusCode, bodyBytes, serviceEmail, err := s.doSheetsRequest(ctx, customCredsJSON, "GET", apiURL, nil, 15*time.Second)
	if err != nil {
		return nil, fmt.Errorf("failed to fetch spreadsheet from Google Sheets API: %w", err)
	}
	if statusCode != http.StatusOK {
		var gErr struct {
			Error struct {
				Code    int    `json:"code"`
				Message string `json:"message"`
				Status  string `json:"status"`
			} `json:"error"`
		}
		_ = json.Unmarshal(bodyBytes, &gErr)
		if gErr.Error.Message != "" {
			return nil, fmt.Errorf("Google Sheets API error: %s (Status: %s)", gErr.Error.Message, gErr.Error.Status)
		}
		return nil, fmt.Errorf("Google Sheets API error (HTTP %d): %s", statusCode, string(bodyBytes))
	}

	var sheetResp struct {
		Properties struct {
			Title string `json:"title"`
		} `json:"properties"`
		Sheets []struct {
			Properties struct {
				SheetID int    `json:"sheetId"`
				Title   string `json:"title"`
				Grid    struct {
					RowCount    int `json:"rowCount"`
					ColumnCount int `json:"columnCount"`
				} `json:"gridProperties"`
			} `json:"properties"`
			Data []struct {
				RowData []struct {
					Values []struct {
						FormattedValue string `json:"formattedValue"`
						UserEntered    struct {
							StringValue string `json:"stringValue"`
						} `json:"userEnteredValue"`
					} `json:"values"`
				} `json:"rowData"`
			} `json:"data"`
		} `json:"sheets"`
	}

	if err := json.Unmarshal(bodyBytes, &sheetResp); err != nil {
		return nil, fmt.Errorf("failed to parse Google Sheets response: %w", err)
	}

	if len(sheetResp.Sheets) == 0 {
		return nil, fmt.Errorf("spreadsheet contains no sheets")
	}

	// Target sheet resolution: explicit sheetNameOpt always overrides URL gid; otherwise match URL gid then first sheet
	targetGID := ExtractSheetGID(spreadsheetInput)
	targetSheetIndex := -1
	cleanSheetName := strings.TrimSpace(sheetNameOpt)

	if cleanSheetName != "" {
		for i, sh := range sheetResp.Sheets {
			if strings.EqualFold(strings.TrimSpace(sh.Properties.Title), cleanSheetName) {
				targetSheetIndex = i
				break
			}
		}
	}

	if targetSheetIndex < 0 && targetGID >= 0 {
		for i, sh := range sheetResp.Sheets {
			if sh.Properties.SheetID == targetGID {
				targetSheetIndex = i
				break
			}
		}
	}

	if targetSheetIndex < 0 {
		targetSheetIndex = 0
	}

	chosenSheet := sheetResp.Sheets[targetSheetIndex]
	headers := []string{}

	if len(chosenSheet.Data) > 0 && len(chosenSheet.Data[0].RowData) > 0 {
		firstRow := chosenSheet.Data[0].RowData[0].Values
		rawHeaders := make([]string, len(firstRow))
		lastNonEmpty := -1
		for idx, v := range firstRow {
			val := strings.TrimSpace(v.FormattedValue)
			if val == "" {
				val = strings.TrimSpace(v.UserEntered.StringValue)
			}
			rawHeaders[idx] = val
			if val != "" {
				lastNonEmpty = idx
			}
		}
		if lastNonEmpty >= 0 {
			headers = rawHeaders[:lastNonEmpty+1]
		}
	}

	return &SheetMetadata{
		SpreadsheetID:    spreadsheetID,
		SpreadsheetTitle: sheetResp.Properties.Title,
		SheetName:        chosenSheet.Properties.Title,
		SheetID:          chosenSheet.Properties.SheetID,
		Headers:          headers,
		RowCount:         chosenSheet.Properties.Grid.RowCount,
		ColumnCount:      chosenSheet.Properties.Grid.ColumnCount,
		ServiceAccount:   serviceEmail,
	}, nil
}

// AppendRow appends a slice of values to the specified sheet.
func (s *GoogleSheetsService) AppendRow(ctx context.Context, spreadsheetInput string, sheetNameOpt string, values []interface{}, customCredsJSON string) (map[string]interface{}, error) {
	spreadsheetID := ExtractSpreadsheetID(spreadsheetInput)
	if spreadsheetID == "" {
		return nil, fmt.Errorf("invalid spreadsheet URL or ID provided")
	}

	token, _, err := s.GetTokenAndCreds(ctx, customCredsJSON)
	if err != nil {
		return nil, fmt.Errorf("authentication error: %w", err)
	}

	targetGID := ExtractSheetGID(spreadsheetInput)
	sheetName := "Sheet1"
	if sheetNameOpt != "" {
		sheetName = sheetNameOpt
	}

	var sheetMeta *SheetMetadata
	// If GID is present in URL or sheet name not explicit, resolve sheet metadata
	if targetGID >= 0 || sheetNameOpt == "" {
		meta, err := s.LoadHeaders(ctx, spreadsheetInput, sheetNameOpt, customCredsJSON)
		if err == nil && meta != nil {
			sheetMeta = meta
			if meta.SheetName != "" {
				sheetName = meta.SheetName
			}
		}
	} else {
		meta, err := s.LoadHeaders(ctx, spreadsheetInput, sheetName, customCredsJSON)
		if err == nil && meta != nil {
			sheetMeta = meta
		}
	}

	// Range to append to
	var escapedSheet string
	if strings.Contains(sheetName, " ") || strings.Contains(sheetName, "-") || strings.Contains(sheetName, "'") {
		cleanName := strings.ReplaceAll(sheetName, "'", "''")
		escapedSheet = url.PathEscape(fmt.Sprintf("'%s'", cleanName))
	} else {
		escapedSheet = url.PathEscape(sheetName)
	}
	// Use insertDataOption=OVERWRITE to fill empty rows cleanly without copying header format
	apiURL := fmt.Sprintf("https://sheets.googleapis.com/v4/spreadsheets/%s/values/%s!A1:append?valueInputOption=USER_ENTERED&insertDataOption=OVERWRITE", spreadsheetID, escapedSheet)

	payload := map[string]interface{}{
		"majorDimension": "ROWS",
		"values": [][]interface{}{
			values,
		},
	}

	payloadBytes, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	statusCode, bodyBytes, _, err := s.doSheetsRequest(ctx, customCredsJSON, "POST", apiURL, payloadBytes, 15*time.Second)
	if err != nil {
		return nil, fmt.Errorf("failed to execute append request: %w", err)
	}
	if statusCode != http.StatusOK {
		return nil, fmt.Errorf("Google Sheets append failed (HTTP %d): %s", statusCode, string(bodyBytes))
	}

	if freshToken, _, _ := s.GetTokenAndCreds(ctx, customCredsJSON); freshToken != "" {
		token = freshToken
	}

	var appendResult map[string]interface{}
	if err := json.Unmarshal(bodyBytes, &appendResult); err != nil {
		return nil, err
	}

	// Format the newly appended row(s) to guarantee pure white background and normal (non-bold, non-italic) font.
	sheetID := int64(0)
	if targetGID >= 0 {
		sheetID = int64(targetGID)
	}
	numCols := len(values)
	if sheetMeta != nil {
		sheetID = int64(sheetMeta.SheetID)
		if int(sheetMeta.ColumnCount) > numCols {
			numCols = int(sheetMeta.ColumnCount)
		}
	}

	startRowIdx, endRowIdx := -1, -1
	if updates, ok := appendResult["updates"].(map[string]interface{}); ok {
		if updatedRange, ok := updates["updatedRange"].(string); ok {
			startRowIdx, endRowIdx = parseRowIndicesFromRange(updatedRange)
		}
	}

	if startRowIdx >= 1 && endRowIdx >= startRowIdx {
		_ = s.FormatRowsSimple(ctx, spreadsheetID, sheetID, startRowIdx, endRowIdx, numCols, token)
	}

	return appendResult, nil
}

// FormatRowsSimple formats a row range to pure white background (#ffffff) and normal (non-bold, non-italic) text.
func (s *GoogleSheetsService) FormatRowsSimple(ctx context.Context, spreadsheetID string, sheetID int64, startRowIndex, endRowIndex, numCols int, token string) error {
	batchURL := fmt.Sprintf("https://sheets.googleapis.com/v4/spreadsheets/%s:batchUpdate", spreadsheetID)

	gridRange := map[string]interface{}{
		"sheetId":          sheetID,
		"startRowIndex":    startRowIndex,
		"endRowIndex":      endRowIndex,
		"startColumnIndex": 0,
	}
	if numCols > 0 {
		gridRange["endColumnIndex"] = numCols
	}

	reqPayload := map[string]interface{}{
		"requests": []map[string]interface{}{
			{
				"repeatCell": map[string]interface{}{
					"range": gridRange,
					"cell": map[string]interface{}{
						"userEnteredFormat": map[string]interface{}{
							"backgroundColor": map[string]interface{}{
								"red":   1.0,
								"green": 1.0,
								"blue":  1.0,
							},
							"textFormat": map[string]interface{}{
								"bold":   false,
								"italic": false,
							},
						},
					},
					"fields": "userEnteredFormat(backgroundColor,textFormat.bold,textFormat.italic)",
				},
			},
		},
	}

	body, err := json.Marshal(reqPayload)
	if err != nil {
		return err
	}

	req, err := http.NewRequestWithContext(ctx, "POST", batchURL, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	return nil
}

// DeleteRow deletes a row from the specified sheet using deleteDimension batchUpdate.
// It can delete by explicit 0-indexed startRowIndex, or by searching for listingCode, or by deleting the last data row.
func (s *GoogleSheetsService) DeleteRow(ctx context.Context, spreadsheetInput string, sheetNameOpt string, targetRowIndex int, listingCode string, customCredsJSON string) (map[string]interface{}, error) {
	spreadsheetID := ExtractSpreadsheetID(spreadsheetInput)
	if spreadsheetID == "" {
		return nil, fmt.Errorf("invalid spreadsheet URL or ID provided")
	}

	token, _, err := s.GetTokenAndCreds(ctx, customCredsJSON)
	if err != nil {
		return nil, fmt.Errorf("authentication error: %w", err)
	}

	meta, err := s.LoadHeaders(ctx, spreadsheetInput, sheetNameOpt, customCredsJSON)
	if err != nil {
		return nil, fmt.Errorf("failed to load sheet metadata: %w", err)
	}

	sheetID := int64(meta.SheetID)
	sheetName := meta.SheetName

	rowIndexToDelete := -1

	// If explicit 0-indexed row index is provided (>= 1, as row 0 is header)
	if targetRowIndex >= 1 {
		rowIndexToDelete = targetRowIndex
	} else if strings.TrimSpace(listingCode) != "" {
		// Search for listingCode in the sheet values
		var escapedSheet string
		if strings.Contains(sheetName, " ") || strings.Contains(sheetName, "-") || strings.Contains(sheetName, "'") {
			cleanName := strings.ReplaceAll(sheetName, "'", "''")
			escapedSheet = url.PathEscape(fmt.Sprintf("'%s'", cleanName))
		} else {
			escapedSheet = url.PathEscape(sheetName)
		}

		readURL := fmt.Sprintf("https://sheets.googleapis.com/v4/spreadsheets/%s/values/%s!A:Z", spreadsheetID, escapedSheet)
		if stCode, rBytes, _, rErr := s.doSheetsRequest(ctx, customCredsJSON, "GET", readURL, nil, 15*time.Second); rErr == nil && stCode == http.StatusOK {
			var valuesResp struct {
				Values [][]interface{} `json:"values"`
			}
			if err := json.Unmarshal(rBytes, &valuesResp); err == nil {
				cleanTargetCode := strings.TrimSpace(strings.ToUpper(listingCode))
				for rIdx := len(valuesResp.Values) - 1; rIdx >= 1; rIdx-- {
					row := valuesResp.Values[rIdx]
					for _, cell := range row {
						cellStr := strings.TrimSpace(strings.ToUpper(fmt.Sprintf("%v", cell)))
						if cellStr == cleanTargetCode || (len(cleanTargetCode) >= 5 && strings.Contains(cellStr, cleanTargetCode)) {
							rowIndexToDelete = rIdx
							break
						}
					}
					if rowIndexToDelete >= 0 {
						break
					}
				}
			}
		}
	}

	// If still not resolved, find the last row with data
	if rowIndexToDelete < 1 {
		var escapedSheet string
		if strings.Contains(sheetName, " ") || strings.Contains(sheetName, "-") || strings.Contains(sheetName, "'") {
			cleanName := strings.ReplaceAll(sheetName, "'", "''")
			escapedSheet = url.PathEscape(fmt.Sprintf("'%s'", cleanName))
		} else {
			escapedSheet = url.PathEscape(sheetName)
		}
		readURL := fmt.Sprintf("https://sheets.googleapis.com/v4/spreadsheets/%s/values/%s!A:A", spreadsheetID, escapedSheet)
		if stCode, rBytes, _, rErr := s.doSheetsRequest(ctx, customCredsJSON, "GET", readURL, nil, 15*time.Second); rErr == nil && stCode == http.StatusOK {
			var valuesResp struct {
				Values [][]interface{} `json:"values"`
			}
			if err := json.Unmarshal(rBytes, &valuesResp); err == nil {
				if len(valuesResp.Values) > 1 {
					rowIndexToDelete = len(valuesResp.Values) - 1
				}
			}
		}
	}

	if rowIndexToDelete < 1 {
		return nil, fmt.Errorf("could not find a data row to delete (row must be > 1 to preserve headers)")
	}

	// Execute deleteDimension batchUpdate
	batchURL := fmt.Sprintf("https://sheets.googleapis.com/v4/spreadsheets/%s:batchUpdate", spreadsheetID)
	reqPayload := map[string]interface{}{
		"requests": []map[string]interface{}{
			{
				"deleteDimension": map[string]interface{}{
					"range": map[string]interface{}{
						"sheetId":    sheetID,
						"dimension":  "ROWS",
						"startIndex": rowIndexToDelete,
						"endIndex":   rowIndexToDelete + 1,
					},
				},
			},
		},
	}

	body, err := json.Marshal(reqPayload)
	if err != nil {
		return nil, err
	}

	statusCode, respBody, _, err := s.doSheetsRequest(ctx, customCredsJSON, "POST", batchURL, body, 15*time.Second)
	if err != nil {
		return nil, fmt.Errorf("failed to execute row deletion: %w", err)
	}
	if statusCode != http.StatusOK {
		return nil, fmt.Errorf("Google Sheets deleteDimension failed (HTTP %d): %s", statusCode, string(respBody))
	}
	_ = token

	return map[string]interface{}{
		"success":           true,
		"deleted_row_index": rowIndexToDelete,
		"deleted_row_num":   rowIndexToDelete + 1,
		"sheet_name":        sheetName,
		"sheet_id":          sheetID,
	}, nil
}

// ColumnIndexToLetter converts a 0-based column index to an Excel/Sheets column letter (0 -> A, 1 -> B, etc.).
func ColumnIndexToLetter(colIdx int) string {
	res := ""
	temp := colIdx
	for temp >= 0 {
		res = string(rune('A'+(temp%26))) + res
		temp = temp/26 - 1
	}
	return res
}

// UpdateRow updates the values of an existing row by 0-indexed targetRowIndex (row 1 is first data row, corresponding to row 2 in Google Sheets).
func (s *GoogleSheetsService) UpdateRow(ctx context.Context, spreadsheetInput string, sheetNameOpt string, targetRowIndex int, values []interface{}, customCredsJSON string) (map[string]interface{}, error) {
	spreadsheetID := ExtractSpreadsheetID(spreadsheetInput)
	if spreadsheetID == "" {
		return nil, fmt.Errorf("invalid spreadsheet URL or ID provided")
	}

	token, _, err := s.GetTokenAndCreds(ctx, customCredsJSON)
	if err != nil {
		return nil, fmt.Errorf("authentication error: %w", err)
	}

	meta, err := s.LoadHeaders(ctx, spreadsheetInput, sheetNameOpt, customCredsJSON)
	if err != nil {
		return nil, fmt.Errorf("failed to load sheet metadata: %w", err)
	}

	sheetName := meta.SheetName
	if sheetName == "" {
		sheetName = sheetNameOpt
	}
	if sheetName == "" {
		sheetName = "Sheet1"
	}

	if targetRowIndex < 1 {
		return nil, fmt.Errorf("targetRowIndex must be >= 1 (row 0 is header)")
	}

	sheetRowNumber := targetRowIndex + 1
	endColLetter := ColumnIndexToLetter(len(values) - 1)
	if endColLetter == "" {
		endColLetter = "Z"
	}

	var escapedSheet string
	if strings.Contains(sheetName, " ") || strings.Contains(sheetName, "-") || strings.Contains(sheetName, "'") {
		cleanName := strings.ReplaceAll(sheetName, "'", "''")
		escapedSheet = fmt.Sprintf("'%s'", cleanName)
	} else {
		escapedSheet = sheetName
	}

	rangeA1 := fmt.Sprintf("%s!A%d:%s%d", escapedSheet, sheetRowNumber, endColLetter, sheetRowNumber)
	escapedRangeA1 := url.PathEscape(rangeA1)

	apiURL := fmt.Sprintf("https://sheets.googleapis.com/v4/spreadsheets/%s/values/%s?valueInputOption=USER_ENTERED", spreadsheetID, escapedRangeA1)

	payload := map[string]interface{}{
		"range":          rangeA1,
		"majorDimension": "ROWS",
		"values": [][]interface{}{
			values,
		},
	}

	payloadBytes, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	statusCode, respBytes, _, err := s.doSheetsRequest(ctx, customCredsJSON, "PUT", apiURL, payloadBytes, 15*time.Second)
	if err != nil {
		return nil, fmt.Errorf("failed to update row in Google Sheets: %w", err)
	}
	if statusCode != http.StatusOK {
		return nil, fmt.Errorf("Google Sheets API error (%d): %s", statusCode, string(respBytes))
	}
	if freshTok, _, fErr := s.GetTokenAndCreds(ctx, customCredsJSON); fErr == nil && freshTok != "" {
		token = freshTok
	}

	var updateResp map[string]interface{}
	_ = json.Unmarshal(respBytes, &updateResp)

	// Format row styling cleanly
	_ = s.FormatRowsSimple(ctx, spreadsheetID, int64(meta.SheetID), targetRowIndex, targetRowIndex+1, len(values), token)

	return map[string]interface{}{
		"success":         true,
		"spreadsheet_id":  spreadsheetID,
		"sheet_name":      sheetName,
		"updated_row_num": sheetRowNumber,
		"updated_range":   rangeA1,
		"api_response":    updateResp,
	}, nil
}

// parseRowIndicesFromRange parses 0-indexed start and end row indices from a range string like "Sheet6!A2:J2" or "'Sheet 1'!A10:H12"
func parseRowIndicesFromRange(rangeStr string) (int, int) {
	exclamationIdx := strings.LastIndex(rangeStr, "!")
	cellRange := rangeStr
	if exclamationIdx >= 0 {
		cellRange = rangeStr[exclamationIdx+1:]
	}
	parts := strings.Split(cellRange, ":")
	if len(parts) == 0 {
		return -1, -1
	}

	extractNum := func(s string) int {
		numStr := ""
		for _, r := range s {
			if r >= '0' && r <= '9' {
				numStr += string(r)
			}
		}
		if numStr == "" {
			return -1
		}
		n, _ := strconv.Atoi(numStr)
		return n
	}

	startRow := extractNum(parts[0])
	endRow := startRow
	if len(parts) > 1 {
		endRow = extractNum(parts[1])
	}

	if startRow <= 0 {
		return -1, -1
	}

	// 0-indexed GridRange: startRowIndex is startRow - 1, endRowIndex is endRow (exclusive)
	return startRow - 1, endRow
}

func cryptoRandInt(max int) int {
	if max <= 0 {
		return 0
	}
	n, err := rand.Int(rand.Reader, big.NewInt(int64(max)))
	if err != nil {
		return 0
	}
	return int(n.Int64())
}

// GenerateUniqueCode generates a unique listing code based on a pattern such as "AAA-######-AA" or "[3L]-[6D]-[2L]"
func GenerateUniqueCode(pattern string) string {
	pattern = strings.TrimSpace(pattern)
	if pattern == "" {
		pattern = "AAA-######-AA"
	}

	const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
	const digits = "0123456789"

	hasTokens := regexp.MustCompile(`(?i)[\[{](\d+)[A-Za-z#0][\]}]`).MatchString(pattern)
	result := pattern

	// Replace bracketed tokens: [3L] or {3L} (random letters)
	letterTokenRe := regexp.MustCompile(`(?i)[\[{](\d+)[LA][\]}]`)
	result = letterTokenRe.ReplaceAllStringFunc(result, func(m string) string {
		sub := letterTokenRe.FindStringSubmatch(m)
		if len(sub) > 1 {
			count, _ := strconv.Atoi(sub[1])
			if count > 0 && count <= 50 {
				var sb strings.Builder
				for i := 0; i < count; i++ {
					sb.WriteByte(letters[cryptoRandInt(len(letters))])
				}
				return sb.String()
			}
		}
		return m
	})

	// Replace bracketed tokens: [6D] or {6D} (random digits)
	digitTokenRe := regexp.MustCompile(`(?i)[\[{](\d+)[DN#0][\]}]`)
	result = digitTokenRe.ReplaceAllStringFunc(result, func(m string) string {
		sub := digitTokenRe.FindStringSubmatch(m)
		if len(sub) > 1 {
			count, _ := strconv.Atoi(sub[1])
			if count > 0 && count <= 50 {
				var sb strings.Builder
				for i := 0; i < count; i++ {
					sb.WriteByte(digits[cryptoRandInt(len(digits))])
				}
				return sb.String()
			}
		}
		return m
	})

	if !hasTokens {
		var sb strings.Builder
		for _, ch := range result {
			if ch == 'A' {
				sb.WriteByte(letters[cryptoRandInt(len(letters))])
			} else if ch == '#' {
				sb.WriteByte(digits[cryptoRandInt(len(digits))])
			} else {
				sb.WriteRune(ch)
			}
		}
		return sb.String()
	}

	return result
}

// Helper to detect if a string contains non-English/non-Latin scripts (e.g. Thai, Burmese, Chinese)
func containsNonEnglishScript(s string) bool {
	for _, r := range s {
		// Thai: 0x0E00 - 0x0E7F
		// Myanmar: 0x1000 - 0x109F
		// CJK: 0x4E00 - 0x9FFF, 0x3040 - 0x30FF
		if (r >= 0x0E00 && r <= 0x0E7F) || (r >= 0x1000 && r <= 0x109F) || (r >= 0x4E00 && r <= 0x9FFF) || (r >= 0x3040 && r <= 0x30FF) {
			return true
		}
	}
	return false
}

// heuristicMapListingData extracts listing attributes via regex when AI JSON generation fails or is truncated
func heuristicMapListingData(headers []string, rawContent, condoName, postURL, listingCode string) map[string]interface{} {
	m := make(map[string]interface{})

	// Price heuristic
	priceRe := regexp.MustCompile(`(?i)(?:price|rent|ค่าเช่า|ราคา)?\s*[:=]?\s*([1-9]\d{0,2}(?:,\d{3})+|[1-9]\d{3,5})\s*(?:thb|baht|บาท|/เดือน|/mo)?`)
	priceVal := ""
	if match := priceRe.FindStringSubmatch(rawContent); len(match) > 1 {
		priceVal = match[1] + " THB"
	}

	// Floor heuristic
	floorRe := regexp.MustCompile(`(?i)(?:floor|fl\.?|ชั้น)\s*[:=]?\s*(\d+)`)
	floorVal := ""
	if match := floorRe.FindStringSubmatch(rawContent); len(match) > 1 {
		floorVal = match[1]
	}

	// Size heuristic
	sizeRe := regexp.MustCompile(`(?i)(\d+(?:\.\d+)?)\s*(?:sq\.?m|ตร\.?ม|sqm)`)
	sizeVal := ""
	if match := sizeRe.FindStringSubmatch(rawContent); len(match) > 1 {
		sizeVal = match[1] + " Sq.m."
	}

	// Room type heuristic
	roomVal := "1 Bedroom"
	if strings.Contains(strings.ToLower(rawContent), "studio") {
		roomVal = "Studio"
	} else if match := regexp.MustCompile(`(?i)(\d+)\s*(?:bed|bedroom|ห้องนอน)`).FindStringSubmatch(rawContent); len(match) > 1 {
		roomVal = match[1] + " Bedroom"
	}

	// Transit heuristic
	btsVal := ""
	if match := regexp.MustCompile(`(?i)(?:BTS|MRT)\s+([A-Za-z\s]+)`).FindStringSubmatch(rawContent); len(match) > 0 {
		btsVal = strings.TrimSpace(match[0])
	}

	// Owner/Agent
	ownerAgent := "Agent"
	lower := strings.ToLower(rawContent)
	if strings.Contains(lower, "owner") || strings.Contains(rawContent, "เจ้าของ") {
		ownerAgent = "Owner"
	}

	// Contact info
	contactParts := []string{}
	phoneRe := regexp.MustCompile(`0\d{1,2}[-\s]?\d{3,4}[-\s]?\d{4}`)
	if phones := phoneRe.FindAllString(rawContent, 2); len(phones) > 0 {
		contactParts = append(contactParts, "Tel: "+strings.Join(phones, ", "))
	}
	lineRe := regexp.MustCompile(`(?i)(?:line|id)\s*[:=]?\s*(@?[a-zA-Z0-9._-]+)`)
	if match := lineRe.FindStringSubmatch(rawContent); len(match) > 1 {
		contactParts = append(contactParts, "Line: "+match[1])
	}
	contactVal := strings.Join(contactParts, " | ")

	for _, h := range headers {
		lowerH := strings.ToLower(strings.TrimSpace(h))
		if lowerH == "" {
			continue
		}
		switch {
		case strings.Contains(lowerH, "code"):
			m[h] = listingCode
		case strings.Contains(lowerH, "project") || strings.Contains(lowerH, "condo"):
			m[h] = condoName
		case strings.Contains(lowerH, "room") || strings.Contains(lowerH, "type") || strings.Contains(lowerH, "bed"):
			m[h] = roomVal
		case strings.Contains(lowerH, "size") || strings.Contains(lowerH, "area") || strings.Contains(lowerH, "sqm"):
			m[h] = sizeVal
		case strings.Contains(lowerH, "floor"):
			m[h] = floorVal
		case strings.Contains(lowerH, "price") || strings.Contains(lowerH, "rent"):
			m[h] = priceVal
		case strings.Contains(lowerH, "bts") || strings.Contains(lowerH, "mrt") || strings.Contains(lowerH, "transit"):
			m[h] = btsVal
		case strings.Contains(lowerH, "owner") || strings.Contains(lowerH, "agent"):
			m[h] = ownerAgent
		case lowerH == "from" || lowerH == "source" || lowerH == "lead from":
			m[h] = "Facebook"
		case strings.Contains(lowerH, "pet"):
			if strings.Contains(lower, "pet friendly") || strings.Contains(lower, "pets allowed") || strings.Contains(rawContent, "เลี้ยงสัตว์ได้") {
				m[h] = "Yes"
			} else {
				m[h] = "No"
			}
		case strings.Contains(lowerH, "contact") || strings.Contains(lowerH, "phone") || strings.Contains(lowerH, "tel"):
			m[h] = contactVal
		case strings.Contains(lowerH, "link") || strings.Contains(lowerH, "url"):
			m[h] = postURL
		default:
			m[h] = ""
		}
	}
	return m
}

// PrepareDataWithAI prompts Gemini or OpenAI to extract data matching the sheet's exact headers.
func (s *GoogleSheetsService) PrepareDataWithAI(
	ctx context.Context,
	headers []string,
	rawContent string,
	condoName string,
	images []string,
	customInstructions string,
	model string,
	provider string,
	promptTemplate string,
	postURL string,
	codeFormat string,
	autoGenerateCode bool,
	listingCode string,
) (map[string]interface{}, []interface{}, error) {
	if len(headers) == 0 {
		return nil, nil, fmt.Errorf("no headers provided to map data against")
	}

	selectedModel := strings.TrimSpace(model)
	if selectedModel == "" {
		selectedModel = "gemini-flash-latest"
	}
	selectedProvider := strings.ToLower(strings.TrimSpace(provider))
	if selectedProvider == "" {
		lowModel := strings.ToLower(selectedModel)
		if strings.HasPrefix(lowModel, "google-gemini-") ||
			strings.HasPrefix(lowModel, "openai-gpt-") ||
			strings.HasPrefix(lowModel, "anthropic-claude-") ||
			strings.HasPrefix(lowModel, "deepseek-") ||
			strings.HasPrefix(lowModel, "minimax-") ||
			strings.HasPrefix(lowModel, "qwen") ||
			strings.HasPrefix(lowModel, "xai-grok-") {
			selectedProvider = "runware_ai"
		} else if strings.HasPrefix(lowModel, "gpt-") || strings.HasPrefix(lowModel, "o1") || strings.HasPrefix(lowModel, "o3") {
			selectedProvider = "openai"
		} else {
			selectedProvider = "google_ai"
		}
	}

	nonEmptyHeaders := make([]string, 0, len(headers))
	for _, h := range headers {
		if t := strings.TrimSpace(h); t != "" {
			nonEmptyHeaders = append(nonEmptyHeaders, t)
		}
	}
	headersList := strings.Join(nonEmptyHeaders, ", ")
	templateGuidance := ""
	if strings.TrimSpace(promptTemplate) != "" {
		templateGuidance = fmt.Sprintf("\n\nCustom Prompt Instructions / Field Mapping Rules:\n%s", strings.TrimSpace(promptTemplate))
	}

	activeCodeGuidance := ""
	if strings.TrimSpace(listingCode) != "" {
		activeCodeGuidance = fmt.Sprintf("\nActive Dynamic Listing Code: \"%s\"\n(For 'Code' column or property ID, strictly use this exact code).", strings.TrimSpace(listingCode))
	}

	systemPrompt := fmt.Sprintf(`You are an expert real estate data parser and listing analyst.
Your task is to analyze the property listing content and link, then map it into a clean JSON object matching these exact spreadsheet column headers:
[%s]

Condo / Project Name (if known): "%s"
Source / Post Link (if available): "%s"
Number of Available Photos: %d%s
%s

Guidelines:
1. Return ONLY a valid, parseable JSON object where each key corresponds EXACTLY to one of the spreadsheet column headers listed above.
2. The columns are dynamic and may vary across spreadsheets. Follow the provided column names strictly.
3. If any column relates to a URL, post link, or original link (such as "Original Link", "Post Link", "Source URL", "URL", or "Link"), populate it with the provided Source / Post Link.
4. For numeric fields (price, size, rent, floor), provide clean numbers or formatted strings as appropriate.
5. For "Owner/Agent" (or similar column): Strictly output ONLY either "Owner" or "Agent" (do not include names or extra words). If the content mentions or includes "owner" (e.g. owner post, เจ้าของ, direct owner), output "Owner"; otherwise output "Agent".
6. For "Pet Allowed" (or pet policy column): Strictly output "Yes" if the listing states pets are allowed / pet-friendly, otherwise output "No".
7. Put any personal names, agent/owner names, phone numbers, Line ID, or contact details into "Contact Info" instead.
7. If an image or media column exists, put a summary or the first photo URL if available.
8. If a field cannot be determined from the listing content or link, use an empty string "" or "N/A".
9. MANDATORY 100%% ENGLISH TRANSLATION:
   - EVERY single value in the JSON output MUST be in English. ALL words, text, locations, transit stations, names, specifications, and notes MUST be in English.
   - NEVER output Thai, Myanmar, Chinese, or any non-English script anywhere in the values (except preserving the exact original web URL as-is in the link column).
   - For BTS/MRT/Transit columns: MUST translate station names to English (e.g., "BTS ปุณณวิถี" -> "BTS Punnawithi", "BTS อุดมสุข" -> "BTS Udom Suk", "MRT เพชรบุรี" -> "MRT Phetchaburi", "ใกล้ BTS ทองหล่อ" -> "Near BTS Thong Lo").
   - For Contact Info column: Translate and transliterate Thai/foreign names and words to Romanized English (e.g., "คุณ กิตติศักดิ์" -> "Khun Kittisak", "โทร" -> "Tel:", "ไลน์" -> "Line:").
   - For Project / Condo Name: Output the English project name (e.g., "Elio Del Ray", "The Sky Sukhumvit").
   - For Room Type, Floor, Price, Features: All must be English (e.g., "1 Bed", "Floor 1", "20,000 THB").
10. Do NOT include markdown blocks or any conversational text outside of the JSON object.
%s`, headersList, condoName, strings.TrimSpace(postURL), len(images), activeCodeGuidance, templateGuidance, customInstructions)

	aiSvc := NewGoogleAIService()
	var generatedJSON string
	var err error

	if selectedProvider == "runware_ai" || selectedProvider == "runware" {
		rwSvc := NewRunwareService()
		generatedJSON, err = rwSvc.GenerateTextWithRunware(systemPrompt, rawContent, "", selectedModel)
	} else if selectedProvider == "openai" {
		generatedJSON, err = aiSvc.GenerateContentWithOpenAI(systemPrompt, rawContent, "", selectedModel)
	} else {
		generatedJSON, err = aiSvc.GenerateContent(systemPrompt, rawContent, "", selectedModel)
		if err != nil {
			log.Printf("[GoogleSheets] %s mapping error: %v; trying fallback...", selectedModel, err)
			generatedJSON, err = aiSvc.GenerateContentWithOpenAI(systemPrompt, rawContent, "", "gpt-4o-mini")
		}
	}
	if err != nil {
		return nil, nil, fmt.Errorf("AI parsing failed: %w", err)
	}

	// Clean JSON markdown fences & extract valid JSON block
	cleanJSON := strings.TrimSpace(generatedJSON)
	if strings.HasPrefix(cleanJSON, "```") {
		lines := strings.Split(cleanJSON, "\n")
		if len(lines) > 2 {
			cleanJSON = strings.Join(lines[1:len(lines)-1], "\n")
		}
	}
	cleanJSON = strings.TrimSpace(cleanJSON)
	startIdx := strings.Index(cleanJSON, "{")
	endIdx := strings.LastIndex(cleanJSON, "}")
	if startIdx != -1 && endIdx != -1 && endIdx > startIdx {
		cleanJSON = cleanJSON[startIdx : endIdx+1]
	} else if startIdx != -1 && (endIdx == -1 || endIdx <= startIdx) {
		trimmed := strings.TrimRight(strings.TrimSpace(cleanJSON[startIdx:]), ", \t\r\n")
		cleanJSON = trimmed + "\n}"
	}

	var mappedData map[string]interface{}
	if err := json.Unmarshal([]byte(cleanJSON), &mappedData); err != nil {
		log.Printf("[GoogleSheets] Failed to parse AI JSON response (%v, raw: %s); attempting fallback...", err, cleanJSON)

		// 1. Try OpenAI fallback if provider was google_ai
		if selectedProvider != "openai" {
			fallbackJSON, fallbackErr := aiSvc.GenerateContentWithOpenAI(systemPrompt, rawContent, "", "gpt-4o-mini")
			if fallbackErr == nil && strings.TrimSpace(fallbackJSON) != "" {
				cf := strings.TrimSpace(fallbackJSON)
				if strings.HasPrefix(cf, "```") {
					l := strings.Split(cf, "\n")
					if len(l) > 2 {
						cf = strings.Join(l[1:len(l)-1], "\n")
					}
				}
				cf = strings.TrimSpace(cf)
				sI := strings.Index(cf, "{")
				eI := strings.LastIndex(cf, "}")
				if sI != -1 && eI != -1 && eI > sI {
					cf = cf[sI : eI+1]
				}
				_ = json.Unmarshal([]byte(cf), &mappedData)
			}
		}

		// 2. If mappedData is still empty, apply direct heuristic mapping from extracted facts
		if len(mappedData) == 0 {
			log.Printf("[GoogleSheets] AI JSON extraction unavailable; falling back to heuristic property parser")
			mappedData = heuristicMapListingData(headers, rawContent, condoName, strings.TrimSpace(postURL), strings.TrimSpace(listingCode))
		}
	}

	// Post-processing safeguard: Ensure 100% English translation on all mapped fields
	hasNonEnglish := false
	fieldsToTranslate := make(map[string]string)
	for k, v := range mappedData {
		lowerK := strings.ToLower(k)
		if strings.Contains(lowerK, "link") || strings.Contains(lowerK, "url") || strings.Contains(lowerK, "source") || lowerK == "code" {
			continue
		}
		if vStr, ok := v.(string); ok && containsNonEnglishScript(vStr) {
			hasNonEnglish = true
			fieldsToTranslate[k] = vStr
		}
	}

	if hasNonEnglish && len(fieldsToTranslate) > 0 {
		log.Printf("[GoogleSheets] Detected non-English text in %d fields, translating to English: %v", len(fieldsToTranslate), fieldsToTranslate)
		transJSONBytes, _ := json.Marshal(fieldsToTranslate)
		transPrompt := fmt.Sprintf(`You are an expert real estate translator and Romanization engine.
Translate or Romanize/transliterate ALL non-English text (Thai, Burmese, etc.) in the following JSON into clean, professional English.
Rules:
1. BTS / MRT / Transit stations MUST be translated to official English (e.g., "BTS ปุณณวิถี" -> "BTS Punnawithi", "BTS อุดมสุข" -> "BTS Udom Suk", "MRT สุขุมวิท" -> "MRT Sukhumvit", "ใกล้ BTS" -> "Near BTS").
2. Personal and contact names must be transliterated into Romanized English (e.g., "คุณ กิตติศักดิ์" -> "Khun Kittisak", "โทร" -> "Tel:", "ไลน์" -> "Line:").
3. Condo / Project names and room specs must be in clean English.
4. Return ONLY a valid JSON object with the exact same keys containing the English translations. No explanation, no markdown backticks.

Input JSON:
%s`, string(transJSONBytes))

		var transResult string
		var transErr error
		if selectedProvider == "openai" {
			transResult, transErr = aiSvc.GenerateContentWithOpenAI(transPrompt, "", "", selectedModel)
		} else {
			transResult, transErr = aiSvc.GenerateContent(transPrompt, "", "", selectedModel)
			if transErr != nil {
				transResult, transErr = aiSvc.GenerateContentWithOpenAI(transPrompt, "", "", "gpt-4o-mini")
			}
		}

		if transErr == nil {
			cleanTrans := strings.TrimSpace(transResult)
			if strings.HasPrefix(cleanTrans, "```") {
				lines := strings.Split(cleanTrans, "\n")
				if len(lines) > 2 {
					cleanTrans = strings.Join(lines[1:len(lines)-1], "\n")
				}
			}
			cleanTrans = strings.TrimSpace(cleanTrans)
			sI := strings.Index(cleanTrans, "{")
			eI := strings.LastIndex(cleanTrans, "}")
			if sI != -1 && eI != -1 && eI > sI {
				cleanTrans = cleanTrans[sI : eI+1]
			}
			var translatedFields map[string]interface{}
			if err := json.Unmarshal([]byte(cleanTrans), &translatedFields); err == nil {
				for tk, tv := range translatedFields {
					mappedData[tk] = tv
				}
				log.Printf("[GoogleSheets] Successfully translated non-English fields into English: %v", translatedFields)
			}
		} else {
			log.Printf("[GoogleSheets] Translation pass failed: %v", transErr)
		}
	}

	// Build row values strictly in the order of the headers
	rowValues := make([]interface{}, len(headers))
	trimmedPostURL := strings.TrimSpace(postURL)

	for i, header := range headers {
		trimmedHeader := strings.TrimSpace(header)
		if trimmedHeader == "" {
			rowValues[i] = ""
			continue
		}
		val, exists := mappedData[header]
		if !exists {
			// Case-insensitive lookup
			for k, v := range mappedData {
				if strings.EqualFold(strings.TrimSpace(k), trimmedHeader) {
					val = v
					exists = true
					break
				}
			}
		}

		// Safeguard for Link / URL / Source URL columns:
		// When the user specifies an Original Link / URL column, ensure it receives the exact social post link
		lowerH := strings.ToLower(trimmedHeader)
		if (strings.Contains(lowerH, "link") || strings.Contains(lowerH, "url") || strings.Contains(lowerH, "source url")) && trimmedPostURL != "" {
			valStr := ""
			if val != nil {
				valStr = strings.TrimSpace(fmt.Sprintf("%v", val))
			}
			if !exists || val == nil || valStr == "" || strings.EqualFold(valStr, "n/a") || strings.EqualFold(valStr, "null") {
				val = trimmedPostURL
				mappedData[header] = trimmedPostURL
				exists = true
			}
		}

		// Safeguard for Code column:
		// Auto-generate a dynamic unique code (e.g. AEA-123456-GE) or preserve active listing code
		if lowerH == "code" || lowerH == "listing code" || lowerH == "property code" || lowerH == "unit code" || lowerH == "id" || lowerH == "listing id" {
			valStr := ""
			if val != nil {
				valStr = strings.TrimSpace(fmt.Sprintf("%v", val))
			}
			if strings.TrimSpace(listingCode) != "" {
				val = strings.TrimSpace(listingCode)
				mappedData[header] = val
				exists = true
			} else if autoGenerateCode || !exists || val == nil || valStr == "" || strings.EqualFold(valStr, "n/a") || strings.EqualFold(valStr, "null") {
				uniqueCode := GenerateUniqueCode(codeFormat)
				val = uniqueCode
				mappedData[header] = uniqueCode
				exists = true
			}
		}

		// Safeguard for Owner / Agent column:
		// Must strictly output either "Owner" or "Agent"
		if lowerH == "owner/agent" || lowerH == "owner or agent" || lowerH == "agent/owner" || lowerH == "owner" || lowerH == "agent" || strings.Contains(lowerH, "owner") {
			valStr := ""
			if val != nil {
				valStr = strings.TrimSpace(fmt.Sprintf("%v", val))
			}
			valLower := strings.ToLower(valStr)
			contentLower := strings.ToLower(rawContent)
			if strings.Contains(valLower, "owner") || strings.Contains(contentLower, "owner") || strings.Contains(rawContent, "เจ้าของ") {
				val = "Owner"
			} else {
				val = "Agent"
			}
			mappedData[header] = val
			exists = true
		}

		// Safeguard for Pet Allowed column:
		// Must strictly output either "Yes" or "No"
		if strings.Contains(lowerH, "pet") {
			valStr := ""
			if val != nil {
				valStr = strings.TrimSpace(fmt.Sprintf("%v", val))
			}
			valLower := strings.ToLower(valStr)
			contentLower := strings.ToLower(rawContent)
			if strings.Contains(valLower, "yes") || strings.Contains(valLower, "allowed") || strings.Contains(valLower, "ok") ||
				strings.Contains(contentLower, "pet friendly") || strings.Contains(contentLower, "pets allowed") || strings.Contains(rawContent, "เลี้ยงสัตว์ได้") {
				val = "Yes"
			} else {
				val = "No"
			}
			mappedData[header] = val
			exists = true
		}

		if exists && val != nil {
			rowValues[i] = val
		} else {
			rowValues[i] = ""
		}
	}

	return mappedData, rowValues, nil
}

// FetchSheetDataResult represents full sheet rows and headers for data table view
type FetchSheetDataResult struct {
	SpreadsheetID    string     `json:"spreadsheet_id"`
	SpreadsheetTitle string     `json:"spreadsheet_title"`
	SheetName        string     `json:"sheet_name"`
	Headers          []string   `json:"headers"`
	Rows             [][]string `json:"rows"`
	TotalRows        int        `json:"total_rows"`
	StartIndex       int        `json:"start_index"`
	ServiceAccount   string     `json:"service_account"`
}

// FetchAllRows fetches the table data (Row 1 headers + all subsequent data rows)
func (s *GoogleSheetsService) FetchAllRows(ctx context.Context, spreadsheetInput string, sheetNameOpt string, customCredsJSON string, maxRows int) (*FetchSheetDataResult, error) {
	spreadsheetID := ExtractSpreadsheetID(spreadsheetInput)
	if spreadsheetID == "" {
		return nil, fmt.Errorf("invalid spreadsheet URL or ID provided")
	}

	token, serviceEmail, err := s.GetTokenAndCreds(ctx, customCredsJSON)
	if err != nil {
		return nil, fmt.Errorf("authentication error: %w", err)
	}

	// 1. Resolve sheet metadata and true sheet name
	meta, err := s.LoadHeaders(ctx, spreadsheetInput, sheetNameOpt, customCredsJSON)
	if err != nil {
		return nil, err
	}

	sheetName := meta.SheetName
	if sheetName == "" {
		sheetName = "Sheet1"
	}

	// 2. Fetch all values using Google Sheets API Values endpoint
	var escapedSheet string
	if strings.Contains(sheetName, " ") || strings.Contains(sheetName, "-") || strings.Contains(sheetName, "'") {
		cleanName := strings.ReplaceAll(sheetName, "'", "''")
		escapedSheet = url.PathEscape(fmt.Sprintf("'%s'", cleanName))
	} else {
		escapedSheet = url.PathEscape(sheetName)
	}

	apiURL := fmt.Sprintf("https://sheets.googleapis.com/v4/spreadsheets/%s/values/%s?valueRenderOption=FORMATTED_VALUE", spreadsheetID, escapedSheet)
	statusCode, bodyBytes, _, err := s.doSheetsRequest(ctx, customCredsJSON, "GET", apiURL, nil, 25*time.Second)
	if err != nil {
		return nil, fmt.Errorf("failed to fetch sheet values: %w", err)
	}
	if statusCode != http.StatusOK {
		return nil, fmt.Errorf("Google Sheets API error (%d): %s", statusCode, string(bodyBytes))
	}
	_ = token

	var valuesResp struct {
		Range  string          `json:"range"`
		Values [][]interface{} `json:"values"`
	}
	if err := json.Unmarshal(bodyBytes, &valuesResp); err != nil {
		return nil, fmt.Errorf("failed to parse Google Sheets values response: %w", err)
	}

	headers := meta.Headers
	rows := [][]string{}

	if len(valuesResp.Values) > 0 {
		// If headers from values row 0 are more complete, use them
		firstRow := valuesResp.Values[0]
		extractedHeaders := make([]string, len(firstRow))
		for i, h := range firstRow {
			extractedHeaders[i] = strings.TrimSpace(fmt.Sprintf("%v", h))
		}
		if len(extractedHeaders) > 0 {
			headers = extractedHeaders
		}

		// Subsequent rows are data
		for idx := 1; idx < len(valuesResp.Values); idx++ {
			rawRow := valuesResp.Values[idx]
			strRow := make([]string, len(headers))
			hasContent := false
			for colIdx := 0; colIdx < len(headers); colIdx++ {
				if colIdx < len(rawRow) && rawRow[colIdx] != nil {
					v := strings.TrimSpace(fmt.Sprintf("%v", rawRow[colIdx]))
					strRow[colIdx] = v
					if v != "" {
						hasContent = true
					}
				} else {
					strRow[colIdx] = ""
				}
			}
			if hasContent {
				rows = append(rows, strRow)
			}
		}
	}

	totalRows := len(rows)
	startIndex := 0
	if maxRows > 0 && totalRows > maxRows {
		startIndex = totalRows - maxRows
		rows = rows[startIndex:]
	}

	return &FetchSheetDataResult{
		SpreadsheetID:    meta.SpreadsheetID,
		SpreadsheetTitle: meta.SpreadsheetTitle,
		SheetName:        meta.SheetName,
		Headers:          headers,
		Rows:             rows,
		TotalRows:        totalRows,
		StartIndex:       startIndex,
		ServiceAccount:   serviceEmail,
	}, nil
}
