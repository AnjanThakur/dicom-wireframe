import test from 'node:test';
import assert from 'node:assert/strict';
import { acquisitionPassed, displayMeasurement, workflowStages } from '../web/workstation.mjs';

test('only an explicit acquisition pass enables analysis; pending, warnings and missing results do not', () => {
  for (const status of [undefined, null, '', 'not_run', 'queued', 'running', 'failed', 'passed_with_warnings', 'Passed', true])
    assert.equal(acquisitionPassed({ precheck_status: status }), false);
  assert.equal(acquisitionPassed(null), false);
  assert.equal(acquisitionPassed({ precheck_status: 'passed' }), true);
});

test('approved presentation precision preserves full stored numbers and distinguishes missing from zero', () => {
  const value = 26.343826123456;
  assert.equal(displayMeasurement(value), '26.34');
  assert.equal(displayMeasurement(value, 'px'), '26.3');
  assert.equal(displayMeasurement(value, 'mm', true), String(value));
  assert.equal(displayMeasurement(0), '0.00');
  for (const absent of [null, undefined, NaN, Infinity]) assert.equal(displayMeasurement(absent), 'Unavailable');
  assert.equal(value, 26.343826123456);
});
test('workflow presentation uses supplied capabilities without interpreting no_call as failure', () => {
  const stages = workflowStages({series: {}, checked: true, trace: true, extraction: {},
    physiology: { residual: { category: 'no_call' } }, planning: true, review: true });
  assert.equal(stages.find(s => s.id === 'planning').available, true);
  assert.equal(stages.find(s => s.id === 'physiology').complete, true);
  assert.equal(workflowStages({}).find(s => s.id === 'planning').available, false);
});
test('archived presentation retains review and suppresses new tracing and planning', () => {
  const stages = workflowStages({ series: {}, checked: true, archived: true, planning: true, review: true });
  assert.equal(stages.find(s => s.id === 'trace').available, false);
  assert.equal(stages.find(s => s.id === 'planning').available, false);
  assert.equal(stages.find(s => s.id === 'review').available, true);
});
