"""Real HTTP empty-shell/static boundary; no authenticated clinical exemptions."""
import pytest


def test_empty_shell_and_configuration(h):
    r = h.client.get('/')
    assert r.status_code == 200 and 'id="viewer"' in r.text
    assert 'Synthetic transport fixture' not in r.text
    assert "script-src 'self'" in r.headers['content-security-policy']
    assert 'unsafe-eval' not in r.headers['content-security-policy']
    assert r.headers['cache-control'] == 'no-store'
    config = h.client.get('/demo-config').json()
    assert config['auth_mode'] == 'oidc' and config['read_only'] is True
    assert not {'csrf_token', 'user_id', 'display_name'} & config.keys()
    assert h.client.get('/api/v1/cases').status_code == 401


@pytest.mark.parametrize('name', ['cine.js', 'cine.css', 'session.mjs', 'patient-workspace.mjs', 'plotly.js'])
def test_workstation_assets(h, name):
    r = h.client.get('/assets/' + name)
    assert r.status_code == 200 and len(r.content) > 100
    assert r.headers['cache-control'] == 'no-store'


@pytest.mark.parametrize('path', ['/practice', '/practice/frame.png', '/assets/practice.mjs',
                                  '/assets/profile.js', '/assets/app.py', '/contract.yaml'])
def test_fixture_and_arbitrary_files_not_served(h, path):
    assert h.client.get(path).status_code == 404


def test_saved_geometry_bound_to_source_and_selected_history():
    from .practice_archive import valid_workspace, fits_image

    span = {"id": 1, "interval": {"start": 10, "end": 30}, "target": 8}
    plan = {"stents": [span], "active": 1, "selected": "1", "simulations": [[dict(span)]]}
    saved = {"version": 1, "points": [[i, i] for i in range(6)], "polarity": "dark",
             "plan": plan, "draftPolarity": "dark"}
    assert valid_workspace(saved) and fits_image(saved, 48, 64)
    span["target"] = 9
    assert not valid_workspace(saved)
    plan["selected"] = None
    assert valid_workspace(saved)
    for value in [0.5, 49]:
        span["target"] = value
        assert not fits_image(saved, 48, 64)
    span["target"] = 9
    saved["branches"] = [{"id": "side-1", "parent": "main", "anchor": 3, "points": [[4, 3], [64, 5]]}]
    assert not fits_image(saved, 48, 64)
    saved["measurementId"] = "bad revision"
    assert not valid_workspace(saved)
