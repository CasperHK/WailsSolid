package main

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

// App holds application state and exposes methods to the frontend via Wails.
type App struct {
	ctx          context.Context
	mu           sync.RWMutex
	allowedPaths map[string]bool
	nasAuth      NASAuthStatus
}

type NASCredentials struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type NASAuthStatus struct {
	Authenticated bool   `json:"authenticated"`
	Username      string `json:"username"`
	LastError     string `json:"lastError"`
}

// NewApp creates and returns a new App instance.
func NewApp() *App {
	return &App{
		allowedPaths: make(map[string]bool),
		nasAuth: NASAuthStatus{
			Authenticated: false,
		},
	}
}

// startup is called when the application starts. The context is saved for
// runtime calls that need it.
func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
}

// imageExtensions is the set of supported image file extensions (lower-cased).
var imageExtensions = map[string]bool{
	".jpg":  true,
	".jpeg": true,
	".png":  true,
	".webp": true,
	".gif":  true,
}

// imageMIMETypes maps lower-cased file extensions to their MIME types.
var imageMIMETypes = map[string]string{
	".jpg":  "image/jpeg",
	".jpeg": "image/jpeg",
	".png":  "image/png",
	".webp": "image/webp",
	".gif":  "image/gif",
}

const nasRootPath = `\\netcam2\webcam_photo`

var stationNamePattern = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)

func sanitizeCommandError(output string) string {
	trimmed := strings.TrimSpace(output)
	if trimmed == "" {
		return "authentication failed"
	}
	return trimmed
}

func collectNetcam2Mappings() []string {
	output, err := exec.Command("net", "use").CombinedOutput()
	if err != nil {
		return nil
	}

	lines := strings.Split(string(output), "\n")
	mappings := make([]string, 0)
	seen := make(map[string]bool)

	for _, rawLine := range lines {
		line := strings.TrimSpace(rawLine)
		if line == "" {
			continue
		}

		fields := strings.Fields(line)
		for _, field := range fields {
			candidate := strings.TrimSpace(field)
			if !strings.HasPrefix(strings.ToLower(candidate), `\\netcam2`) {
				continue
			}
			if !seen[candidate] {
				seen[candidate] = true
				mappings = append(mappings, candidate)
			}
		}
	}

	return mappings
}

func isConnectionConflictError(output string) bool {
	lower := strings.ToLower(output)
	return strings.Contains(lower, "1219") ||
		strings.Contains(lower, "multiple connections") ||
		strings.Contains(lower, "multiple users")
}

func clearNetcam2Connections() {
	// Try removing SMB mappings scoped to \\netcam2 via PowerShell first.
	_, _ = exec.Command(
		"powershell",
		"-NoProfile",
		"-NonInteractive",
		"-Command",
		`$ErrorActionPreference='SilentlyContinue'; Get-SmbMapping | Where-Object { $_.RemotePath -like '\\netcam2\*' } | ForEach-Object { Remove-SmbMapping -RemotePath $_.RemotePath -Force -UpdateProfile:$false }`,
	).CombinedOutput()

	// Best-effort cleanup of all common \\netcam2 connection targets.
	targets := []string{
		`\\netcam2`,
		`\\netcam2\IPC$`,
		`\\netcam2\webcam_photo`,
		`\\netcam2\webcam_photo$`,
	}
	for _, target := range targets {
		_ = exec.Command("net", "use", target, "/delete", "/y").Run()
	}

	// Remove explicit mappings discovered from "net use" output.
	for _, mapping := range collectNetcam2Mappings() {
		_ = exec.Command("net", "use", mapping, "/delete", "/y").Run()
	}

	// Remove cached credentials that may re-establish conflicting sessions.
	credentialTargets := []string{"netcam2", "\\netcam2", "TERMSRV/netcam2"}
	for _, target := range credentialTargets {
		_ = exec.Command("cmdkey", "/delete:"+target).Run()
	}
}

func connectNetcam2(username string, password string) (string, error) {
	cmd := exec.Command("net", "use", `\\netcam2`, "/user:"+username, password, "/persistent:no")
	output, err := cmd.CombinedOutput()
	return string(output), err
}

func build1219ErrorDetail(baseMessage string) string {
	mappings := collectNetcam2Mappings()
	if len(mappings) == 0 {
		return baseMessage
	}

	return fmt.Sprintf("%s Active mappings: %s", baseMessage, strings.Join(mappings, ", "))
}

