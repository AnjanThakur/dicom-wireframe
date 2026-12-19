"""Shared, explicit workstation asset allowlist; no application or mock imports."""

from pathlib import Path

PRACTICE_FILES = {"practice.mjs": "text/javascript", "profile.js": "text/javascript", "practice-workspace.mjs": "text/javascript"}
PRACTICE_FRAME = Path(__file__).resolve().parent / "cine_package" / "fixtures" / "oracle_spline_single" / "frames" / "frame_0028.png"

REVIEW_FILES = {
    "patient-workspace.mjs": "text/javascript",
    "auth-session.mjs": "text/javascript",
    "navigation-trail.mjs": "text/javascript",
    "session.mjs": "text/javascript", "api-client.mjs": "text/javascript",
    "extraction-display.mjs": "text/javascript", "result-integrity.mjs": "text/javascript",
    "cine-playback.mjs": "text/javascript", "frame-cache.mjs": "text/javascript",
    "viewer-interaction.mjs": "text/javascript", "viewer-overlay.mjs": "text/javascript",
    "viewport-transform.mjs": "text/javascript",
    "annotation-editing.mjs": "text/javascript", "annotation-pointer.mjs": "text/javascript",
    "linked-selection.mjs": "text/javascript",
    "interval-overlay.mjs": "text/javascript", "interval-interaction.mjs": "text/javascript",
    "viewport-layout.mjs": "text/javascript", "workstation.mjs": "text/javascript", "acquisition-gallery.mjs": "text/javascript",
    "companion-chart.mjs": "text/javascript",
    "workstation.css": "text/css",
    "job-poller.mjs": "text/javascript", "cine.js": "text/javascript", "cine.css": "text/css", "styles.css": "text/css",
}
