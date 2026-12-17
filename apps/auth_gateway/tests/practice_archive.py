"""Case-linked DICOM storage for the local synthetic backend."""

from datetime import datetime, timezone
from email import policy
from email.parser import BytesParser
from hashlib import sha256
import json
import math
import time
from uuid import uuid4

from apps.cathlab_demo.dicom_frames import MAX_BYTES, decode_grayscale, image_dimensions, render_png


UPLOAD_LIMIT = MAX_BYTES + 64 * 1024
SERIES_PREFIX = "practice-dicom-"


def timestamp():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def initialize(db):
    db.execute("""CREATE TABLE IF NOT EXISTS practice_cases(
        case_id TEXT PRIMARY KEY REFERENCES cases(id), label TEXT NOT NULL, created_at TEXT NOT NULL
    )""")
    db.execute("""CREATE TABLE IF NOT EXISTS practice_series(
        id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id),
        digest TEXT NOT NULL, metadata TEXT NOT NULL, dicom BLOB NOT NULL, UNIQUE(case_id, digest)
    )""")
    db.execute("""CREATE TABLE IF NOT EXISTS practice_workspaces(
        series_id TEXT NOT NULL REFERENCES practice_series(id), frame INTEGER NOT NULL,
        revision INTEGER NOT NULL, updated INTEGER NOT NULL, state TEXT NOT NULL,
        PRIMARY KEY(series_id, frame)
    )""")


def add_case(db, owner, label):
    case_id = "case-" + uuid4().hex
    db.execute("INSERT INTO cases VALUES (?,?,?,?)", (case_id, owner, "", ""))
    db.execute("INSERT INTO practice_cases VALUES (?,?,?)", (case_id, label, timestamp()))
    return db.execute("SELECT * FROM cases WHERE id=?", (case_id,)).fetchone()


def read_upload(body, content_type):
    if not content_type.lower().startswith("multipart/form-data;") or "\r" in content_type or "\n" in content_type:
        raise ValueError("Choose one DICOM file.")
    message = BytesParser(policy=policy.default).parsebytes(
        b"Content-Type: " + content_type.encode("ascii") + b"\r\n\r\n" + body)
    parts = list(message.iter_parts())
    if len(parts) != 1 or parts[0].get_param("name", header="content-disposition") != "file":
        raise ValueError("Choose one DICOM file.")
    dicom = parts[0].get_payload(decode=True)
    if not isinstance(dicom, bytes) or not dicom:
        raise ValueError("Choose a readable DICOM file.")
    if len(dicom) > MAX_BYTES:
        raise OverflowError("Choose a DICOM file up to 32 MiB.")
    dimensions = image_dimensions(dicom)
    decode_grayscale(dicom, 0, dimensions)
    return dicom, dimensions[2], sha256(dicom).hexdigest()


def add_series(db, case_id, dicom, count, digest):
    series = {
        "series_id": SERIES_PREFIX + uuid4().hex,
        "case_id": case_id,
        "n_frames": count,
        "fps": 0,
        "pixel_spacing_mm": [0, 0],
        "uploaded_at": timestamp(),
        "precheck_status": "not_run",
        "quality_metrics_display": "Research practice · pixel measurements",
    }
    db.execute("""INSERT INTO practice_series VALUES (?,?,?,?,?) ON CONFLICT(case_id, digest) DO NOTHING""",
               (series["series_id"], case_id, digest, json.dumps(series), dicom))
    return json.loads(db.execute(
        "SELECT metadata FROM practice_series WHERE case_id=? AND digest=?", (case_id, digest)).fetchone()[0])


def series_for(db, case_id):
    return [json.loads(row[0]) for row in db.execute(
        "SELECT metadata FROM practice_series WHERE case_id=? ORDER BY rowid", (case_id,))]


def png(dicom, index):
    return render_png(dicom, index, image_dimensions(dicom))


def workspace(db, series_id, frame=None):
    if frame is None:
        row = db.execute("""SELECT frame, revision, state FROM practice_workspaces
            WHERE series_id=? ORDER BY updated DESC LIMIT 1""", (series_id,)).fetchone()
    else:
        row = db.execute("""SELECT frame, revision, state FROM practice_workspaces
            WHERE series_id=? AND frame=?""", (series_id, frame)).fetchone()
    if row is None:
        return {"frame": frame, "revision": 0, "state": None}
    return {"frame": row["frame"], "revision": row["revision"], "state": json.loads(row["state"])}


def bounded_number(value, low, high):
    return type(value) in {int, float} and low <= value <= high and math.isfinite(value)


def valid_points(points):
    return (isinstance(points, list) and len(points) <= 512
            and all(isinstance(pair, list) and len(pair) == 2
                    and all(bounded_number(x, 0, 2048) for x in pair) for pair in points))


def valid_span(span, target_required):
    if not isinstance(span, dict) or not isinstance(interval := span.get("interval"), dict):
        return False
    start, end = interval.get("start"), interval.get("end")
    target = span.get("target")
    return (bounded_number(start, 0, 1_000_000) and bounded_number(end, start, 1_000_000) and end > start
            and ((target is None and not target_required) or bounded_number(target, 0.000001, 2048)))


def valid_plan(plan):
    if not isinstance(plan, dict):
        return False
    stents, history = plan.get("stents"), plan.get("simulations")
    if not (isinstance(stents, list) and 1 <= len(stents) <= 128
            and isinstance(history, list) and len(history) <= 512):
        return False
    if not all(valid_span(stent, False) and type(stent.get("id")) is int for stent in stents):
        return False
    stent_ids = {stent["id"] for stent in stents}
    if type(plan.get("active")) is not int or plan["active"] not in stent_ids or len(stent_ids) != len(stents):
        return False
    for spans in history:
        if not (isinstance(spans, list) and 1 <= len(spans) <= 128
                and all(valid_span(span, True) for span in spans)):
            return False
    selected = plan.get("selected")
    return selected is None or isinstance(selected, str) and selected in {str(i+1) for i in range(len(history))}


def valid_workspace(saved):
    if not isinstance(saved, dict) or saved.get("version") != 1:
        return False
    points, draft, plan = saved.get("points"), saved.get("draft"), saved.get("plan")
    if (not valid_points(points) or draft is not None and not valid_points(draft)
            or saved.get("polarity") not in ("dark", "bright")
            or saved.get("draftPolarity") not in ("dark", "bright")):
        return False
    return (len(points) >= 6 and valid_plan(plan)) or (not points and plan is None)


def save_workspace(db, series_id, frame, revision, saved):
    db.execute("BEGIN IMMEDIATE")
    current = workspace(db, series_id, frame)
    if current["state"] == saved:
        return current
    if current["revision"] != revision:
        return None
    updated_revision = revision + 1
    db.execute("""INSERT INTO practice_workspaces VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(series_id, frame) DO UPDATE SET revision=excluded.revision,
        updated=excluded.updated, state=excluded.state""",
               (series_id, frame, updated_revision, time.time_ns(), json.dumps(saved, allow_nan=False)))
    return {"frame": frame, "revision": updated_revision}
