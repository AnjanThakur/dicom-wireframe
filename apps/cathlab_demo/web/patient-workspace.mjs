// Development archive extension. Patient information stays server-side and in
// the current authenticated page; never localStorage or inferred DICOM identity.
export function createPatientWorkspace({ request, authentication, studies, changed }) {
  const $ = id => document.getElementById(id);
  let patients = [], selected = '', mode = '', generation = 0, busy = false, enabled = false, linkOptions = [];
  let linkSequence = 0, loadingLinks = false;
  const currentPatient = () => patients.find(p => p.id === selected);
  const studyFilter = () => JSON.stringify([selected, currentPatient()?.study_ids ?? []]);
  const status = text => { $('patient-status').textContent = text; };
  function render() {
    const picker = $('patient-select');
    picker.replaceChildren(new Option('All patients / unassigned studies', ''),
      ...patients.map(p => new Option(`${p.reference} · ${p.label}`, p.id)));
    picker.value = selected;
    $('manage-patient').disabled = !currentPatient() || busy;
    for (const id of ['new-patient', 'patient-save', 'patient-select', 'patient-cancel']) $(id).disabled = busy;
    const form = $('patient-form');
    form.hidden = !mode;
    $('patient-form-title').textContent = mode === 'new' ? 'New patient' : 'Manage patient';
    $('patient-study-links').hidden = mode !== 'edit';
    const patient = currentPatient();
    const options = [...new Map([...linkOptions, ...studies()].map(s => [s.case_id, s])).values()]
      .filter(s => !patients.some(p => p.id !== selected && p.study_ids.includes(s.case_id)));
    $('patient-study-select').replaceChildren(...options.map(s =>
      new Option(`${patient?.study_ids.includes(s.case_id) ? 'Linked · ' : ''}${s.label || s.case_id}`, s.case_id)));
    $('patient-link').disabled = $('patient-unlink').disabled = busy || loadingLinks || !options.length;
  }
  async function load(previousFilter) {
    if (!enabled) return;
    const seq = ++generation, context = authentication.capture();
    try {
      const result = await request('/practice/archive/patients', {}, '');
      if (seq !== generation || !authentication.owns(context)) return;
      const before = previousFilter ?? studyFilter();
      patients = result.patients;
      if (!currentPatient()) selected = '';
      render();
      if (studyFilter() !== before) changed();
      return true;
    } catch (error) {
      if (seq === generation && authentication.owns(context)) status('Patient records could not be loaded. Reopen Studies to retry.');
      return false;
    }
  }
  async function mutate(path, body, success) {
    if (busy || !enabled) return;
    busy = true; render();
    const seq = ++generation, context = authentication.capture();
    status('Saving…');
    try {
      const record = await request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, '');
      if (seq !== generation || !authentication.owns(context)) return;
      const previousFilter = studyFilter();
      selected = record.id; mode = '';
      busy = false;
      if (await load(previousFilter)) { status(success); return true; }
    } catch (error) {
      if (seq === generation && authentication.owns(context))
        status(error.payload?.detail || error.payload?.message || 'Could not confirm the change. Reload patient records before retrying.');
    } finally {
      if (authentication.owns(context)) { busy = false; render(); }
    }
  }
  async function loadLinkChoices() {
    const id = selected, seq = ++linkSequence, context = authentication.capture();
    loadingLinks = true; render();
    const current = () => seq === linkSequence && selected === id && mode === 'edit' && authentication.owns(context);
    try {
      const result = await request('/cases?limit=100&include_archived=false&offset=0');
      if (!current()) return;
      linkOptions = result.cases;
    } catch {
      if (current()) status('Could not load additional study choices. Reopen Manage patient to retry.');
    } finally {
      if (current()) { loadingLinks = false; render(); }
    }
  }
  $('patient-select').addEventListener('change', () => { linkOptions = studies(); selected = $('patient-select').value; mode = ''; render(); changed(); });
  for (const [id, next] of [['new-patient', 'new'], ['manage-patient', 'edit']]) {
    $(id).addEventListener('click', () => {
      if (!selected) linkOptions = studies();
      mode = next; const p = currentPatient();
      $('patient-reference').value = next === 'edit' ? p.reference : '';
      $('patient-label').value = next === 'edit' ? p.label : '';
      render(); $('patient-reference').focus();
      if (next === 'edit') void loadLinkChoices();
    });
  }
  $('patient-cancel').addEventListener('click', () => { mode = ''; render(); });
  $('patient-form').addEventListener('submit', event => {
    event.preventDefault();
    void mutate('/practice/archive/patients' + (mode === 'edit' ? '/' + selected : ''), {
      reference: $('patient-reference').value.trim(), label: $('patient-label').value.trim(),
    }, 'Patient saved.');
  });
  for (const action of ['link', 'unlink']) $('patient-' + action).addEventListener('click', () => {
    const study = $('patient-study-select').value;
    if (selected && study) void mutate(`/practice/archive/patients/${selected}/studies`, { study_id: study, action },
      action === 'link' ? 'Study linked to patient.' : 'Study unlinked. The study remains available.');
  });
  return {
    get hasSelection() { return Boolean(currentPatient()); },
    get selection() { return selected; },
    clearSelection() { selected = mode = ''; render(); changed(); },
    start(active) { enabled = active; $('patient-workspace').hidden = !active; if (active) void load(); },
    load,
    filter(list) { const p = currentPatient(); return p ? list.filter(s => p.study_ids.includes(s.case_id)) : list; },
    async linkCreated(studyId) {
      if (selected) return mutate(`/practice/archive/patients/${selected}/studies`, { study_id: studyId, action: 'link' }, 'Study created and linked to patient.');
      return true;
    },
    dispose() { generation++; linkSequence++; loadingLinks = false; patients = linkOptions = []; selected = mode = ''; enabled = false; $('patient-form').reset(); render(); },
  };
}
