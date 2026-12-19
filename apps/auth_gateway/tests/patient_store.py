"""Persistent, operator-scoped patient/study links for the development archive.

This extension is separate from the frozen clinical API. References and labels
are entered explicitly; patient identity is never inferred from image metadata.
"""
from datetime import datetime, timezone
import sqlite3
from uuid import uuid4


def initialize(db):
    db.execute("""CREATE TABLE IF NOT EXISTS practice_patients(
        id TEXT PRIMARY KEY, owner TEXT NOT NULL, reference TEXT NOT NULL,
        label TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(owner, reference)
    )""")
    db.execute("""CREATE TABLE IF NOT EXISTS practice_patient_studies(
        case_id TEXT PRIMARY KEY REFERENCES cases(id),
        patient_id TEXT NOT NULL REFERENCES practice_patients(id)
    )""")


def record(db, row):
    studies = [r[0] for r in db.execute("""SELECT l.case_id FROM practice_patient_studies l
        JOIN cases c ON c.id=l.case_id WHERE l.patient_id=? AND c.owner=? ORDER BY l.case_id""",
        (row['id'], row['owner']))]
    return {key: row[key] for key in ('id', 'reference', 'label', 'created_at')} | {'study_ids': studies}


def fields(body):
    if not isinstance(body, dict) or set(body) != {'reference', 'label'}:
        raise ValueError('Enter a patient reference and display label.')
    values = [body.get(key) for key in ('reference', 'label')]
    if any(not isinstance(v, str) or not 1 <= len(v.strip()) <= 100
           or any(ord(c) < 32 or ord(c) == 127 for c in v) for v in values):
        raise ValueError('Use a reference and label of 1–100 characters.')
    return [v.strip() for v in values]


def handle(db, owner, method, parts, body):
    """Return (status, JSON); all ownership checks precede reads or mutations."""
    if not parts:
        if method == 'GET':
            rows = db.execute('SELECT * FROM practice_patients WHERE owner=? ORDER BY created_at DESC, id', (owner,))
            return 200, {'patients': [record(db, row) for row in rows]}
        reference, label = fields(body)
        row_id = 'patient-' + uuid4().hex
        try:
            db.execute('INSERT INTO practice_patients VALUES (?,?,?,?,?)',
                       (row_id, owner, reference, label, datetime.now(timezone.utc).isoformat()))
        except sqlite3.IntegrityError:
            return 409, {'detail': 'That patient reference already exists in your workspace.'}
        return 201, record(db, db.execute('SELECT * FROM practice_patients WHERE id=?', (row_id,)).fetchone())
    row = db.execute('SELECT * FROM practice_patients WHERE id=? AND owner=?', (parts[0], owner)).fetchone()
    if row is None:
        return 404, {'detail': 'Patient unavailable.'}
    if method == 'GET' and len(parts) == 2:
        return 200, record(db, row)
    if len(parts) == 1:
        reference, label = fields(body)
        try:
            db.execute('UPDATE practice_patients SET reference=?,label=? WHERE id=?', (reference, label, row['id']))
        except sqlite3.IntegrityError:
            return 409, {'detail': 'That patient reference already exists in your workspace.'}
    else:
        if not isinstance(body, dict) or set(body) != {'study_id', 'action'} or body.get('action') not in {'link', 'unlink'} \
                or not isinstance(body.get('study_id'), str) or not 1 <= len(body['study_id']) <= 100:
            raise ValueError('Choose a study and a link action.')
        study = db.execute('SELECT id FROM cases WHERE id=? AND owner=?', (body.get('study_id'), owner)).fetchone()
        if study is None:
            return 404, {'detail': 'Study unavailable.'}
        current = db.execute('SELECT patient_id FROM practice_patient_studies WHERE case_id=?', (study['id'],)).fetchone()
        if body['action'] == 'link':
            if current and current[0] != row['id']:
                return 409, {'detail': 'Unlink this study from its current patient before assigning it elsewhere.'}
            db.execute('INSERT OR IGNORE INTO practice_patient_studies VALUES (?,?)', (study['id'], row['id']))
        else:
            db.execute('DELETE FROM practice_patient_studies WHERE case_id=? AND patient_id=?', (study['id'], row['id']))
    return 200, record(db, db.execute('SELECT * FROM practice_patients WHERE id=?', (row['id'],)).fetchone())
