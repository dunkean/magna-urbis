"""Stage published artifacts; upload every distilled weight and oversized asset to R2."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import mimetypes
from pathlib import Path
import shutil
import subprocess
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent
LIMIT = 25 * 1024**2
PUBLIC_BUCKET = 'magna-urbis-public-downloads'
PUBLIC_ORIGIN = 'https://assets.magna-urbis.org'
PREVIEW_ORIGIN = 'https://magna-urbis-static-preview.magna-urbis-dunkean.workers.dev'


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def check_manifest(path):
    manifest = json.loads(path.read_text())
    checked = set()
    for name, model in manifest['models'].items():
        full = hashlib.sha256()
        total = 0
        chunks = model.get('chunks') or [model]
        for chunk in chunks:
            file = (path.parent / chunk['file']).resolve()
            if file.parent != path.parent.resolve():
                raise ValueError(f'Unsafe model file in {path}: {chunk["file"]}')
            if file.stat().st_size != chunk['bytes'] or digest(file) != chunk['sha256']:
                raise ValueError(f'Invalid model chunk: {file}')
            with file.open('rb') as stream:
                while data := stream.read(1024**2):
                    full.update(data)
                    total += len(data)
            checked.add(file)
        if total != model['bytes'] or full.hexdigest() != model['sha256']:
            raise ValueError(f'Invalid assembled model: {path} {name}')
    for key, name in [('runtimeSha256', 'magna_urbis_neural_wasm_bg.wasm'),
                      ('runtimeJsSha256', 'magna_urbis_neural_wasm.js')]:
        if key in manifest and digest(path.parent.parent / name) != manifest[key]:
            raise ValueError(f'Invalid neural runtime: {path} {name}')
    return checked


def upload_asset(bucket, key, file, content_type):
    subprocess.run(['node', str(ROOT / 'node_modules/wrangler/bin/wrangler.js'), 'r2', 'object', 'put',
                    f'{bucket}/{key}', '--remote', '--file', str(file),
                    '--content-type', content_type, '--cache-control', 'public, max-age=31536000, immutable'],
                   cwd=ROOT, check=True)


def static_redirects(source, files, assets):
    redirects = [f'{path} {asset["url"]} 307' for path, asset in assets.items()]
    for file in files:
        if file.name != 'index.html':
            continue
        path = '/' + quote(file.relative_to(source).as_posix(), safe='/')
        directory = path.removesuffix('index.html')
        redirects.append(f'{directory} {path} 200')
        if directory != '/':
            redirects.append(f'{directory.rstrip("/")} {directory} 308')
    if len(redirects) > 2000 or any(len(rule) > 1000 for rule in redirects):
        raise ValueError('Publication exceeds Cloudflare limits for static redirect rules')
    return '\n'.join(redirects) + '\n'


def stage(source, upload=True, direct_r2=False):
    source = source.resolve()
    site = ROOT / 'site'
    if source == site or site in source.parents or source in site.parents:
        raise ValueError('Source must be separate from the staging directory')
    for required in ['index.html', 'embed.html', 'version.json', 'neural/models/manifest.json']:
        if not (source / required).is_file():
            raise ValueError(f'Missing published artifact: {required}')
    weights = set()
    manifests = sorted(source.rglob('neural/models/manifest.json'))
    for manifest in manifests:
        weights |= check_manifest(manifest)
    files = sorted(file for file in source.rglob('*') if file.is_file() and
                   not any(part in {'.git', '.github'} for part in file.relative_to(source).parts))
    assets = {}
    objects = {}
    for file in files:
        name = file.relative_to(source).as_posix()
        model_file = '/neural/models/' in '/' + name and file.name != 'manifest.json' and not file.name.lower().startswith(('license', 'readme'))
        if file.resolve() not in weights and not model_file and file.stat().st_size <= LIMIT:
            continue
        sha = digest(file)
        # Cloudflare caches .bin by default. Keep the actual MIME type in R2 metadata.
        key = f'{sha}/{file.name}.bin' if direct_r2 else f'{sha}/{file.name}'
        content_type = 'application/wasm' if file.suffix == '.wasm' else (mimetypes.guess_type(name)[0] or 'application/octet-stream')
        objects.setdefault(key, (file, content_type))
        asset = {'key': key, 'sha256': sha, 'bytes': file.stat().st_size, 'contentType': content_type}
        if direct_r2:
            asset['url'] = f'{PUBLIC_ORIGIN}/{quote(key, safe="/")}'
        assets['/' + quote(name, safe='/')] = asset
        print(f'R2 {name}: {file.stat().st_size} bytes, SHA-256 {sha}', flush=True)
    redirects = static_redirects(source, files, assets) if direct_r2 else None
    # Finish every upload before replacing the prepared site or its manifest.
    if upload:
        bucket = PUBLIC_BUCKET if direct_r2 else 'magna-urbis-web'
        with ThreadPoolExecutor(max_workers=4 if direct_r2 else 1) as pool:
            jobs = [pool.submit(upload_asset, bucket, key, file, content_type)
                    for key, (file, content_type) in objects.items()]
            for job in jobs:
                job.result()
    if site.exists():
        if site.resolve().parent != ROOT or site.resolve() != site:
            raise ValueError('Unsafe staging destination')
        shutil.rmtree(site)
    site.mkdir()
    for file in files:
        name = file.relative_to(source).as_posix()
        if '/' + quote(name, safe='/') in assets or name in {'CNAME', '.nojekyll', '_headers', '_redirects'}:
            continue
        destination = site / name
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(file, destination)
    headers = ['/*\n  Access-Control-Allow-Origin: *\n  Cross-Origin-Resource-Policy: cross-origin\n']
    if direct_r2:
        headers.append(f'{PREVIEW_ORIGIN}/*\n  X-Robots-Tag: noindex\n')
    for prefix in ['', '/next', '/test']:
        for path in ['/', '/index.html', '/v2.html']:
            headers.append(f'{prefix}{path}\n  Cross-Origin-Embedder-Policy: require-corp\n  Cross-Origin-Opener-Policy: same-origin\n')
        headers.append(f'{prefix}/embed.html\n  Cross-Origin-Embedder-Policy: require-corp\n')
        headers.append(f'{prefix}/assets/*.js\n  Cross-Origin-Embedder-Policy: require-corp\n')
    (site / '_headers').write_text('\n'.join(headers))
    if redirects is not None:
        (site / '_redirects').write_text(redirects, encoding='utf-8')
    (ROOT / 'large-assets.json').write_text(json.dumps(assets, indent=2) + '\n')
    report = {'source': json.loads((source / 'version.json').read_text()), 'modelManifests': len(manifests),
              'r2Paths': len(assets), 'r2Objects': len(objects), 'r2Bytes': sum(a['bytes'] for a in {a['key']: a for a in assets.values()}.values())}
    (ROOT / 'publication.json').write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps(report, indent=2))
    return assets


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('--no-upload', action='store_true')
    parser.add_argument('--direct-r2', action='store_true')
    args = parser.parse_args()
    stage(args.source, upload=not args.no_upload, direct_r2=args.direct_r2)
