"""Reviewed allowlist from frozen v1 OpenAPI. No runtime contract rewriting."""
from dataclasses import dataclass
import re
from urllib.parse import parse_qsl


@dataclass(frozen=True)
class Route:
    path: str
    methods: tuple[str, ...]
    query: tuple[str, ...] = ()
    media: str = ""  # declared requestBody; undeclared bodies remain opaque JSON


ROUTES = (
    Route("/health", ("GET",)),
    Route("/reason-codes", ("GET",)),
    Route("/cases", ("GET","POST"), ("limit","offset","include_archived"), "application/json"),
    Route("/cases/{caseId}", ("GET",)),
    Route("/cases/{caseId}/archive", ("POST",)),
    Route("/cases/{caseId}/series", ("GET","POST"), (), "multipart/form-data"),
    Route("/cases/{caseId}/series/{seriesId}", ("GET","DELETE")),
    Route("/cases/{caseId}/series/{seriesId}/frames/{frameIndex}", ("GET",)),
    Route("/cases/{caseId}/series/{seriesId}/precheck", ("POST",)),
    Route("/cases/{caseId}/series/{seriesId}/vessel-selection", ("POST",), (), "application/json"),
    Route("/cases/{caseId}/jobs", ("GET","POST"), (), "application/json"),
    Route("/jobs/{jobId}", ("GET",)),
    Route("/jobs/{jobId}/cancel", ("POST",)),
    Route("/cases/{caseId}/extraction", ("GET",), ("version",)),
    Route("/cases/{caseId}/results", ("GET",), ("version",)),
    Route("/cases/{caseId}/landing-zone", ("POST",), (), "application/json"),
    Route("/cases/{caseId}/virtual-stent", ("POST",), (), "application/json"),
    Route("/cases/{caseId}/virtual-stents", ("GET",)),
    Route("/cases/{caseId}/provenance", ("GET",)),
    Route("/cases/{caseId}/report", ("GET",)),
)
PRACTICE_WORKSPACE = Route("/practice/archive/{caseId}/{seriesId}/workspace", ("GET", "POST"), ("frame",), "application/json")
PRACTICE_CASE_MANAGEMENT = Route("/practice/archive/{caseId}/manage", ("POST",), (), "application/json")
PRACTICE_QUALITY = Route("/practice/archive/{caseId}/{seriesId}/quality", ("GET",))
PATIENTS = Route('/practice/archive/patients', ('GET', 'POST'), (), 'application/json')
PATIENT = Route('/practice/archive/patients/{patientId}', ('POST',), (), 'application/json')
PATIENT_STUDIES = Route('/practice/archive/patients/{patientId}/studies', ('GET', 'POST'), ('limit','offset','include_archived'), 'application/json')


def canonical_path(raw, practice_archive=False):
    if len(raw)>4096 or not (raw.startswith(b"/api/v1/") or practice_archive and raw.startswith(b"/practice/archive/")):
        return False
    try: value=raw.decode("ascii")
    except UnicodeError: return False
    if re.search(r"[^A-Za-z0-9/._~-]",value) or "//" in value:
        return False
    return not any(p in {".",".."} for p in value.split("/"))


def match(path, practice_archive=False):
    if practice_archive:
        if path == '/practice/archive/patients':
            return PATIENTS
        if re.fullmatch(r'/practice/archive/patients/patient-[a-f0-9]{32}(?:/studies)?', path):
            return PATIENT_STUDIES if path.endswith('/studies') else PATIENT
    if practice_archive and re.fullmatch(r"/practice/archive/case-[A-Za-z0-9_-]+/manage", path):
        return PRACTICE_CASE_MANAGEMENT
    if practice_archive and re.fullmatch(r"/practice/archive/case-[A-Za-z0-9_-]+/practice-dicom-[a-f0-9]{32}/(?:workspace|quality)", path):
        return PRACTICE_QUALITY if path.endswith("/quality") else PRACTICE_WORKSPACE
    for route in ROUTES:
        pattern=re.sub(r"\{([^}]+)\}",lambda m:r"[0-9]+" if m[1]=="frameIndex" else r"[A-Za-z0-9._~-]+",route.path)
        if re.fullmatch("/api/v1"+pattern,path): return route
    return None


def query_allowed(raw, route, method):
    if len(raw)>4096 or any(c<33 or c>126 for c in raw): return False
    try:
        value=raw.decode("ascii")
        if re.search(r"%(?![0-9a-fA-F]{2})",value): return False
        pairs=parse_qsl(value,keep_blank_values=True,errors="strict",max_num_fields=16)
        keys=[key for key,_ in pairs]
        allowed=route.query if method=="GET" else ()
        # Encoded names and duplicates are unnecessary for frozen scalar params.
        return (len(keys)==len(set(keys)) and all(k in allowed for k in keys)
                and all("%" not in p.split("=",1)[0] for p in value.split("&")))
    except (ValueError,UnicodeError): return False