func hasExistingNASSession() bool {
	info, err := os.Stat(nasRootPath)
	return err == nil && info.IsDir()
}

func (a *App) requireNASAuth() error {
	a.mu.RLock()
	authenticated := a.nasAuth.Authenticated
	a.mu.RUnlock()

	if authenticated {
		return nil
	}

	// If Windows/File Explorer has already authenticated to the NAS,
	// accept that existing session and mark app auth state accordingly.
	if hasExistingNASSession() {
		a.mu.Lock()
		a.nasAuth = NASAuthStatus{
			Authenticated: true,
			Username:      "windows-session",
			LastError:     "",
		}
		a.mu.Unlock()
		return nil
	}

	return fmt.Errorf("nas authentication required: please sign in to \\\\netcam2")
}

// AuthenticateNAS authenticates the app session against \\netcam2 using
// user-provided credentials.
func (a *App) AuthenticateNAS(credentials NASCredentials) (NASAuthStatus, error) {
	username := strings.TrimSpace(credentials.Username)
	password := credentials.Password

	if username == "" || password == "" {
		status := NASAuthStatus{
			Authenticated: false,
			Username:      username,
			LastError:     "username and password are required",
		}
		a.mu.Lock()
		a.nasAuth = status
		a.mu.Unlock()
		return status, errors.New(status.LastError)
	}

	clearNetcam2Connections()

	output, err := connectNetcam2(username, password)
	if err != nil && isConnectionConflictError(output) {
		// Windows error 1219: existing connections from a different username.
		clearNetcam2Connections()
		output, err = connectNetcam2(username, password)

		if err != nil && isConnectionConflictError(output) {
			// Last-resort cleanup of all mapped sessions in this user context.
			_, _ = exec.Command("net", "use", "*", "/delete", "/y").CombinedOutput()
			clearNetcam2Connections()
			output, err = connectNetcam2(username, password)
		}
	}
	if err != nil {
		status := NASAuthStatus{
			Authenticated: false,
			Username:      username,
			LastError:     sanitizeCommandError(output),
		}
		if isConnectionConflictError(output) {
			status.LastError = build1219ErrorDetail(
				"NAS login failed (system error 1219). Disconnect existing \\\\netcam2 sessions and try again.",
			)
		}
		a.mu.Lock()
		a.nasAuth = status
		a.mu.Unlock()
		return status, errors.New(status.LastError)
	}

	status := NASAuthStatus{
		Authenticated: true,
		Username:      username,
		LastError:     "",
	}
	if _, statErr := os.Stat(nasRootPath); statErr != nil {
		status.Authenticated = false
		status.LastError = fmt.Sprintf("connected but cannot access NAS root: %v", statErr)
	}

	a.mu.Lock()
	a.nasAuth = status
	a.mu.Unlock()

	if !status.Authenticated {
		return status, errors.New(status.LastError)
	}

	return status, nil
}

// GetNASAuthStatus returns the current NAS authentication state.
func (a *App) GetNASAuthStatus() NASAuthStatus {
	a.mu.RLock()
	status := a.nasAuth
	a.mu.RUnlock()

	if !status.Authenticated && hasExistingNASSession() {
		status = NASAuthStatus{
			Authenticated: true,
			Username:      "windows-session",
			LastError:     "",
		}
		a.mu.Lock()
		a.nasAuth = status
		a.mu.Unlock()
	}

	return status
}

// ResetNASAuthentication disconnects the current NAS share session and clears
// in-memory auth state.
func (a *App) ResetNASAuthentication() (NASAuthStatus, error) {
	clearNetcam2Connections()
	cmd := exec.Command("net", "use", `\\netcam2`, "/delete", "/y")
	output, err := cmd.CombinedOutput()

	status := NASAuthStatus{
		Authenticated: false,
		Username:      "",
		LastError:     "",
	}
	if err != nil {
		status.LastError = sanitizeCommandError(string(output))
		if strings.Contains(strings.ToLower(status.LastError), "there are no entries") {
			status.LastError = ""
			err = nil
		}
	}

	a.mu.Lock()
	a.nasAuth = status
	a.allowedPaths = make(map[string]bool)
	a.mu.Unlock()

	if err != nil {
		return status, errors.New(status.LastError)
	}

	return status, nil
}

