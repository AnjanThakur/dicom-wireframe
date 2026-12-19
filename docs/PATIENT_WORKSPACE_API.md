# Patient workspace extension v1

The owner authorized permanent patient records and study links during this UI
refinement. This development archive extension is separate from the frozen
clinical v1 API. Original contracts, fixtures and handoff resources are unchanged.

## Storage and access

The assertion-verifying synthetic backend owns references, display labels,
timestamps and study links in its persistent SQLite archive
(`infra/auth/synthetic-state/trust.sqlite3`). `practice_patients` is scoped to the
operator; `practice_patient_studies` links each study to at most one patient.
A patient can have multiple studies. Identity is never inferred from DICOM.
Existing studies remain unassigned until explicitly linked.

The synthetic Compose profile now defaults `PRACTICE_ARCHIVE` to `true` for both
gateway and upstream. Existing records, volumes and credentials are retained.
Setting it to `false` disables archive routes without deleting records.
Account/session storage in PostgreSQL is unchanged.

| Method and path | Request / response |
|---|---|
| GET `/practice/archive/patients` | `{patients:[{id,reference,label,created_at,study_ids}]}` for the operator |
| POST `/practice/archive/patients` | `{reference,label}` creates a patient, HTTP 201 |
| POST `/practice/archive/patients/{patientId}` | `{reference,label}` updates the owned patient |
| GET `/practice/archive/patients/{patientId}/studies` | `limit`, `offset`, `include_archived`; paged owned study records |
| POST `/practice/archive/patients/{patientId}/studies` | `{study_id,action:"link"|"unlink"}`; both records must be owned |

Reference and label: 1–100 printable characters. References are unique per
operator. Foreign/unknown records return 404; conflicting assignment returns 409;
invalid input returns 422. Reassignment requires an explicit unlink. Unlinking
does not delete studies or DICOMs. Errors use the extension code
`PRACTICE.PATIENT`, outside the frozen clinical reason registry.

The existing session, signed assertion, canonical route policy and same-origin
CSRF checks protect the extension. Patient information is not written to browser
storage and is cleared with the authenticated workspace. Mutations are never
automatically replayed. Study creation and linking are separate operations; inspect
existing records after an uncertain outcome before attempting another creation.

## UI policy and limitations

- Visible Case/Angiogram labels become Study/Studies. Original API identifiers and
  case/acquisition relationships retain their semantics.
- Owner-directed Analyze gating requires `precheck_status === "passed"`.
  Unknown, pending, failed and warning-only checks do not grant access. A pass is
  not a guarantee of clinical compute success. The backend contract is unchanged;
  standalone unauthenticated practice retains the original advisory workflow.
- Uploaded DICOMs lack an approved acquisition assessment in the current backend.
  Metadata cannot pass them: preview remains available, analysis stays disabled.
- The owner deferred the physiology plot. No physiology index or calculation was
  added.
- Plan A/B select existing geometric simulation records on the same study, frame
  and vessel. Persistent Simulated labels and distinct line styles remain.
- Manage patient loads the latest 100 owned, non-archived study choices; viewing
  a selected patient's studies uses server-side paging over all its links.
- This local synthetic archive is not a production patient-record deployment.
  Real identity matching, shared ownership, audited amendments, backups, storage
  encryption and institutional retention remain clinical-backend dependencies.
  Use de-identified synthetic references and images here.
