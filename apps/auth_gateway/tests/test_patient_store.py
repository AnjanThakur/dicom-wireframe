"""Storage/ownership checks with synthetic identities and disposable SQLite."""
import sqlite3
import tempfile
import unittest
from pathlib import Path
from apps.auth_gateway.tests import patient_store as store
from apps.auth_gateway.route_policy import canonical_path, match


class PatientStoreTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name) / 'patients.sqlite3'
        self.db = self.connect()
        self.db.execute('CREATE TABLE cases(id TEXT PRIMARY KEY,owner TEXT NOT NULL,series TEXT,job TEXT)')
        self.db.executemany('INSERT INTO cases VALUES (?,?,?,?)', [('case-a','operator-a','',''), ('case-b','operator-b','',''), ('case-a2','operator-a','','')])
        store.initialize(self.db)
        self.patient = self.call('operator-a', 'POST', [], {'reference':'SYN-01','label':'Synthetic patient'})[1]

    def connect(self):
        db = sqlite3.connect(self.path)
        db.row_factory = sqlite3.Row
        return db

    def tearDown(self):
        self.db.close()
        self.temp.cleanup()

    def call(self, owner, method, parts, body=None):
        with self.db:
            return store.handle(self.db, owner, method, parts, body)

    def test_patient_and_multiple_links_survive_reopen(self):
        for study in ('case-a', 'case-a2'):
            code, patient = self.call('operator-a','POST',[self.patient['id'],'studies'],{'study_id':study,'action':'link'})
            self.assertEqual(code, 200)
        self.db.close()
        self.db = self.connect()
        store.initialize(self.db)
        code, body = self.call('operator-a', 'GET', [])
        self.assertEqual(code, 200)
        self.assertEqual(body['patients'][0]['study_ids'], ['case-a','case-a2'])

    def test_other_operator_cannot_see_or_update_patient(self):
        self.assertEqual(self.call('operator-b','GET',[])[1]['patients'], [])
        self.assertEqual(self.call('operator-b','POST',[self.patient['id']],{'reference':'OTHER','label':'Other'})[0],404)
        self.assertEqual(self.call('operator-b','POST',[self.patient['id'],'studies'],{'study_id':'case-b','action':'link'})[0],404)

    def test_foreign_study_cannot_be_linked(self):
        self.assertEqual(self.call('operator-a','POST',[self.patient['id'],'studies'],{'study_id':'case-b','action':'link'})[0],404)
        self.assertEqual(self.call('operator-a','GET',[])[1]['patients'][0]['study_ids'],[])

    def test_reassignment_requires_explicit_unlink_and_retains_study(self):
        other = self.call('operator-a','POST',[],{'reference':'SYN-02','label':'Another synthetic patient'})[1]
        body={'study_id':'case-a','action':'link'}
        self.assertEqual(self.call('operator-a','POST',[self.patient['id'],'studies'],body)[0],200)
        self.assertEqual(self.call('operator-a','POST',[other['id'],'studies'],body)[0],409)
        self.assertEqual(self.call('operator-a','POST',[self.patient['id'],'studies'],body | {'action':'unlink'})[0],200)
        self.assertIsNotNone(self.db.execute("SELECT id FROM cases WHERE id='case-a'").fetchone())
        self.assertEqual(self.call('operator-a','POST',[other['id'],'studies'],body)[0],200)

    def test_reference_uniqueness_rename_and_input_validation(self):
        self.assertEqual(self.call('operator-a','POST',[],{'reference':'SYN-01','label':'Duplicate'})[0],409)
        self.assertEqual(self.call('operator-b','POST',[],{'reference':'SYN-01','label':'Separate owner'})[0],201)
        self.assertEqual(self.call('operator-a','POST',[self.patient['id']],{'reference':'SYN-03','label':'Updated'})[1]['label'],'Updated')
        for body in ({'reference':'','label':'Empty'}, {'reference':'ok','label':'bad\nlabel'}, {'reference':[],'label':'Bad'}, {'reference':'ok','label':'ok','owner':'operator-b'}):
            with self.assertRaises(ValueError): self.call('operator-a','POST',[],body)

    def test_extension_is_not_enabled_in_frozen_profile(self):
        for path in ('/practice/archive/patients', '/practice/archive/patients/'+self.patient['id'], '/practice/archive/patients/'+self.patient['id']+'/studies'):
            self.assertIsNone(match(path, False))
            self.assertFalse(canonical_path(path.encode(), False))
            self.assertIsNotNone(match(path, True))
            self.assertTrue(canonical_path(path.encode(), True))


if __name__ == '__main__':
    unittest.main()