func buildDailyFolderPath(captureDate string) (string, error) {
	parsedDate, err := time.Parse("2006-01-02", captureDate)
	if err != nil {
		return "", fmt.Errorf("invalid date %q, expected YYYY-MM-DD", captureDate)
	}

	year := parsedDate.Year()
	month := int(parsedDate.Month())
	day := parsedDate.Day()

	yearFolder := fmt.Sprintf("%04d", year)
	monthlyFolder := fmt.Sprintf("image%02d%02d", year%100, month)
	dateFolder := fmt.Sprintf("%04d%02d%02d", year, month, day)

	return filepath.Join(nasRootPath, yearFolder, monthlyFolder, dateFolder), nil
}

// ListStationFolders scans station directories for a given capture date.
//
// It reads from the canonical daily folder:
// \\netcam2\webcam_photo\{Year}\image{YY}{MM}\{YYYYMMDD}
//
// Missing daily folders return an empty list so the frontend can show
// a placeholder state without hard failures.
func (a *App) ListStationFolders(captureDate string) ([]string, error) {
	if err := a.requireNASAuth(); err != nil {
		return nil, err
	}

	dailyFolder, err := buildDailyFolderPath(captureDate)
	if err != nil {
		return nil, err
	}

	entries, err := os.ReadDir(dailyFolder)
	if err != nil {
		if os.IsNotExist(err) {
			return []string{}, nil
		}
		return nil, fmt.Errorf("cannot read station folder %q: %w", dailyFolder, err)
	}

	stations := make([]string, 0, len(entries))
	seen := make(map[string]bool, len(entries))

	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}

		stationName := strings.ToUpper(strings.TrimSpace(entry.Name()))
		if stationName == "" || !stationNamePattern.MatchString(stationName) {
			continue
		}
		if seen[stationName] {
			continue
		}

		seen[stationName] = true
		stations = append(stations, stationName)
	}

	sort.Strings(stations)
	return stations, nil
}

// ListImages scans dir for image files and returns their absolute paths.
// Only the top-level directory entries are inspected (no recursion).
// The returned paths are registered internally so that ReadImageAsBase64 can
// serve them without exposing arbitrary filesystem access.
func (a *App) ListImages(dir string) ([]string, error) {
	if err := a.requireNASAuth(); err != nil {
		return nil, err
	}

	clean := filepath.Clean(dir)

	info, err := os.Stat(clean)
	if err != nil {
		return nil, fmt.Errorf("cannot access %q: %w", clean, err)
	}
	if !info.IsDir() {
		return nil, fmt.Errorf("%q is not a directory", clean)
	}

	entries, err := os.ReadDir(clean)
	if err != nil {
		return nil, fmt.Errorf("cannot read directory %q: %w", clean, err)
	}

	var images []string
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		ext := strings.ToLower(filepath.Ext(entry.Name()))
		if imageExtensions[ext] {
			images = append(images, filepath.Join(clean, entry.Name()))
		}
	}

	// Update the allowlist. Only paths from the most recent scan are permitted.
	a.mu.Lock()
	a.allowedPaths = make(map[string]bool, len(images))
	for _, p := range images {
		a.allowedPaths[p] = true
	}
	a.mu.Unlock()

	return images, nil
}

// ReadImageAsBase64 reads an image file that was previously returned by
// ListImages and returns a data URI string (e.g. "data:image/png;base64,…").
// Only paths registered by the most recent ListImages call are served, which
// prevents arbitrary filesystem reads from the frontend.
func (a *App) ReadImageAsBase64(path string) (string, error) {
	if err := a.requireNASAuth(); err != nil {
		return "", err
	}

	clean := filepath.Clean(path)

	a.mu.RLock()
	allowed := a.allowedPaths[clean]
	a.mu.RUnlock()

	if !allowed {
		return "", fmt.Errorf("access denied: %q was not returned by ListImages", clean)
	}

	data, err := os.ReadFile(clean)
	if err != nil {
		return "", fmt.Errorf("cannot read file %q: %w", clean, err)
	}

	ext := strings.ToLower(filepath.Ext(clean))
	mime, ok := imageMIMETypes[ext]
	if !ok {
		mime = "application/octet-stream"
	}

	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data), nil
}
