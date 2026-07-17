package main

import (
	"context"
	"encoding/base64"
	"fmt"
	"os"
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
}

// NewApp creates and returns a new App instance.
func NewApp() *App {
	return &App{
		allowedPaths: make(map[string]bool),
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
