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


@pytest.mark.parametrize('name', ['cine.js', 'cine.css', 'session.mjs', 'plotly.js'])
def test_workstation_assets(h, name):
    r = h.client.get('/assets/' + name)
    assert r.status_code == 200 and len(r.content) > 100
    assert r.headers['cache-control'] == 'no-store'


@pytest.mark.parametrize('path', ['/practice', '/practice/frame.png', '/assets/practice.mjs',
                                  '/assets/profile.js', '/assets/app.py', '/contract.yaml'])
def test_fixture_and_arbitrary_files_not_served(h, path):
    assert h.client.get(path).status_code == 404
