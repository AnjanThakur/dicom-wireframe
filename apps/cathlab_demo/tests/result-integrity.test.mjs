import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { auditFields, simulationRecords, validDiameter, validInterval, validReport } from '../web/result-integrity.mjs';

const fixture = name => JSON.parse(readFileSync(new URL('../cine_package/fixtures/' + name + '.json', import.meta.url)));
const baseline = fixture('oracle_spline_single/results_happy_s0');
const provenance = fixture('scenarios/scenario_01_happy_s0/12_provenance_200');

test('audit display admits supplied identifier tokens and withholds paths and malformed metadata', () => {
  const result = auditFields({ ...provenance, schema_versions: { vessel_geometry: '0.3.0', '/local/artifact': 'ignored' },
    input_hashes: { vessel_geometry: 'opaque:22', cine_volume: 'C:\\private\\case.json',
      relative_drive: 'C:private.json', file_uri: 'file:private.json' }, timestamp_utc: null });
  assert.equal(result.incomplete, true);
  assert.ok(result.fields.some(([name, value]) => name === 'Input hash · vessel_geometry' && value === 'opaque:22'));
  assert.ok(result.fields.some(([name, value]) => name === 'Schema version · vessel_geometry' && value === '0.3.0'));
  assert.doesNotMatch(JSON.stringify(result.fields), /private|local\/artifact/);
  assert.deepEqual(auditFields(null), { fields: [], incomplete: true });
});

test('diameter and ordered interval bounds are enforced at submission', () => {
  assert.deepEqual([0.5, 0.5001, 6, 6.0001, NaN].map(validDiameter), [false, true, true, false, false]);
  const axis = [0, 41, 80];
  for (const [start, end, expected] of [[0, 80, true], [4, 4, false], [-1, 5, false], [10, 8, false], [41, 81, false]]) {
    assert.equal(validInterval({ proximal_arc_mm: start, distal_arc_mm: end }, axis), expected);
  }
});

test('real fixture axis compatibility is required and another version is never selected', () => {
  const axis = baseline.curve.arc_length_mm;
  const canonical = fixture('oracle_spline_single/virtual_stent_examples');
  const s13 = fixture('scenarios/scenario_13_virtual_stent/03_virtual_stents_list_200');
  assert.deepEqual(simulationRecords(canonical, 1, axis), { records: canonical.virtual_stents, invalid: false });
  assert.deepEqual(simulationRecords(s13, 1, axis), { records: [], invalid: true });
  assert.deepEqual(simulationRecords(canonical, 2, axis), { records: [], invalid: false });
});

test('report validation rejects inconsistent versions without changing the artifact', () => {
  const context = { caseId: 'case-0001', version: baseline.analysis_version };
  const data = { report_version: '0.1.0', exported_at: '2026-12-13T12:00:00Z',
    analysis_version: baseline.analysis_version, provenance, results: baseline };
  const snapshot = structuredClone(data);
  assert.equal(validReport(data, context), true);
  assert.deepEqual(data, snapshot);
  assert.equal(validReport({ ...data, analysis_version: data.analysis_version + 1 }, context), false);
  assert.equal(validReport({ ...data, results: { ...baseline, analysis_version: data.analysis_version + 1 } }, context), false);
  assert.equal(validReport({ ...data, case_id: 'case-0002' }, context), false);
  assert.equal(validReport({ ...data, provenance: null }, context), false);
});
