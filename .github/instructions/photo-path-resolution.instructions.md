---
applyTo: "**"
---

# Photo Path Resolution Standard

Use this rule whenever generating, validating, or parsing source photo paths from the NAS drive.

## Base Drive
- Root UNC path must be: `\\netcam2\\webcam_photo`

## Canonical Pattern
- `\\netcam2\\webcam_photo\\{Year}\\image{YY}{MM}\\{YYYYMMDD}\\{STATION_CODE}\\img{STATION_CODE}_{YYMMDD}_{HHMM}.jpg`

## Token Definitions
- `{Year}`: 4-digit year from capture date, example `2026`
- `{YY}`: last 2 digits of year, example `26`
- `{MM}`: 2-digit month, example `06`
- `{YYYYMMDD}`: full date folder, example `20260611`
- `{YYMMDD}`: short date in filename, example `260611`
- `{STATION_CODE}`: station code folder and filename code, example `CZ2`
- `{HHMM}`: 24-hour time in hour+minute format, example `0009`, `1345`, `2359`

## Required Construction Rules
1. Folder path and filename station code must match exactly.
2. Date folder `{YYYYMMDD}` and filename date `{YYMMDD}` must represent the same day.
3. `image{YY}{MM}` must be derived from the same capture date.
4. Time in filename must be 24-hour `HHMM` with leading zeros.
5. File extension must be `.jpg`.
6. Use Windows UNC separators (`\\`) in generated path strings.

## Example
- Input:
  - date: `2026-06-11`
  - time: `00:09`
  - station code: `CZ2`
- Output:
  - `\\netcam2\\webcam_photo\\2026\\image2606\\20260611\\CZ2\\imgCZ2_260611_0009.jpg`

## Validation Checklist
Reject or flag a path if any of the following is true:
- Root is not `\\netcam2\\webcam_photo`
- Station code mismatch between folder and filename
- Date mismatch between folder and filename
- `image{YY}{MM}` does not match date portion
- Filename does not start with `img{STATION_CODE}_`
- Time is not exactly 4 digits (`0000` to `2359`)

## Optional Regex (for strict checks)
Use this regex to capture and validate structure:
- `^\\\\netcam2\\\\webcam_photo\\\\(?<year>\d{4})\\\\image(?<yy>\d{2})(?<mm>\d{2})\\\\(?<ymd>\d{8})\\\\(?<station>[A-Za-z0-9_-]+)\\\\img(?<station2>[A-Za-z0-9_-]+)_(?<yymmdd>\d{6})_(?<hhmm>\d{4})\.jpg$`

After regex match, enforce cross-field checks:
- `station == station2`
- `yy` + `mm` must match `ymd` year/month
- `yymmdd` must match `ymd` date
- `hhmm` must be a valid 24-hour time
