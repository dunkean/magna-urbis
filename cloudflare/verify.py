"""Check the deployed headers, source revision, R2 hashes, and byte ranges."""
import hashlib
import json
from pathlib import Path
import sys
import urllib.request
import urllib.error
import time

ROOT = Path(__file__).resolve().parent
BASE = sys.argv[1].rstrip('/')


def get(path, method='GET', headers=None):
    request = urllib.request.Request(BASE + path, method=method, headers={'User-Agent': 'Magna-Urbis-deployment-check', **(headers or {})})
    return urllib.request.urlopen(request, timeout=90)


def require_headers(path, expected):
    with get(path, 'HEAD') as response:
        assert response.status == 200, (path, response.status)
        for key, value in expected.items():
            assert response.headers.get(key) == value, (path, key, response.headers.get(key), value)
    print(f'PASS headers {path}', flush=True)


source = json.loads((ROOT / 'site/version.json').read_text())
for attempt in range(18):
    try:
        with get('/version.json') as response:
            deployed = json.load(response)
        if deployed == source:
            break
    except urllib.error.HTTPError as error:
        if error.code not in {404, 502, 503, 504}:
            raise
    if attempt == 17:
        raise RuntimeError('The deployed source revision did not become available within 90 seconds')
    time.sleep(5)
print(f'PASS source revision {source["revision"]}', flush=True)
for prefix in ['', '/next', '/test']:
    if not (ROOT / 'site' / prefix.lstrip('/') / 'index.html').is_file():
        continue
    require_headers(prefix + '/', {'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Opener-Policy': 'same-origin'})
    require_headers(prefix + '/v2.html', {'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Opener-Policy': 'same-origin'})
    require_headers(prefix + '/embed.html', {'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'cross-origin'})
    scripts = sorted((ROOT / 'site' / prefix.lstrip('/') / 'assets').glob('*.js'))
    if scripts:
        require_headers(prefix + '/assets/' + scripts[0].name, {'Cross-Origin-Embedder-Policy': 'require-corp'})
assets = json.loads((ROOT / 'large-assets.json').read_text())
for path, asset in assets.items():
    with get(path, 'HEAD') as response:
        assert int(response.headers['Content-Length']) == asset['bytes'], path
        assert response.headers['ETag'] == f'"{asset["sha256"]}"', path
print(f'PASS all {len(assets)} R2 paths available', flush=True)
wasm = next((path for path in assets if path.endswith('.wasm')), None)
models = [path for path in assets if path.startswith('/neural/models/')]
small_model = next((path for path in models if assets[path]['bytes'] < 25 * 1024**2), None)
large_model = next((path for path in models if assets[path]['bytes'] > 25 * 1024**2), None)
for path in dict.fromkeys(path for path in [wasm, small_model, large_model] if path):
    with get(path) as response:
        sha = hashlib.sha256()
        while data := response.read(1024**2):
            sha.update(data)
        assert sha.hexdigest() == assets[path]['sha256'], path
    print(f'PASS R2 SHA-256 {path}', flush=True)
if models:
    path = models[0]
    with get(path, headers={'Range': 'bytes=0-63'}) as response:
        assert response.status == 206
        assert len(response.read()) == 64
        assert response.headers['Content-Range'] == f'bytes 0-63/{assets[path]["bytes"]}'
    print(f'PASS R2 byte range {path}', flush=True)

if BASE == 'https://magna-urbis.org':
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, request, response, code, message, headers, new_url):
            return None

    opener = urllib.request.build_opener(NoRedirect())
    try:
        opener.open(urllib.request.Request('https://www.magna-urbis.org/next/embed.html?preview=1', method='HEAD',
                    headers={'User-Agent': 'Magna-Urbis-deployment-check'}), timeout=30)
        raise AssertionError('www must redirect')
    except urllib.error.HTTPError as error:
        assert error.code == 301, (error.code, dict(error.headers), error.read().decode(errors='replace')[:1000])
        assert error.headers['Location'] == 'https://magna-urbis.org/next/embed.html?preview=1'
    print('PASS www redirect preserves path and query', flush=True)
    with urllib.request.urlopen(urllib.request.Request('https://v1.magna-urbis.org/', method='HEAD',
                                headers={'User-Agent': 'Magna-Urbis-deployment-check'}), timeout=30) as response:
        assert response.status == 200
    print('PASS separate V1 site', flush=True)
