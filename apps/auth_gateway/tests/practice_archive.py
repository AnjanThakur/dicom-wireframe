"""Case-linked DICOM storage for the local synthetic backend."""

from datetime import datetime, timezone
from email import policy
from email.parser import BytesParser
from hashlib import sha256
import json
import math
import re
import time
from uuid import uuid4

from apps.cathlab_demo.dicom_frames import MAX_BYTES, acquisition_metadata, decode_grayscale, image_dimensions, render_png


UPLOAD_LIMIT = MAX_BYTES + 64 * 1024
SERIES_PREFIX = "practice-dicom-"


def timestamp():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def initialize(db):
    db.execute("""CREATE TABLE IF NOT EXISTS practice_cases(
        case_id TEXT PRIMARY KEY REFERENCES cases(id), label TEXT NOT NULL, created_at TEXT NOT NULL
    )""")
    db.execute("""CREATE TABLE IF NOT EXISTS practice_case_archives(
        case_id TEXT PRIMARY KEY REFERENCES practice_cases(case_id)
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


def review_acquisition(db, case_id, series_id):
    # Read a bounded header prefix only. Missing fields stay unverified.
    fields = "metadata, substr(dicom, 1, 1048576) AS header"
    selected = db.execute(f"SELECT {fields} FROM practice_series WHERE case_id=? AND id=?",
                          (case_id, series_id)).fetchone()
    if selected is None:
        return None

    def read(row):
        return acquisition_metadata(row["header"], json.loads(row["metadata"])["n_frames"])

    review = read(selected)
    review["secondView"] = False
    if review.get("angles"):
        others = db.execute(f"SELECT {fields} FROM practice_series WHERE case_id=? AND id<>?", (case_id, series_id))
        for row in others:
            angles = read(row).get("angles")
            if angles and angles != review["angles"]:
                review["secondView"] = True
                break
    return review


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
    if selected is None:
        return True
    if not isinstance(selected, str) or selected not in {str(i+1) for i in range(len(history))}:
        return False
    record = history[int(selected) - 1]
    return len(stents) == len(record) and all(
        current["interval"] == prior["interval"] and current.get("target") == prior["target"]
        and current["id"] == prior.get("id", current["id"]) for current, prior in zip(stents, record)
    )


def valid_branch(branch, main, confirmed):
    if branch is None:
        return True
    if not isinstance(branch, dict) or not isinstance(main, list):
        return False
    anchor, points = branch.get("anchor"), branch.get("points")
    return (type(anchor) is int and 0 <= anchor < len(main) and valid_points(points)
            and (not confirmed or len(points) >= 2))


def valid_wall_edits(edits):
    if not isinstance(edits, list) or len(edits) > 101:
        return False
    if any(not isinstance(edit, list) or len(edit) != 3 or type(edit[0]) is not int
           or not 0 <= edit[0] <= 100 or not all(bounded_number(delta, -36, 36) for delta in edit[1:])
           for edit in edits):
        return False
    return [edit[0] for edit in edits] == sorted({edit[0] for edit in edits})


def valid_paths(branches, main, confirmed):
    if not isinstance(branches, list) or len(branches) > 16:
        return None
    sizes = {"main": len(main or [])}
    for branch in branches:
        if not isinstance(branch, dict) or not valid_revision(branch):
            return None
        id_, parent, anchor, points = (branch.get(key) for key in ("id", "parent", "anchor", "points"))
        if (not isinstance(id_, str) or not re.fullmatch(r"side-[1-9][0-9]{0,8}", id_) or id_ in sizes
                or not isinstance(parent, str) or parent not in sizes or type(anchor) is not int
                or not 0 <= anchor < sizes[parent] or not valid_points(points)
                or confirmed and (len(points) < 2 or branch.get("plan") is not None and not valid_plan(branch["plan"]))
                or not valid_wall_edits(branch.get("wallEdits", []))):
            return None
        sizes[id_] = len(points)
    return sizes


def valid_revision(path):
    revision = path.get("measurementId")
    return revision is None or (isinstance(revision, str) and
                                re.fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}", revision) is not None)


def valid_workspace(saved):
    if not isinstance(saved, dict) or type(saved.get("version")) is not int or saved.get("version") != 1:
        return False
    if saved.get("algorithm") not in (None, "CathLab edge profile 2.0") or not valid_revision(saved):
        return False
    points, draft, plan = saved.get("points"), saved.get("draft"), saved.get("plan")
    if (not valid_points(points) or draft is not None and not valid_points(draft)
            or saved.get("polarity") not in ("dark", "bright")
            or saved.get("draftPolarity") not in ("dark", "bright")):
        return False
    if not valid_branch(saved.get("branch"), points, True) or not valid_branch(saved.get("draftBranch"), draft, False):
        return False
    paths = valid_paths(saved.get("branches", []), points, True)
    draft_paths = valid_paths(saved.get("draftBranches", []), draft, False)
    active = saved.get("activePath", "main")
    comparison = saved.get("comparePath", "")
    drawing = saved.get("drawingPath", "main")
    if (paths is None or draft_paths is None or not isinstance(active, str) or active not in paths
            or not isinstance(comparison, str) or comparison and (comparison == active or comparison not in paths)
            or not isinstance(drawing, str) or draft is not None and drawing not in draft_paths):
        return False
    parts = saved.get("traceParts", {"splits": [], "view": 0})
    if not isinstance(parts, dict):
        return False
    splits, view = parts.get("splits"), parts.get("view")
    # The practice profile has 101 samples. Only interior indices divide it.
    if (not isinstance(splits, list) or len(splits) > 99
            or not all(type(index) is int and 0 < index < 100 for index in splits)
            or splits != sorted(set(splits)) or type(view) is not int
            or not 0 <= view <= (len(splits) + 1 if splits else 0) or splits and not points):
        return False
    edits = saved.get("wallEdits", [])
    if not valid_wall_edits(edits):
        return False
    return (len(points) >= 6 and valid_plan(plan)) or (not points and plan is None and not edits)


def fits_image(saved, rows, columns):
    """Constrain archived geometry to its source image, including nested branches."""
    for draft in (False, True):
        points = saved.get("draft" if draft else "points") or []
        branches = saved.get("draftBranches" if draft else "branches", [])
        legacy = saved.get("draftBranch" if draft else "branch")
        if legacy:
            branches = [*branches, legacy]
        for path in [{"points": points, "plan": None if draft else saved.get("plan")}, *branches]:
            if any(x >= columns or y >= rows for x, y in path["points"]):
                return False
            plan = path.get("plan")
            if plan is None:
                continue
            if draft or not valid_plan(plan):
                return False
            for group in [plan["stents"], *plan["simulations"]]:
                ids = [span.get("id", i + 1) for i, span in enumerate(group)]
                if any(type(value) is not int or not 1 <= value < 2**53 for value in ids) or len(ids) != len(set(ids)):
                    return False
                if any(span.get("target") is not None and not 1.5 <= span["target"] <= min(rows, columns) for span in group):
                    return False
    return True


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
