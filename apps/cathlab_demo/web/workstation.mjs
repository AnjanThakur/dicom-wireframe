export function displayMeasurement(value, kind = 'mm', full = false) {
  return Number.isFinite(value) ? full ? String(value) : value.toFixed(kind === 'px' ? 1 : 2) : 'Unavailable';
}

// Only an explicit result for this acquisition grants analysis access.
// Missing metadata and advisory warnings must never be promoted to a pass.
export function acquisitionPassed(series) {
  return series?.precheck_status === 'passed';
}

// Presentation availability receives existing validated capabilities, never derives backend status.
export function workflowStages({ series, checked, trace, drafting, extraction, physiology, planning, review, archived }) {
  return [
    { id: 'case', available: true, complete: Boolean(series), reason: 'Choose a case or acquisition.' },
    { id: 'trace', available: Boolean(series && checked && !archived), complete: Boolean(trace && !drafting), reason: archived ? 'Archived cases are read only.' : 'Run the advisory image check before tracing.' },
    { id: 'extraction', available: Boolean(extraction || trace && !drafting && !archived), complete: Boolean(extraction), reason: 'Confirm a trace to prepare extraction.' },
    { id: 'physiology', available: Boolean(extraction), complete: Boolean(physiology), reason: 'A verified extraction is required.' },
    { id: 'planning', available: Boolean(planning && !archived), complete: false, reason: archived ? 'Archived cases are read only.' : 'A current eligible baseline is required.' },
    { id: 'review', available: Boolean(review), complete: false, reason: 'Current verified results are required for export.' },
  ];
}
