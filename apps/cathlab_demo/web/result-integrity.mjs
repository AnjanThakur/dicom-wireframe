import { validAxis } from "./extraction-display.mjs";

const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const text = value => typeof value === "string" && Boolean(value.trim());
const token = value => typeof value === "string" && /^(?![a-z]:|file:)[a-z0-9_][a-z0-9_.:@+=-]{0,255}$/i.test(value);
const timestamp = value => typeof value === "string"
  && /^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})$/.test(value)
  && Number.isFinite(Date.parse(value));

export function auditFields(ledger) {
  const fields = [];
  let incomplete = false;
  for (const [key, label, accept] of [
    ["engine_version", "Engine version", token], ["discrepancy_version", "Discrepancy version", token],
    ["config_hash", "Configuration hash", token], ["timestamp_utc", "Recorded", timestamp],
  ]) {
    const value = ledger?.[key];
    if (accept(value)) fields.push([label, value]);
    else incomplete = true;
  }
  for (const [key, label] of [["schema_versions", "Schema version"], ["input_hashes", "Input hash"]]) {
    if (!object(ledger?.[key])) { incomplete = true; continue; }
    for (const [name, value] of Object.entries(ledger[key])) {
      if (token(name) && token(value)) fields.push([`${label} · ${name}`, value]);
      else incomplete = true;
    }
  }
  return { fields, incomplete };
}

export function validInterval(interval, axis) {
  const { proximal_arc_mm: start, distal_arc_mm: end } = interval || {};
  return Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start
    && (!axis || start >= axis[0] && end <= axis.at(-1));
}

export const validDiameter = value => Number.isFinite(value) && value > 0.5 && value <= 6;

export function validCurve(curve, axis = curve?.arc_length_mm) {
  return validAxis(axis) && Array.isArray(curve?.arc_length_mm) && curve.arc_length_mm.length === axis.length
    && curve.arc_length_mm.every((sample, index) => sample === axis[index])
    && [curve.delta_p, curve.ci_low, curve.ci_high].every(values =>
      Array.isArray(values) && values.length === axis.length && values.every(Number.isFinite));
}

function validResidual(value) {
  return ["in_stent_focal", "edge", "diffuse", "no_call"].includes(value?.category)
    && Number.isFinite(value.confidence) && value.confidence >= 0 && value.confidence <= 1;
}

export function simulationRecords(collection, version, axis) {
  const records = [];
  let invalid = !Array.isArray(collection?.virtual_stents);
  const ids = new Set();
  for (const item of invalid ? [] : collection.virtual_stents) {
    if (Number.isInteger(item?.analysis_version) && item.analysis_version !== version) continue;
    if (item?.analysis_version !== version || item.labeled_simulated !== true || !text(item.virtual_stent_id)
      || ids.has(item.virtual_stent_id) || !timestamp(item.created_at) || !validResidual(item.residual)
      || !validInterval(item.params, axis) || !validDiameter(item.params.stent_diameter_mm)
      || !validCurve(item.simulated_curve, axis)) {
      invalid = true;
      continue;
    }
    ids.add(item.virtual_stent_id);
    records.push(item);
  }
  return { records, invalid };
}

export function validReport(report, context) {
  const results = report?.results;
  const envelope = results?.envelope;
  const ledger = report?.provenance;
  const stringMap = value => object(value) && Object.values(value).every(item => typeof item === "string");
  return object(report) && Number.isInteger(context.version) && report.analysis_version === context.version
    && (!Object.hasOwn(report, "case_id") || report.case_id === context.caseId)
    && text(report.report_version) && timestamp(report.exported_at)
    && text(ledger?.engine_version) && text(ledger.discrepancy_version) && text(ledger.config_hash)
    && timestamp(ledger.timestamp_utc) && stringMap(ledger.schema_versions) && stringMap(ledger.input_hashes)
    && results?.analysis_version === context.version
    && ["success", "partial", "indeterminate"].includes(results.outcome_status)
    && (results.curve === null || validCurve(results.curve))
    && (results.residual === null || validResidual(results.residual))
    && (envelope === null || typeof envelope?.modifiable_edge === "boolean"
      && [null, "proximal", "distal", "both"].includes(envelope.lever))
    && validInterval(results.landing_interval, results.curve?.arc_length_mm)
    && typeof results.landing_interval.clears_focal === "boolean" && object(results.job_ids)
    && ["stage_a", "stage_b"].every(key => !Object.hasOwn(results.job_ids, key) || text(results.job_ids[key]));
}
